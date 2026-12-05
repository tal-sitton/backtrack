import { describe, test, expect, beforeAll, afterAll, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, rmSync, statSync, readdirSync, chmodSync, copyFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gpsWriteArgs, gpsRemoveArgs, writeSucceeded } from '../../src/core/exiftool-protocol.js';
import { createNodeExifTool, readAllTags, runExifToolSync } from '../helpers/exiftool-node.js';
import { makeFixtureJpeg } from '../helpers/fixtures.js';

const omitKeys = (o, pred) => Object.fromEntries(Object.entries(o).filter(([k]) => !pred(k)));
// IFD1:ThumbnailOffset is the byte position of the embedded thumbnail; inserting the GPS IFD before it shifts it.
// The thumbnail bytes themselves (IFD1:ThumbnailImage) and ThumbnailLength stay compared.
const NON_GPS = tags => omitKeys(tags, k => k.startsWith('GPS:') || k.startsWith('System:') || k.startsWith('Composite:') || k === 'IFD1:ThumbnailOffset');

const cleanup = dir => {
  for (const f of readdirSync(dir)) { try { chmodSync(join(dir, f), 0o666); } catch {} }
  rmSync(dir, { recursive: true, force: true });
};

describe('arg builders', () => {
  test('gpsWriteArgs', () => {
    expect(gpsWriteArgs('C:\\x\\a.jpg', 38.6916, -9.216)).toEqual(['-charset', 'filename=utf8', '-overwrite_original', '-P',
      '-EXIF:GPSLatitude=38.6916', '-EXIF:GPSLatitudeRef=N', '-EXIF:GPSLongitude=9.216', '-EXIF:GPSLongitudeRef=W', '-EXIF:GPSMapDatum=WGS-84', 'C:\\x\\a.jpg']);
  });
  test('gpsRemoveArgs', () => {
    expect(gpsRemoveArgs('C:\\x\\a.jpg')).toEqual(['-charset', 'filename=utf8', '-overwrite_original', '-P',
      '-EXIF:GPSLatitude=', '-EXIF:GPSLatitudeRef=', '-EXIF:GPSLongitude=', '-EXIF:GPSLongitudeRef=', '-EXIF:GPSMapDatum=', 'C:\\x\\a.jpg']);
  });
  test('southern and eastern hemispheres', () => {
    const a = gpsWriteArgs('p', -33.5, 151.25);
    expect(a).toContain('-EXIF:GPSLatitude=33.5');
    expect(a).toContain('-EXIF:GPSLatitudeRef=S');
    expect(a).toContain('-EXIF:GPSLongitude=151.25');
    expect(a).toContain('-EXIF:GPSLongitudeRef=E');
  });
});

describe('dead process', () => {
  test('a nonexistent executable makes run reject instead of hanging', async () => {
    const et = createNodeExifTool(join(tmpdir(), 'no-such-exiftool.exe'));
    await expect(et.run(['-ver'])).rejects.toThrow(/process error|exit|stdin/i);
    await expect(et.run(['-ver'])).rejects.toThrow();
    await et.close();
  });
});

