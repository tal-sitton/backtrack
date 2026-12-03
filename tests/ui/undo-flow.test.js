import { describe, it, expect, vi, beforeEach } from 'vitest';
import { restore, canRestore } from '../../src/ui/undo-flow.js';
import { runWrites, withWriteLock } from '../../src/ui/run-writes.js';
import { createState } from '../../src/ui/state.js';
import { createHistory, captureCorrection, correctionRecord } from '../../src/core/history.js';
import { Provenance } from '../../src/core/provenance.js';

// Fake platform: each write changes the file size; nothing touches a real file.
const sizes = new Map();
const saved = { settings: [], prov: 0 };
vi.mock('../../src/platform/exiftool-tauri.js', () => ({
  getExifTool: async () => ({
    run: async args => {
      const path = args[args.length - 1];
      sizes.set(path, (sizes.get(path) ?? 100) + (args.some(a => a === '-EXIF:GPSLatitude=') ? -10 : 10));
      return { stdout: '    1 image files updated', stderr: '' };
    },
  }),
}));
vi.mock('../../src/platform/photos.js', () => ({
  statFile: async path => ({ size: sizes.get(path) ?? 100, mtimeMs: 5 }),
}));
vi.mock('../../src/platform/storage.js', () => ({
  saveProvenance: async () => { saved.prov++; },
  saveSettings: async patch => { saved.settings.push(structuredClone(patch)); },
}));
vi.mock('../../src/ui/gallery.js', () => ({ isTextInput: () => false }));

const folder = 'D:/f';
const photo = name => ({ path: `${folder}/${name}`, name, size: 100, mtimeMs: 5, gps: null });

let state, a;
beforeEach(() => {
  sizes.clear();
  saved.settings = [];
  saved.prov = 0;
  a = photo('a.jpg');
  state = createState({
    folder, photos: [a], selected: new Set(), prov: new Provenance(), settings: {},
    history: createHistory(), historyVersion: 0, busy: false, tagging: false, message: null,
  });
});

describe('photo undo / redo', () => {
  it('undoes and redoes a recorded write, with messages', async () => {
    await withWriteLock(state, () => runWrites(state, {
      ops: [{ photo: a, kind: 'write', lat: 1, lon: 2, source: 'timeline' }], folder,
      progressLabel: () => '', stoppedPrefix: 'x', summarize: () => 'done', historyLabel: 'Tag 1 photo',
    }));
    expect(state.get().prov.get(a)).toEqual({ source: 'timeline' });

    await restore(state, 'undo');
    expect(a.gps).toBeNull();
    expect(state.get().prov.get(a)).toBeUndefined();
    expect(state.get().message).toBe('Undid: Tag 1 photo');
    expect(state.get().history.canUndo()).toBe(false);
    expect(state.get().tagging).toBe(false);

    await restore(state, 'redo');
    expect(a.gps).toEqual({ lat: 1, lon: 2 });
    expect(state.get().prov.get(a)).toEqual({ source: 'timeline' });
    expect(state.get().message).toBe('Redid: Tag 1 photo');

    await restore(state, 'undo'); // a second cycle still matches
    expect(a.gps).toBeNull();
    expect(state.get().message).toBe('Undid: Tag 1 photo');
  });

  it('is refused while busy or tagging', async () => {
    state.get().history.push({ kind: 'photos', label: 'x', folder, items: [] });
    expect(canRestore(state.get(), 'undo')).toBe(true);
    for (const lock of [{ busy: true }, { tagging: true }]) {
      expect(canRestore({ ...state.get(), ...lock }, 'undo')).toBe(false);
    }
    expect(canRestore(state.get(), 'redo')).toBe(false);
  });
});

describe('correction undo / redo', () => {
  const c = { zone: { mode: 'fixed', tz: 'Asia/Jerusalem' }, driftMin: 20 };

  it('restores the folder correction (including back to none)', async () => {
    const before = captureCorrection(state.get().settings, folder, [], state.get().prov);
    state.set({ settings: { folderCorrections: { [folder]: c } } });
    state.get().history.push(correctionRecord('Change clock drift', folder, before, captureCorrection(state.get().settings, folder, [], state.get().prov)));

    await restore(state, 'undo');
    expect(state.get().settings.folderCorrections).toEqual({});
    expect(saved.settings).toEqual([{ folderCorrections: {} }]);
    expect(state.get().message).toBe('Undid: Change clock drift');

    await restore(state, 'redo');
    expect(state.get().settings.folderCorrections).toEqual({ [folder]: c });
    expect(state.get().message).toBe('Redid: Change clock drift');
  });

  it('restores per-photo overrides and leaves the source alone', async () => {
    const { prov } = state.get();
    prov.set(a, { source: 'manual' });
    const before = captureCorrection({}, folder, [a], prov);
    prov.set(a, { correction: c });
    state.get().history.push(correctionRecord('Apply correction to 1 photo', folder, before, captureCorrection({}, folder, [a], prov)));
    prov.set(a, { source: 'timeline' }); // e.g. re-tagged meanwhile

    await restore(state, 'undo');
    expect(prov.get(a)).toEqual({ source: 'timeline' });
    expect(saved.prov).toBe(1);
    expect(saved.settings).toEqual([]);

    await restore(state, 'redo');
    expect(prov.get(a)).toEqual({ source: 'timeline', correction: c });
  });
});
