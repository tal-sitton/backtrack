import { describe, it, expect, vi, beforeEach } from 'vitest';
import { withWriteLock, failureList, runWrites } from '../../src/ui/run-writes.js';
import { createState } from '../../src/ui/state.js';
import { createHistory } from '../../src/core/history.js';
import { Provenance } from '../../src/core/provenance.js';

// Fake platform: every file "grows" by 10 bytes per write; paths containing "bad" fail.
const sizes = new Map();
vi.mock('../../src/platform/exiftool-tauri.js', () => ({
  getExifTool: async () => ({
    run: async args => {
      const path = args[args.length - 1];
      if (path.includes('bad')) return { stdout: '0 image files updated', stderr: 'nope' };
      sizes.set(path, (sizes.get(path) ?? 100) + 10);
      return { stdout: '    1 image files updated', stderr: '' };
    },
  }),
}));
vi.mock('../../src/platform/photos.js', () => ({
  statFile: async path => ({ size: sizes.get(path) ?? 100, mtimeMs: 5 }),
}));
vi.mock('../../src/platform/storage.js', () => ({ saveProvenance: async () => {} }));

describe('withWriteLock', () => {
  it('locks during the run and releases after, even on error', async () => {
    const state = createState({ tagging: false, busy: false });
    let during;
    await withWriteLock(state, async () => { during = state.get().tagging; });
    expect(during).toBe(true);
    expect(state.get().tagging).toBe(false);
    await expect(withWriteLock(state, async () => { throw new Error('x'); })).rejects.toThrow('x');
    expect(state.get().tagging).toBe(false);
  });
  it('refuses to start while tagging or busy', async () => {
    for (const init of [{ tagging: true, busy: false }, { tagging: false, busy: true }]) {
      const state = createState(init);
      let ran = false;
      await withWriteLock(state, async () => { ran = true; });
      expect(ran).toBe(false);
      expect(state.get()).toEqual(init);
    }
  });
});

describe('failureList', () => {
  it('maps to base names, or null when none failed', () => {
    expect(failureList([])).toBeNull();
    expect(failureList([{ path: 'C:\\a\\b.jpg', error: 'e' }])).toEqual([{ name: 'b.jpg', error: 'e' }]);
  });
});

describe('runWrites history', () => {
  const photo = name => ({ path: `D:/f/${name}`, name, size: 100, mtimeMs: 5, gps: null });
  let state, a, bad;
  beforeEach(() => {
    sizes.clear();
    a = photo('a.jpg');
    bad = photo('bad.jpg');
    state = createState({ folder: 'D:/f', photos: [a, bad], prov: new Provenance(), history: createHistory(), historyVersion: 0, busy: false, tagging: false });
  });
  const ops = () => [a, bad].map(p => ({ photo: p, kind: 'write', lat: 1, lon: 2, source: 'timeline' }));
  const run = extra => runWrites(state, {
    ops: ops(), folder: 'D:/f', progressLabel: () => '', stoppedPrefix: 'Stopped', summarize: r => `${r.done} done`, ...extra,
  });

  it('pushes one record of the photos that were written', async () => {
    const applied = [];
    const out = await run({ historyLabel: 'Tag 2 photos', onApplied: p => applied.push(p.path) });
    expect(out.started).toBe(true);
    expect(applied).toEqual([a.path]);
    const { history, historyVersion } = state.get();
    expect(historyVersion).toBe(1);
    const r = history.peekUndo();
    expect(r.label).toBe('Tag 2 photos');
    expect(r.items.map(i => i.path)).toEqual([a.path]);
    expect(r.items[0].before).toEqual({ gps: null, entry: undefined, size: 100, mtimeMs: 5 });
    expect(r.items[0].after).toEqual({ gps: { lat: 1, lon: 2 }, entry: { source: 'timeline' }, size: 110, mtimeMs: 5 });
  });

  it('pushes nothing without a label or when nothing was written', async () => {
    await run({});
    expect(state.get().history.canUndo()).toBe(false);
    await runWrites(state, {
      ops: [{ photo: bad, kind: 'write', lat: 1, lon: 2, source: 'timeline' }], folder: 'D:/f',
      progressLabel: () => '', stoppedPrefix: 'Stopped', summarize: () => '', historyLabel: 'Tag 1 photo',
    });
    expect(state.get().history.canUndo()).toBe(false);
    expect(state.get().historyVersion).toBe(0);
  });
});
