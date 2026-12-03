// Undo / redo of the latest photo write or clock-correction change (current folder, this session).
import { withWriteLock, runWrites } from './run-writes.js';
import { isTextInput } from './gallery.js';
import { shortcutKey } from './shortcut-key.js';
import { planRestore, restoreMessage } from '../core/history.js';
import { updateFolderCorrections } from './correction-helpers.js';
import { saveSettings, saveProvenance } from '../platform/storage.js';

const peek = (history, direction) => (direction === 'undo' ? history.peekUndo() : history.peekRedo());
const bump = state => ({ historyVersion: (state.get().historyVersion ?? 0) + 1 });

// Moves the record to the other stack, unless the history changed meanwhile.
function mark(state, history, record, direction, stats) {
  if (state.get().history !== history || peek(history, direction) !== record) return {};
  if (direction === 'undo') history.markUndone(stats); else history.markRedone(stats);
  return bump(state);
}

export function canRestore(s, direction) {
  const h = s.history;
  if (!h || s.busy || s.tagging) return false;
  return direction === 'undo' ? h.canUndo() : h.canRedo();
}

export function restore(state, direction) {
  const s = state.get();
  if (!canRestore(s, direction)) return;
  const record = peek(s.history, direction);
  if (record.kind === 'correction') return restoreCorrection(state, record, direction);
  return withWriteLock(state, () => restorePhotos(state, record, direction));
}

async function restorePhotos(state, record, direction) {
  const { photos, folder, history } = state.get();
  const { ops, skipped } = planRestore(record, direction, new Map(photos.map(p => [p.path, p])));
  const stats = new Map();
  const verb = direction === 'undo' ? 'Undoing' : 'Redoing';
  const outcome = await runWrites(state, {
    ops, folder,
    progressLabel: (d, t) => `${verb} ${d} of ${t}…`,
    stoppedPrefix: direction === 'undo' ? 'Undo stopped' : 'Redo stopped',
    onApplied: photo => stats.set(photo.path, { size: photo.size, mtimeMs: photo.mtimeMs }),
    summarize: (result, provError) =>
      restoreMessage(direction, record.label, { skipped: [...skipped, ...result.skipped], failed: result.failed.length })
      + (provError ? ' (could not save tag history)' : ''),
  });
  // ExifTool didn't start: nothing was written, so the record stays where it is.
  if (!outcome?.started) return;
  state.set(mark(state, history, record, direction, stats));
}

async function restoreCorrection(state, record, direction) {
  const s = state.get();
  const { history, prov } = s;
  const target = direction === 'undo' ? record.before : record.after;
  const other = direction === 'undo' ? record.after : record.before;
  const byPath = new Map(s.photos.map(p => [p.path, p]));

  const folderChanged = JSON.stringify(target.folderCorrection) !== JSON.stringify(other.folderCorrection);
  const settings = folderChanged
    ? updateFolderCorrections(s.settings ?? {}, record.folder, structuredClone(target.folderCorrection))
    : s.settings;

  const skipped = [];
  let provChanged = false;
  for (const [path, correction] of Object.entries(target.overrides ?? {})) {
    const photo = byPath.get(path);
    if (!photo) { skipped.push({ path, reason: 'not in this folder' }); continue; }
    if (photo.loading) { skipped.push({ path, reason: 'still loading' }); continue; }
    // Only the correction key changes; the location source stays as it is.
    prov.set(photo, { correction: structuredClone(correction) });
    provChanged = true;
  }

  state.set({
    settings, prov,
    message: restoreMessage(direction, record.label, { skipped, failed: 0 }),
    tagFailures: null,
    ...mark(state, history, record, direction),
  });
  try {
    if (folderChanged) await saveSettings({ folderCorrections: settings.folderCorrections });
    if (provChanged) await saveProvenance(prov);
  } catch (err) {
    state.set({ message: `Could not save clock correction: ${err?.message ?? err}` });
  }
}

// Ctrl+Z undoes; Ctrl+Shift+Z and Ctrl+Y redo. Text fields keep their own undo, and nothing
// happens while a dialog is open.
export function installUndoShortcuts(state) {
  document.addEventListener('keydown', e => {
    if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
    const key = shortcutKey(e);
    let direction = null;
    if (key === 'z') direction = e.shiftKey ? 'redo' : 'undo';
    else if (key === 'y' && !e.shiftKey) direction = 'redo';
    if (!direction) return;
    if (isTextInput(document.activeElement) || document.querySelector('dialog[open]')) return;
    e.preventDefault();
    if (e.repeat) return; // holding the keys must not undo a whole stack
    restore(state, direction);
  });
}
