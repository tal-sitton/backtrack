import * as exifr from 'exifr/dist/full.esm.mjs';
import { parseExifDateTime, parseOffset } from './time.js';

export const SUPPORTED_EXTENSIONS = ['.jpg', '.jpeg'];
export const HEAD_BYTES = 256 * 1024;
// An EXIF APP1 segment is at most 64 KB, so most photos are fully read from this much.
export const INITIAL_HEAD_BYTES = 64 * 1024;

// True when the short read found no capture date or no embedded thumbnail,
// i.e. the metadata may sit beyond the first 64 KB.
export function needsLargerHead(meta) {
  return meta.wallMs === null || !meta.thumbnail;
}

export function isSupported(name) {
  const dot = String(name).lastIndexOf('.');
  return dot >= 0 && SUPPORTED_EXTENSIONS.includes(String(name).slice(dot).toLowerCase());
}

const EMPTY = () => ({ wallMs: null, offsetMin: null, gps: null, thumbnail: null, orientation: 1 });

function toGps(lat, lon) {
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  if (lat === 0 && lon === 0) return null;
  return { lat, lon };
}

// XMP stores GPS as "DD,MM.mmmH" (H = N/S/E/W) or "DD,MM,SSH".
function parseXmpCoord(v) {
  const m = /^\s*(\d+(?:\.\d+)?)(?:,(\d+(?:\.\d+)?))?(?:,(\d+(?:\.\d+)?))?\s*([NSEW])?\s*$/i.exec(String(v ?? ''));
  if (!m) return NaN;
  const deg = Number(m[1]) + Number(m[2] ?? 0) / 60 + Number(m[3] ?? 0) / 3600;
  return /[SW]/i.test(m[4] ?? '') ? -deg : deg;
}

export async function readPhotoMeta(bytes) {
  const out = EMPTY();
  try {
    // reviveValues:false keeps DateTimeOriginal as the raw string (no PC-zone conversion).
    const t = await exifr.parse(bytes, {
      tiff: true, exif: true, gps: true, xmp: true, ifd1: false,
      reviveValues: false, translateValues: false, mergeOutput: true,
    });
    if (t) {
      out.wallMs = parseExifDateTime(t.DateTimeOriginal);
      out.offsetMin = parseOffset(t.OffsetTimeOriginal);
      // The embedded thumbnail is stored unrotated; the main image's Orientation says how to show it.
      if (Number.isInteger(t.Orientation) && t.Orientation >= 1 && t.Orientation <= 8) out.orientation = t.Orientation;
      out.gps = toGps(t.latitude, t.longitude)
        ?? toGps(parseXmpCoord(t.GPSLatitude), parseXmpCoord(t.GPSLongitude));
    }
  } catch { /* fall through with whatever was read */ }
  try {
    const th = await exifr.thumbnail(bytes);
    if (th && th.length) out.thumbnail = new Uint8Array(th);
  } catch { /* no thumbnail */ }
  return out;
}
