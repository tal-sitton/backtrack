// Undo/redo history for the current folder and session. Pure: no I/O.
//
// Photos record:     { kind: 'photos', label, folder, items: [{ path, before, after }] }
//   before/after:    { gps: {lat, lon} | null, entry: provenance entry (deep clone) | undefined, size, mtimeMs }
// Correction record: { kind: 'correction', label, folder, before, after }
//   before/after:    { folderCorrection: correction | undefined, overrides: { [path]: correction | undefined } }

const clone = v => (v === undefined ? undefined : structuredClone(v));

// After an undo the `before` side describes the files as they now are (new size/mtime);
// after a redo the `after` side does. Only photo items that were actually restored change.
function withStats(record, side, stats) {
  if (record.kind !== 'photos' || !stats?.size) return record;
  return {
    ...record,
    items: record.items.map(it => {
      const s = stats.get(it.path);
      return s ? { ...it, [side]: { ...it[side], size: s.size, mtimeMs: s.mtimeMs } } : it;
    }),
  };
}

export function createHistory({ limit = 50 } = {}) {
  let undo = [];
  let redo = [];
  return {
    push(record) {
      undo.push(record);
      if (undo.length > limit) undo = undo.slice(undo.length - limit);
      redo = [];
    },
    canUndo: () => undo.length > 0,
    canRedo: () => redo.length > 0,
    peekUndo: () => undo[undo.length - 1],
    peekRedo: () => redo[redo.length - 1],
    // stats: Map path -> { size, mtimeMs } of the photos the undo restored.
    markUndone(stats) {
      const r = undo.pop();
      if (r) redo.push(withStats(r, 'before', stats));
    },
    markRedone(stats) {
      const r = redo.pop();
      if (r) undo.push(withStats(r, 'after', stats));
    },
    clear() { undo = []; redo = []; },
  };
}

const snapshot = (photo, prov) => ({
  gps: photo.gps ? { lat: photo.gps.lat, lon: photo.gps.lon } : null,
  entry: clone(prov.get(photo)),
  size: photo.size,
  mtimeMs: photo.mtimeMs,
});

// Map path -> snapshot, taken right before a write run.
export function captureBefore(photos, prov) {
  return new Map(photos.map(p => [p.path, snapshot(p, prov)]));
}

// Builds the record of a finished write run, or null when no photo was written.
export function finishRecord(label, folder, beforeSnapshots, photos, prov, succeededPaths) {
  const ok = new Set(succeededPaths);
  const items = photos
    .filter(p => ok.has(p.path) && beforeSnapshots.has(p.path))
    .map(p => ({ path: p.path, before: beforeSnapshots.get(p.path), after: snapshot(p, prov) }));
  return items.length ? { kind: 'photos', label, folder, items } : null;
}

// Plans the restore ops for undoing (back to `before`) or redoing (back to `after`) a photos
// record. A photo is only restored when the app's view of the file still matches the other
// side; each op also carries `expect` so the write re-checks the file on disk.
export function planRestore(record, direction, photosByPath) {
  const [target, current] = direction === 'undo' ? ['before', 'after'] : ['after', 'before'];
  const ops = [];
  const skipped = [];
  for (const it of record.items) {
    const photo = photosByPath.get(it.path);
    const want = it[current];
    if (!photo) skipped.push({ path: it.path, reason: 'not in this folder' });
    else if (photo.loading) skipped.push({ path: it.path, reason: 'still loading' });
    else if (photo.size !== want.size || photo.mtimeMs !== want.mtimeMs) skipped.push({ path: it.path, reason: 'changed since' });
    else ops.push({
      photo, kind: 'restore',
      gps: clone(it[target].gps), entry: clone(it[target].entry),
      expect: { size: want.size, mtimeMs: want.mtimeMs },
    });
  }
  return { ops, skipped };
}

export function captureCorrection(settings, folder, photos, prov) {
  return {
    folderCorrection: clone(settings?.folderCorrections?.[folder]),
    overrides: Object.fromEntries(photos.map(p => [p.path, clone(prov.get(p)?.correction)])),
  };
}

export function correctionRecord(label, folder, before, after) {
  if (JSON.stringify(before) === JSON.stringify(after)) return null;
  return { kind: 'correction', label, folder, before, after };
}

export function restoreMessage(direction, label, { skipped, failed }) {
  const parts = [`${direction === 'undo' ? 'Undid' : 'Redid'}: ${label}`];
  const reasons = new Map();
  for (const s of skipped) reasons.set(s.reason, (reasons.get(s.reason) ?? 0) + 1);
  for (const [reason, n] of reasons) parts.push(`${n} skipped (${reason})`);
  if (failed) parts.push(`${failed} could not be written`);
  return parts.join(', ');
}