describe('ExifTool write path', () => {
  let tmp, et;
  beforeAll(() => { et = createNodeExifTool(); });
  afterAll(async () => { await et.close(); });
  beforeEach(() => { tmp = mkdtempSync(join(tmpdir(), 'tt-exif-')); });
  afterEach(() => cleanup(tmp));

  test('write touches only GPS and keeps mtime', async () => {
    const f = await makeFixtureJpeg(tmp, 'a.jpg');
    const before = readAllTags(f); const mtime = statSync(f).mtimeMs;
    expect(writeSucceeded(await et.run(gpsWriteArgs(f, 38.6916, -9.216)))).toBe(true);
    const after = readAllTags(f);
    expect(NON_GPS(after)).toEqual(NON_GPS(before));
    expect(after['GPS:GPSMapDatum']).toBe('WGS-84');
    expect(Math.abs(statSync(f).mtimeMs - mtime)).toBeLessThan(1); // sub-ms float rounding in Perl utime
    expect(readdirSync(tmp)).toEqual(['a.jpg']);
  });

  test('fixture contains the metadata the safety test relies on', async () => {
    const t = readAllTags(await makeFixtureJpeg(tmp, 'a.jpg'));
    expect(t['IFD0:Make']).toBe('TestCam');
    expect(t['XMP-xmp:Rating']).toBe(4);
    expect(t['IPTC:Keywords']).toBe('lisbon');
    expect(String(t['IFD1:ThumbnailImage'])).toMatch(/^base64:/);
    expect(Object.keys(t).some(k => k.startsWith('GPS:'))).toBe(false);
  });

  test('read back with numeric output', async () => {
    const f = await makeFixtureJpeg(tmp, 'a.jpg');
    await et.run(gpsWriteArgs(f, 38.6916, -9.216));
    const o = JSON.parse(runExifToolSync(['-j', '-n', '-GPSLatitude', '-GPSLongitude', f]))[0];
    expect(o.GPSLatitude).toBeCloseTo(38.6916, 4);
    expect(o.GPSLongitude).toBeCloseTo(-9.216, 4);
  });

  test('overwrites existing GPS', async () => {
    const f = await makeFixtureJpeg(tmp, 'a.jpg', { gps: true });
    await et.run(gpsWriteArgs(f, -33.5, 151.25));
    const o = JSON.parse(runExifToolSync(['-j', '-n', '-GPSLatitude', '-GPSLongitude', f]))[0];
    expect(o.GPSLatitude).toBeCloseTo(-33.5, 4);
    expect(o.GPSLongitude).toBeCloseTo(151.25, 4);
  });

  test('works on a file without a capture date', async () => {
    const f = await makeFixtureJpeg(tmp, 'n.jpg', { noDate: true });
    const before = readAllTags(f);
    expect(writeSucceeded(await et.run(gpsWriteArgs(f, 1, 2)))).toBe(true);
    expect(NON_GPS(readAllTags(f))).toEqual(NON_GPS(before));
  });

  test('remove deletes only the GPS tags', async () => {
    const f = await makeFixtureJpeg(tmp, 'a.jpg');
    const before = readAllTags(f);
    await et.run(gpsWriteArgs(f, 38.6916, -9.216));
    const mtime = statSync(f).mtimeMs;
    expect(writeSucceeded(await et.run(gpsRemoveArgs(f)))).toBe(true);
    const after = readAllTags(f);
    expect(Object.keys(after).filter(k => k.startsWith('GPS:'))).toEqual([]);
    expect(NON_GPS(after)).toEqual(NON_GPS(before));
    expect(Math.abs(statSync(f).mtimeMs - mtime)).toBeLessThan(1); // sub-ms float rounding in Perl utime
    expect(readdirSync(tmp)).toEqual(['a.jpg']);
  });

  test('writes a file with a Hebrew name', async () => {
    const f = await makeFixtureJpeg(tmp, 'תמונה.jpg');
    const before = readAllTags(f);
    expect(writeSucceeded(await et.run(gpsWriteArgs(f, 38.6916, -9.216)))).toBe(true);
    const after = readAllTags(f);
    expect(after['GPS:GPSMapDatum']).toBe('WGS-84');
    expect(NON_GPS(after)).toEqual(NON_GPS(before));
    expect(readdirSync(tmp)).toEqual(['תמונה.jpg']);
  });

  test('write and remove leave existing XMP GPS untouched', async () => {
    const f = await makeFixtureJpeg(tmp, 'x.jpg', { xmpGps: true });
    const before = readAllTags(f);
    const xmpKeys = Object.keys(before).filter(k => /^XMP.*:GPS/.test(k));
    expect(xmpKeys.length).toBeGreaterThan(0);
    expect(writeSucceeded(await et.run(gpsWriteArgs(f, 38.6916, -9.216)))).toBe(true);
    const mid = readAllTags(f);
    expect(NON_GPS(mid)).toEqual(NON_GPS(before));
    expect(mid['GPS:GPSMapDatum']).toBe('WGS-84');
    expect(writeSucceeded(await et.run(gpsRemoveArgs(f)))).toBe(true);
    const after = readAllTags(f);
    expect(NON_GPS(after)).toEqual(NON_GPS(before));
    for (const k of xmpKeys) expect(after[k]).toBe(before[k]);
    expect(Object.keys(after).filter(k => k.startsWith('GPS:'))).toEqual([]);
  });

  test('a failed write reports no success', async () => {
    const r = await et.run(gpsWriteArgs(join(tmp, 'missing.jpg'), 1, 2));
    expect(writeSucceeded(r)).toBe(false);
    expect(r.stderr).toMatch(/file not found/i);
    expect(readdirSync(tmp)).toEqual([]);
  });

  test('commands are serialized', async () => {
    const f1 = await makeFixtureJpeg(tmp, 'a.jpg');
    const f2 = await makeFixtureJpeg(tmp, 'b.jpg');
    const order = [];
    const p1 = et.run(['-s3', '-Make', f1]).then(r => { order.push(1); return r; });
    const p2 = et.run(['-s3', '-Model', f2]).then(r => { order.push(2); return r; });
    const [r1, r2] = await Promise.all([p1, p2]);
    expect(order).toEqual([1, 2]);
    expect(r1.stdout.trim()).toBe('TestCam');
    expect(r2.stdout.trim()).toBe('TC-1');
  });

  test.runIf(process.env.TT_REAL_JPEG_DIR)('real camera JPEGs keep all metadata', async () => {
    const src = process.env.TT_REAL_JPEG_DIR;
    const names = readdirSync(src).filter(n => /\.jpe?g$/i.test(n));
    expect(names.length).toBeGreaterThan(0);
    for (const n of names) {
      const f = join(tmp, n);
      copyFileSync(join(src, n), f);
      const before = readAllTags(f); const mtime = statSync(f).mtimeMs;
      expect(writeSucceeded(await et.run(gpsWriteArgs(f, 38.6916, -9.216))), n).toBe(true);
      const after = readAllTags(f);
      expect(NON_GPS(after), n).toEqual(NON_GPS(before));
      expect(after['GPS:GPSMapDatum'], n).toBe('WGS-84');
      expect(Math.abs(statSync(f).mtimeMs - mtime), n).toBeLessThan(1); // sub-ms float rounding in Perl utime
      rmSync(f);
      expect(readdirSync(tmp), n).toEqual([]);
    }
  }, 120000);
});
