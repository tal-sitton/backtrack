// Shared machinery for flows that write to photos (tagging, bulk set, pin drag, undo/redo).
import { shouldApplyPhotos } from './tag-helpers.js';
import { getExifTool } from '../platform/exiftool-tauri.js';
import { statFile, removeExifToolTemp } from '../platform/photos.js';
import { friendlyWriteError } from '../core/copy.js';
import { saveProvenance } from '../platform/storage.js';
import { applyOps } from '../core/apply.js';
import { captureBefore, finishRecord } from '../core/history.js';

const baseName = p => p.split(/[\\/]/).pop();

export const failureList = failed =>
  failed.length ? failed.map(f => ({ name: baseName(f.path), error: friendlyWriteError(f.error, f.path) })) : null;

// One write run at a time. `tagging` locks the toolbar and folder switching for the whole run.
// Refuses to start while another run (or a busy operation) is in progress.
export async function withWriteLock(state, fn) {
  const s = state.get();
  if (s.tagging || s.busy) return;
  state.set({ tagging: true });
  try {
    await fn();
  } finally {
    state.set({ tagging: false, busy: false });
  }
}

// Writes `ops`, saves provenance (also after a partial failure) and publishes the outcome.
// summarize(result, provError) -> final message. stoppedPrefix: e.g. "Tagging stopped".
// historyLabel: when given, the photos written successfully become one undo record.
// onApplied(photo): after each photo written. Resolves { started: false } only when ExifTool
// could not start (nothing was written).
export async function runWrites(state, { ops, folder, progressLabel, stoppedPrefix, summarize, historyLabel, onApplied }) {
  state.set({ busy: true, message: null, tagFailures: null });
  const { prov, photos, history } = state.get();
  const opPhotos = ops.map(o => o.photo);
  const before = historyLabel && history ? captureBefore(opPhotos, prov) : null;
  const succeeded = new Set();
  // Pushes the record (if any photo was written) and returns the state patch for it.
  const record = () => {
    const r = before && finishRecord(historyLabel, folder, before, opPhotos, prov, succeeded);
    if (!r) return {};
    history.push(r);
    return { historyVersion: (state.get().historyVersion ?? 0) + 1 };
  };
  let result = { done: 0, failed: [], skipped: [] };
  let provError = false;
  if (ops.length) {
    let exiftool;
    try {
      exiftool = await getExifTool();
    } catch (err) {
      state.set({ message: `Couldn't start ExifTool: ${err?.message ?? err}` });
      return { started: false };
    }
    state.set({ message: progressLabel(0, ops.length) });
    let stopped = null;
    try {
      result = await applyOps(ops, {
        exiftool, prov, statFile,
        onWriteFailed: path => removeExifToolTemp(path).catch(err => console.warn('Could not remove ExifTool temp file', err)),
        onProgress: (d, t) => state.set({ message: progressLabel(d, t) }),
        onApplied: op => { succeeded.add(op.photo.path); onApplied?.(op.photo); },
      });
    } catch (err) {
      stopped = err;
    }
    try {
      await saveProvenance(prov);
    } catch (err) {
      console.warn('Could not save provenance', err);
      provError = true;
    }
    if (stopped) {
      const same = shouldApplyPhotos(state.get().folder, folder);
      state.set({ message: `${stoppedPrefix}: ${stopped?.message ?? stopped}`, prov, ...record(), ...(same ? { photos: [...photos] } : {}) });
      return { started: true, result };
    }
  }
  state.set({
    ...(shouldApplyPhotos(state.get().folder, folder) ? { photos: [...photos] } : {}),
    ...record(),
    prov,
    message: summarize(result, provError),
    tagFailures: failureList(result.failed),
  });
  return { started: true, result };
}
