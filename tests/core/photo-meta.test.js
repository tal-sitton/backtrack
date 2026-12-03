import { test, expect, beforeAll, afterAll } from 'vitest';
import { mkdtempSync, rmSync, readFileSync, readdirSync, openSync, readSync, closeSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { makeFixtureJpeg } from '../helpers/fixtures.js';
import { readPhotoMeta, isSupported, HEAD_BYTES, SUPPORTED_EXTENSIONS } from '../../src/core/photo-meta.js';

let tmp;
beforeAll(() => { tmp = mkdtempSync(join(tmpdir(), 'tt-meta-')); });
afterAll(() => { rmSync(tmp, { recursive: true, force: true }); });

test('reads wall time (zone-independent), offset, thumbnail; no GPS', async () => {
  const m = await readPhotoMeta(readFileSync(await makeFixtureJpeg(tmp, 'a.jpg')));
  expect(m.wallMs).toBe(Date.UTC(2024, 4, 1, 11, 15));
  expect(m.offsetMin).toBe(60);
  expect(m.gps).toBeNull();
  expect([...m.thumbnail.slice(0, 2)]).toEqual([0xFF, 0xD8]);
});

test('reads EXIF GPS as signed decimal degrees', async () => {
  const g = await readPhotoMeta(readFileSync(await makeFixtureJpeg(tmp, 'g.jpg', { gps: { lat: 38.6916, lon: -9.216 } })));
  expect(g.gps.lat).toBeCloseTo(38.6916, 5);
  expect(g.gps.lon).toBeCloseTo(-9.216, 5);
});

test('XMP-only GPS is accepted', async () => {
  const g = await readPhotoMeta(readFileSync(await makeFixtureJpeg(tmp, 'x.jpg', { xmpGps: true })));
  expect(g.gps.lat).toBeCloseTo(10.5, 5);
  expect(g.gps.lon).toBeCloseTo(20.25, 5);
});

test('reads EXIF Orientation (1 when absent)', async () => {
  const portrait = await readPhotoMeta(readFileSync(await makeFixtureJpeg(tmp, 'o6.jpg', { orientation: 6 })));
  expect(portrait.orientation).toBe(6);
  const plain = await readPhotoMeta(readFileSync(await makeFixtureJpeg(tmp, 'o1.jpg')));
  expect(plain.orientation).toBe(1);
});

test('missing date gives null wallMs', async () => {
  const m = await readPhotoMeta(readFileSync(await makeFixtureJpeg(tmp, 'n.jpg', { noDate: true })));
  expect(m.wallMs).toBeNull();
});

test('garbage never throws', async () => {
  expect(await readPhotoMeta(new Uint8Array([1, 2, 3]))).toEqual({ wallMs: null, offsetMin: null, gps: null, thumbnail: null, orientation: 1 });
});

test('isSupported', () => {
  expect(SUPPORTED_EXTENSIONS).toEqual(['.jpg', '.jpeg']);
  expect(isSupported('IMG_1.JPG')).toBe(true);
  expect(isSupported('b.jpeg')).toBe(true);
  expect(isSupported('a.cr3')).toBe(false);
});

test.runIf(process.env.TT_REAL_JPEG_DIR)('real JPEG head is enough', async () => {
  const dir = process.env.TT_REAL_JPEG_DIR;
  const files = readdirSync(dir).filter((f) => /\.jpe?g$/i.test(f));
  expect(files.length).toBeGreaterThan(0);
  let noDate = 0, noThumb = 0;
  for (const f of files) {
    const buf = Buffer.alloc(HEAD_BYTES);
    const fd = openSync(join(dir, f), 'r');
    let n;
    try { n = readSync(fd, buf, 0, HEAD_BYTES, 0); } finally { closeSync(fd); }
    const m = await readPhotoMeta(new Uint8Array(buf.buffer, buf.byteOffset, n));
    if (m.wallMs === null) noDate++;
    if (m.thumbnail === null) noThumb++;
  }
  expect({ noDate, noThumb }).toEqual({ noDate: 0, noThumb: 0 });
});
