import { describe, test, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { mkdtempSync, rmSync, chmodSync, utimesSync } from 'node:fs';
import { stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { applyOps, READ_ONLY_ERROR } from '../../src/core/apply.js';
import { Provenance, locationSource } from '../../src/core/provenance.js';
import { captureBefore, finishRecord, planRestore } from '../../src/core/history.js';
import { createNodeExifTool, readAllTags, runExifToolSync } from '../helpers/exiftool-node.js';
import { makeFixtureJpeg } from '../helpers/fixtures.js';

const statFile = async p => { const s = await stat(p); return { size: s.size, mtimeMs: s.mtimeMs }; };

let dir, exiftool, n = 0;
beforeAll(() => { dir = mkdtempSync(join(tmpdir(), 'tt-apply-')); exiftool = createNodeExifTool(); });
afterAll(() => { exiftool.close(); rmSync(dir, { recursive: true, force: true }); });

let prov, ctx;
beforeEach(() => { prov = new Provenance(); ctx = { exiftool, prov, statFile }; });

async function makePhoto(opts) {
  const path = await makeFixtureJpeg(dir, `p${n++}.jpg`, opts);
  const s = await statFile(path);
  return { path, name: path, ...s, wallMs: 0, offsetMin: 0, gps: opts?.gps ? { lat: 38.6916, lon: -9.216 } : null, thumbUrl: '' };
}
const writeOp = (photo, source = 'timeline') => ({ photo, kind: 'write', lat: 48.8584, lon: 2.2945, source });

describe('applyOps', () => {
  test('writes and records timeline source', async () => {
    const photo = await makePhoto();
    const r = await applyOps([writeOp(photo)], ctx);
    expect(r).toEqual({ done: 1, failed: [], skipped: [] });
    expect(photo.gps).toEqual({ lat: 48.8584, lon: 2.2945 });
    expect(locationSource(photo, prov.get(photo))).toBe('timeline');
  });

  test('re-keys provenance after write', async () => {
    const photo = await makePhoto();
    const before = { ...photo };
    await applyOps([writeOp(photo)], ctx);
    expect(photo.size).not.toBe(before.size);
    expect(prov.get(before)).toBeUndefined();
    expect(prov.get(photo).source).toBe('timeline');
  });

  test('keeps a per-photo correction across the re-key', async () => {
    const photo = await makePhoto();
    const correction = { zone: { mode: 'local' }, driftMin: 7 };
    prov.set(photo, { correction });
    await applyOps([writeOp(photo, 'manual')], ctx);
    expect(prov.get(photo)).toEqual({ correction, source: 'manual' });
  });

  test('remove op marks removed', async () => {
    const photo = await makePhoto({ gps: true });
    const r = await applyOps([{ photo, kind: 'remove' }], ctx);
    expect(r.done).toBe(1);
    expect(photo.gps).toBeNull();
    expect(locationSource(photo, prov.get(photo))).toBe('removed');
  });

  test('reports progress after every op', async () => {
    const a = await makePhoto(), b = await makePhoto();
    const calls = [];
    await applyOps([writeOp(a), writeOp(b)], { ...ctx, onProgress: (d, t) => calls.push([d, t]) });
    expect(calls).toEqual([[1, 2], [2, 2]]);
  });

  test('continues after a failed write', async () => {
    const roPhoto = await makePhoto(), okPhoto = await makePhoto();
    const ro = roPhoto.path;
    const roBefore = { ...roPhoto };
    chmodSync(ro, 0o444);
    try {
      const calls = [];
      const r = await applyOps([writeOp(roPhoto), writeOp(okPhoto)], { ...ctx, onProgress: (d, t) => calls.push([d, t]) });
      expect(r.failed.map(f => f.path)).toEqual([ro]);
      expect(r.done).toBe(1);
      expect(prov.get(roPhoto)).toBeUndefined();
      expect(roPhoto).toEqual(roBefore);
      expect(okPhoto.gps).not.toBeNull();
      expect(calls).toEqual([[1, 2], [2, 2]]);
    } finally { chmodSync(ro, 0o666); }
  });

  test('a file reported read-only fails without calling ExifTool', async () => {
    const photo = await makePhoto();
    const before = { ...photo };
    let runs = 0;
    const spy = { run: args => { runs++; return exiftool.run(args); } };
    const roStat = async p => ({ ...(await statFile(p)), readonly: true });
    const r = await applyOps([writeOp(photo)], { ...ctx, exiftool: spy, statFile: roStat });
    expect(runs).toBe(0);
    expect(r.failed).toEqual([{ path: photo.path, error: READ_ONLY_ERROR }]);
    expect(photo).toEqual(before);
  });

  test('onWriteFailed fires with the path when ExifTool fails, not on success', async () => {
    const bad = await makePhoto();
    const good = await makePhoto();
    const seen = [];
    const flaky = { run: args => (args.includes(bad.path) ? Promise.reject(new Error('boom')) : exiftool.run(args)) };
    const r = await applyOps([writeOp(bad), writeOp(good)], { ...ctx, exiftool: flaky, onWriteFailed: p => seen.push(p) });
    expect(seen).toEqual([bad.path]);
    expect(r.done).toBe(1);
  });

  test('a rejecting ExifTool is a failed file, not a crash', async () => {
    const photo = await makePhoto();
    const dead = { run: () => Promise.reject(new Error('process died')) };
    const r = await applyOps([writeOp(photo)], { ...ctx, exiftool: dead });
    expect(r.done).toBe(0);
    expect(r.failed).toEqual([{ path: photo.path, error: 'process died' }]);
    expect(prov.get(photo)).toBeUndefined();
  });

  test('an invalid location is a failed file, never sent to ExifTool', async () => {
    const photo = await makePhoto();
    const good = await makePhoto();
    const calls = [];
    const spy = { run: args => { calls.push(args); return exiftool.run(args); } };
    const r = await applyOps([{ ...writeOp(photo), lat: NaN }, writeOp(good)], { ...ctx, exiftool: spy });
    expect(r.done).toBe(1);
    expect(r.failed).toEqual([{ path: photo.path, error: expect.stringMatching(/Invalid location/) }]);
    expect(calls.map(a => a[a.length - 1])).toEqual([good.path]);
    expect(photo.gps).toBeNull();
    expect(prov.get(photo)).toBeUndefined();
  });
});

const omitKeys = (o, pred) => Object.fromEntries(Object.entries(o).filter(([k]) => !pred(k)));
// Same comparison as tests/core/exiftool.test.js: everything except GPS, file-system and derived tags.
const NON_GPS = tags => omitKeys(tags, k => k.startsWith('GPS:') || k.startsWith('System:') || k.startsWith('Composite:') || k === 'IFD1:ThumbnailOffset');
const GPS_KEYS = tags => Object.keys(tags).filter(k => k.startsWith('GPS:'));
const readGps = path => {
  const t = JSON.parse(runExifToolSync(['-j', '-n', '-Composite:GPSLatitude', '-Composite:GPSLongitude', path]))[0];
  return t.GPSLatitude === undefined ? null : { lat: t.GPSLatitude, lon: t.GPSLongitude };
};
const byPath = photos => new Map(photos.map(p => [p.path, p]));

// Runs ops the way the app does: snapshot, apply, record what succeeded.
async function recordedWrite(ops, label = 'Tag') {
  const photos = ops.map(o => o.photo);
  const before = captureBefore(photos, prov);
  const succeeded = new Set();
  const r = await applyOps(ops, { ...ctx, onApplied: op => succeeded.add(op.photo.path) });
  return { r, record: finishRecord(label, dir, before, photos, prov, succeeded) };
}

describe('restore op (undo / redo)', () => {
  test('undo of a write to a photo without GPS removes it again; redo puts it back exactly', async () => {
    const photo = await makePhoto();
    const original = readAllTags(photo.path);
    const { record } = await recordedWrite([writeOp(photo)]);
    const written = { gps: { ...photo.gps }, entry: structuredClone(prov.get(photo)) };

    const undo = planRestore(record, 'undo', byPath([photo]));
    expect(undo.skipped).toEqual([]);
    const applied = [];
    const ur = await applyOps(undo.ops, { ...ctx, onApplied: op => applied.push(op.photo.path) });
    expect(ur).toEqual({ done: 1, failed: [], skipped: [] });
    expect(applied).toEqual([photo.path]);
    const afterUndo = readAllTags(photo.path);
    expect(GPS_KEYS(afterUndo)).toEqual([]);
    expect(NON_GPS(afterUndo)).toEqual(NON_GPS(original));
    expect(photo.gps).toBeNull();
    expect(prov.get(photo)).toBeUndefined();
    expect(prov.toJSON()).toEqual({});

    // Redo (with the record's before side updated to the post-undo file state).
    const undone = { ...record, items: record.items.map(it => ({ ...it, before: { ...it.before, size: photo.size, mtimeMs: photo.mtimeMs } })) };
    const redo = planRestore(undone, 'redo', byPath([photo]));
    expect(redo.skipped).toEqual([]);
    expect((await applyOps(redo.ops, ctx)).done).toBe(1);
    expect(photo.gps).toEqual(written.gps);
    expect(prov.get(photo)).toEqual(written.entry);
    expect(Object.keys(prov.toJSON())).toHaveLength(1);
    const g = readGps(photo.path);
    expect(g.lat).toBeCloseTo(48.8584, 6);
    expect(g.lon).toBeCloseTo(2.2945, 6);
    expect(NON_GPS(readAllTags(photo.path))).toEqual(NON_GPS(original));
  });

  test('undo of a bulk set over existing GPS restores the old location and the exact entry', async () => {
    const photo = await makePhoto({ gps: true });
    const original = readAllTags(photo.path);
    const entry = { source: 'manual', correction: { zone: { mode: 'fixed', tz: 'Europe/Lisbon' }, driftMin: -7 } };
    prov.set(photo, structuredClone(entry));
    const { record } = await recordedWrite([writeOp(photo, 'manual')], 'Set 1 photo to Eiffel Tower');
    expect(readGps(photo.path).lat).toBeCloseTo(48.8584, 6);

    const undo = planRestore(record, 'undo', byPath([photo]));
    expect((await applyOps(undo.ops, ctx)).done).toBe(1);
    const g = readGps(photo.path);
    expect(Math.abs(g.lat - 38.6916)).toBeLessThan(1e-6);
    expect(Math.abs(g.lon - -9.216)).toBeLessThan(1e-6);
    expect(photo.gps).toEqual({ lat: 38.6916, lon: -9.216 });
    expect(prov.get(photo)).toEqual(entry);
    expect(Object.keys(prov.toJSON())).toHaveLength(1);
    expect(NON_GPS(readAllTags(photo.path))).toEqual(NON_GPS(original));
  });

  test('a file changed outside the app is skipped and not written', async () => {
    const photo = await makePhoto();
    const { record } = await recordedWrite([writeOp(photo)]);
    const undo = planRestore(record, 'undo', byPath([photo]));
    expect(undo.ops).toHaveLength(1);
    // Edited elsewhere: the app's photo object still has the old stats.
    const later = new Date(Date.now() + 60_000);
    utimesSync(photo.path, later, later);
    const noAccess = t => omitKeys(t, k => k === 'System:FileAccessDate'); // reading updates it
    const touched = noAccess(readAllTags(photo.path));
    const entryBefore = structuredClone(prov.get(photo));
    const snapshot = { ...photo };
    const applied = [];
    const r = await applyOps(undo.ops, { ...ctx, onApplied: op => applied.push(op) });
    expect(r).toEqual({ done: 0, failed: [], skipped: [{ path: photo.path, reason: 'changed since' }] });
    expect(applied).toEqual([]);
    expect(noAccess(readAllTags(photo.path))).toEqual(touched);
    expect(photo).toEqual(snapshot);
    expect(prov.get(photo)).toEqual(entryBefore);
  });
});
