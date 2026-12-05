import { describe, it, expect } from 'vitest';
import {
  createHistory, captureBefore, finishRecord, planRestore,
  captureCorrection, correctionRecord, restoreMessage,
} from '../../src/core/history.js';
import { Provenance } from '../../src/core/provenance.js';

const photo = (name, extra = {}) => ({ path: `D:\\f\\${name}`, name, size: 100, mtimeMs: 5, gps: null, ...extra });
const rec = label => ({ kind: 'correction', label, folder: 'D:\\f', before: {}, after: {} });

describe('createHistory', () => {
  it('starts empty', () => {
    const h = createHistory();
    expect(h.canUndo()).toBe(false);
    expect(h.canRedo()).toBe(false);
    expect(h.peekUndo()).toBeUndefined();
    expect(h.peekRedo()).toBeUndefined();
  });

  it('undoes and redoes in stack order', () => {
    const h = createHistory();
    h.push(rec('a'));
    h.push(rec('b'));
    expect(h.peekUndo().label).toBe('b');
    h.markUndone();
    expect(h.peekUndo().label).toBe('a');
    expect(h.peekRedo().label).toBe('b');
    h.markUndone();
    expect(h.canUndo()).toBe(false);
    expect(h.peekRedo().label).toBe('a');
    h.markRedone();
    expect(h.peekUndo().label).toBe('a');
    expect(h.peekRedo().label).toBe('b');
  });

  it('pushing a new record clears the redo stack', () => {
    const h = createHistory();
    h.push(rec('a'));
    h.markUndone();
    expect(h.canRedo()).toBe(true);
    h.push(rec('b'));
    expect(h.canRedo()).toBe(false);
    expect(h.peekUndo().label).toBe('b');
  });

  it('keeps only the newest records up to the limit', () => {
    const h = createHistory({ limit: 3 });
    for (const l of ['a', 'b', 'c', 'd']) h.push(rec(l));
    const seen = [];
    while (h.canUndo()) { seen.push(h.peekUndo().label); h.markUndone(); }
    expect(seen).toEqual(['d', 'c', 'b']);
  });

  it('mark calls on an empty stack do nothing', () => {
    const h = createHistory();
    h.markUndone();
    h.markRedone();
    expect(h.canUndo() || h.canRedo()).toBe(false);
  });

  it('clear empties both stacks', () => {
    const h = createHistory();
    h.push(rec('a'));
    h.push(rec('b'));
    h.markUndone();
    h.clear();
    expect(h.canUndo() || h.canRedo()).toBe(false);
  });
});

describe('captureBefore / finishRecord', () => {
  it('records only successfully written photos, with deep-cloned entries', () => {
    const prov = new Provenance();
    const a = photo('a.jpg');
    const b = photo('b.jpg', { gps: { lat: 1, lon: 2 } });
    const correction = { zone: { mode: 'local' }, driftMin: 3 };
    prov.set(b, { source: 'manual', correction });
    const before = captureBefore([a, b], prov);

    // Simulate the write of a only (b failed).
    const oldA = { ...a };
    a.gps = { lat: 10, lon: 20 };
    a.size = 140;
    prov.rekey(oldA, a);
    prov.set(a, { source: 'timeline' });

    const r = finishRecord('Tag 2 photos', 'D:\\f', before, [a, b], prov, new Set([a.path]));
    expect(r).toEqual({
      kind: 'photos', label: 'Tag 2 photos', folder: 'D:\\f',
      items: [{
        path: a.path,
        before: { gps: null, entry: undefined, size: 100, mtimeMs: 5 },
        after: { gps: { lat: 10, lon: 20 }, entry: { source: 'timeline' }, size: 140, mtimeMs: 5 },
      }],
    });
    // Later changes to the live entry don't leak into the record.
    prov.get(a).source = 'manual';
    expect(r.items[0].after.entry).toEqual({ source: 'timeline' });
  });

  it('deep-clones before entries', () => {
    const prov = new Provenance();
    const b = photo('b.jpg');
    prov.set(b, { source: 'manual', correction: { zone: { mode: 'local' }, driftMin: 3 } });
    const before = captureBefore([b], prov);
    prov.get(b).correction.driftMin = 99;
    expect(before.get(b.path).entry.correction.driftMin).toBe(3);
  });

  it('returns null when nothing succeeded', () => {
    const prov = new Provenance();
    const a = photo('a.jpg');
    const before = captureBefore([a], prov);
    expect(finishRecord('Tag 1 photo', 'D:\\f', before, [a], prov, new Set())).toBeNull();
  });
});

