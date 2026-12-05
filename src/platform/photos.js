import { readDir, stat, open, readFile, exists, remove } from '@tauri-apps/plugin-fs';
import { comparePhotos } from './photo-order.js';
import { readPhotoMeta, isSupported, needsLargerHead, HEAD_BYTES, INITIAL_HEAD_BYTES } from '../core/photo-meta.js';
import { joinPath, makePlaceholder } from '../core/progressive.js';
import { orientTransform } from '../core/orientation.js';

const CONCURRENCY = 4;
const FALLBACK_THUMB_PX = 256;

export { joinPath };

export async function statFile(path) {
  const info = await stat(path);
  return { size: info.size, mtimeMs: info.mtime ? info.mtime.getTime() : 0, readonly: !!info.readonly };
}

// ExifTool writes <file>_exiftool_tmp and renames it over the file; when the rename fails
// (e.g. the file is locked by another program) the temp file stays behind. Best effort.
export async function removeExifToolTemp(path) {
  const tmp = `${path}_exiftool_tmp`;
  if (await exists(tmp)) await remove(tmp);
}

async function fill(file, buf, from, to) {
  let got = from;
  while (got < to) {
    const n = await file.read(buf.subarray(got, to));
    if (!n) break;
    got += n;
  }
  return got;
}

// One open/stat/read/close per photo. Reads the first 64 KB; only when that yields no
// date or no thumbnail does it read on (same handle) up to HEAD_BYTES and parse again.
async function readOne(photo) {
  const file = await open(photo.path, { read: true });
  try {
    const info = await file.stat();
    photo.size = info.size;
    photo.mtimeMs = info.mtime ? info.mtime.getTime() : 0;
    let meta = { wallMs: null, offsetMin: null, gps: null, thumbnail: null };
    try {
      const buf = new Uint8Array(HEAD_BYTES);
      const got = await fill(file, buf, 0, INITIAL_HEAD_BYTES);
      meta = await readPhotoMeta(buf.subarray(0, got));
      if (needsLargerHead(meta) && got === INITIAL_HEAD_BYTES) {
        const more = await fill(file, buf, got, HEAD_BYTES);
        meta = await readPhotoMeta(buf.subarray(0, more));
      }
    } catch { /* unreadable head: list the photo without metadata */ }
    return meta;
  } finally {
    await file.close();
  }
}

// Blob URL for an embedded thumbnail, redrawn upright when the photo is rotated (e.g. portrait
// shots, whose thumbnail is stored sideways). Falls back to the thumbnail as stored.
async function thumbUrl(bytes, orientation) {
  const blob = new Blob([bytes], { type: 'image/jpeg' });
  if (orientation !== 1) {
    try {
      const bitmap = await createImageBitmap(blob); // embedded thumbnails carry no Orientation of their own
      const t = orientTransform(orientation, bitmap.width, bitmap.height);
      if (t) {
        const canvas = new OffscreenCanvas(t.width, t.height);
        const ctx = canvas.getContext('2d');
        ctx.setTransform(...t.matrix);
        ctx.drawImage(bitmap, 0, 0);
        bitmap.close();
        return URL.createObjectURL(await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.85 }));
      }
      bitmap.close();
    } catch { /* show it as stored */ }
  }
  return URL.createObjectURL(blob);
}

// onListed(placeholders) fires right after readDir; each placeholder is then filled in
// place (loading -> false) and onPhoto(photo, index) fires. shouldStop() aborts the
// remaining work and no further blob URLs are created. Resolves to the sorted photos.
export async function listPhotos(folder, { onListed, onPhoto, onProgress, shouldStop } = {}) {
  const names = (await readDir(folder)).filter(e => e.isFile && isSupported(e.name)).map(e => e.name);
  names.sort((a, b) => a.localeCompare(b));
  const photos = names.map(name => makePlaceholder(folder, name));
  onListed?.(photos);
  let next = 0;
  let done = 0;
  onProgress?.(0, photos.length);
  async function worker() {
    while (next < photos.length && !shouldStop?.()) {
      const i = next++;
      const photo = photos[i];
      try {
        const meta = await readOne(photo);
        if (shouldStop?.()) return;
        photo.wallMs = meta.wallMs;
        photo.offsetMin = meta.offsetMin;
        photo.gps = meta.gps;
        const url = meta.thumbnail ? await thumbUrl(meta.thumbnail, meta.orientation) : null;
        if (shouldStop?.()) { if (url) URL.revokeObjectURL(url); return; } // folder switched meanwhile
        photo.thumbUrl = url;
      } catch { photo.failed = true; }
      photo.loading = false;
      onPhoto?.(photo, i);
      onProgress?.(++done, photos.length);
    }
  }
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, photos.length) }, worker));
  return photos.filter(p => !p.failed).sort(comparePhotos);
}

export async function loadFallbackThumb(path) {
  const bytes = await readFile(path);
  const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/jpeg' }));
  const scale = Math.min(1, FALLBACK_THUMB_PX / Math.max(bitmap.width, bitmap.height));
  const canvas = new OffscreenCanvas(Math.max(1, Math.round(bitmap.width * scale)), Math.max(1, Math.round(bitmap.height * scale)));
  canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const blob = await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.8 });
  return URL.createObjectURL(blob);
}

// The whole photo as an object URL for the viewer (the <img> applies EXIF orientation itself).
// The caller revokes it.
export async function loadFullImage(path) {
  const bytes = await readFile(path);
  return URL.createObjectURL(new Blob([bytes], { type: 'image/jpeg' }));
}