// A record as a write of a (no GPS -> GPS) and b (GPS -> other GPS) produces.
function writtenRecord() {
  return {
    kind: 'photos', label: 'Tag 2 photos', folder: 'D:\\f',
    items: [
      { path: 'D:\\f\\a.jpg',
        before: { gps: null, entry: undefined, size: 100, mtimeMs: 5 },
        after: { gps: { lat: 10, lon: 20 }, entry: { source: 'timeline' }, size: 140, mtimeMs: 5 } },
      { path: 'D:\\f\\b.jpg',
        before: { gps: { lat: 1, lon: 2 }, entry: { source: 'manual', correction: { driftMin: 3 } }, size: 200, mtimeMs: 7 },
        after: { gps: { lat: 10, lon: 20 }, entry: { source: 'timeline', correction: { driftMin: 3 } }, size: 200, mtimeMs: 7 } },
    ],
  };
}
const byPath = photos => new Map(photos.map(p => [p.path, p]));

describe('planRestore', () => {
  it('undo targets the before state and expects the after file state', () => {
    const r = writtenRecord();
    const a = photo('a.jpg', { size: 140, gps: { lat: 10, lon: 20 } });
    const b = photo('b.jpg', { size: 200, mtimeMs: 7, gps: { lat: 10, lon: 20 } });
    const { ops, skipped } = planRestore(r, 'undo', byPath([a, b]));
    expect(skipped).toEqual([]);
    expect(ops).toEqual([
      { photo: a, kind: 'restore', gps: null, entry: undefined, expect: { size: 140, mtimeMs: 5 } },
      { photo: b, kind: 'restore', gps: { lat: 1, lon: 2 }, entry: { source: 'manual', correction: { driftMin: 3 } }, expect: { size: 200, mtimeMs: 7 } },
    ]);
    // Ops carry copies, so applying them can't change the record.
    expect(ops[1].gps).not.toBe(r.items[1].before.gps);
    expect(ops[1].entry).not.toBe(r.items[1].before.entry);
  });

  it('redo targets the after state and expects the before file state', () => {
    const r = writtenRecord();
    const a = photo('a.jpg');
    const { ops, skipped } = planRestore(r, 'redo', byPath([a, photo('b.jpg', { size: 200, mtimeMs: 7 })]));
    expect(skipped).toEqual([]);
    expect(ops[0]).toEqual({ photo: a, kind: 'restore', gps: { lat: 10, lon: 20 }, entry: { source: 'timeline' }, expect: { size: 100, mtimeMs: 5 } });
  });

  it('skips photos changed since, missing from the folder, or still loading', () => {
    const r = writtenRecord();
    r.items.push({ path: 'D:\\f\\c.jpg', before: { gps: null, entry: undefined, size: 1, mtimeMs: 1 }, after: { gps: null, entry: undefined, size: 2, mtimeMs: 1 } });
    const a = photo('a.jpg', { size: 140, mtimeMs: 6 }); // mtime changed
    const c = photo('c.jpg', { size: 2, mtimeMs: 1, loading: true });
    const { ops, skipped } = planRestore(r, 'undo', byPath([a, c]));
    expect(ops).toEqual([]);
    expect(skipped).toEqual([
      { path: 'D:\\f\\a.jpg', reason: 'changed since' },
      { path: 'D:\\f\\b.jpg', reason: 'not in this folder' },
      { path: 'D:\\f\\c.jpg', reason: 'still loading' },
    ]);
  });

  it('size change alone counts as changed since', () => {
    const r = writtenRecord();
    const b = photo('b.jpg', { size: 201, mtimeMs: 7 });
    expect(planRestore(r, 'undo', byPath([b])).skipped).toContainEqual({ path: 'D:\\f\\b.jpg', reason: 'changed since' });
  });
});

describe('undo -> redo -> undo snapshot bookkeeping', () => {
  it('updates the restored side with the new file state so the next step matches', () => {
    const h = createHistory();
    h.push(writtenRecord());
    const a = photo('a.jpg', { size: 140, gps: { lat: 10, lon: 20 } });
    const b = photo('b.jpg', { size: 200, mtimeMs: 7 });
    const photos = byPath([a, b]);

    // Undo: both restored; files get new stats.
    let plan = planRestore(h.peekUndo(), 'undo', photos);
    expect(plan.ops).toHaveLength(2);
    a.size = 101; a.mtimeMs = 8; // remove left a slightly different size
    b.size = 200; b.mtimeMs = 9;
    h.markUndone(new Map([[a.path, { size: 101, mtimeMs: 8 }], [b.path, { size: 200, mtimeMs: 9 }]]));
    expect(h.canUndo()).toBe(false);
    expect(h.peekRedo().items[0].before).toEqual({ gps: null, entry: undefined, size: 101, mtimeMs: 8 });

    // Redo: matches the updated before state.
    plan = planRestore(h.peekRedo(), 'redo', photos);
    expect(plan.skipped).toEqual([]);
    expect(plan.ops.map(o => o.expect)).toEqual([{ size: 101, mtimeMs: 8 }, { size: 200, mtimeMs: 9 }]);
    a.size = 141; a.mtimeMs = 10;
    b.mtimeMs = 11;
    h.markRedone(new Map([[a.path, { size: 141, mtimeMs: 10 }], [b.path, { size: 200, mtimeMs: 11 }]]));
    expect(h.canRedo()).toBe(false);

    // Undo again: matches the updated after state.
    plan = planRestore(h.peekUndo(), 'undo', photos);
    expect(plan.skipped).toEqual([]);
    expect(plan.ops.map(o => o.expect)).toEqual([{ size: 141, mtimeMs: 10 }, { size: 200, mtimeMs: 11 }]);
    expect(plan.ops[0].gps).toBeNull();
  });

  it('leaves items that were not restored unchanged, so they stay skipped', () => {
    const h = createHistory();
    h.push(writtenRecord());
    h.markUndone(new Map()); // nothing restored
    const a = photo('a.jpg', { size: 140 }); // still in the after state
    const plan = planRestore(h.peekRedo(), 'redo', byPath([a]));
    expect(plan.ops).toEqual([]);
    expect(plan.skipped[0]).toEqual({ path: a.path, reason: 'changed since' });
  });

  it('does not mutate the pushed record object', () => {
    const h = createHistory();
    const r = writtenRecord();
    h.push(r);
    h.markUndone(new Map([['D:\\f\\a.jpg', { size: 1, mtimeMs: 1 }]]));
    expect(r.items[0].before.size).toBe(100);
  });
});

describe('correction records', () => {
  const folder = 'D:\\f';
  const c1 = { zone: { mode: 'local' }, driftMin: 0 };
  const c2 = { zone: { mode: 'fixed', tz: 'Asia/Jerusalem' }, driftMin: 20 };

  it('captures the folder correction and per-photo overrides as deep clones', () => {
    const prov = new Provenance();
    const a = photo('a.jpg'), b = photo('b.jpg');
    prov.set(a, { source: 'timeline', correction: c2 });
    const settings = { folderCorrections: { [folder]: c1 } };
    const snap = captureCorrection(settings, folder, [a, b], prov);
    expect(snap).toEqual({ folderCorrection: c1, overrides: { [a.path]: c2, [b.path]: undefined } });
    expect(snap.folderCorrection).not.toBe(c1);
    expect(snap.overrides[a.path]).not.toBe(c2);
    expect(captureCorrection({}, folder, [], prov)).toEqual({ folderCorrection: undefined, overrides: {} });
  });

  it('builds a record, or null when nothing changed', () => {
    const before = { folderCorrection: c1, overrides: {} };
    const after = { folderCorrection: c2, overrides: {} };
    expect(correctionRecord('Change clock drift', folder, before, after))
      .toEqual({ kind: 'correction', label: 'Change clock drift', folder, before, after });
    expect(correctionRecord('Change clock drift', folder, before, { folderCorrection: { ...c1 }, overrides: {} })).toBeNull();
  });
});

describe('restoreMessage', () => {
  it('names the action and adds skipped / failed counts', () => {
    expect(restoreMessage('undo', 'Tag 31 photos', { skipped: [], failed: 0 })).toBe('Undid: Tag 31 photos');
    expect(restoreMessage('redo', 'Move a.jpg', {
      skipped: [{ reason: 'changed since' }, { reason: 'changed since' }, { reason: 'not in this folder' }], failed: 1,
    })).toBe('Redid: Move a.jpg, 2 skipped (changed since), 1 skipped (not in this folder), 1 could not be written');
  });
});
