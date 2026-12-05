// Executes planned GPS writes/removes/restores one file at a time, keeping provenance in step.
//
// Ops: { photo, kind: 'write', lat, lon, source } | { photo, kind: 'remove' }
//    | { photo, kind: 'restore', gps: {lat, lon} | null, entry, expect?: { size, mtimeMs } }
// A restore (undo/redo) puts back exactly `gps` and the provenance `entry` (undefined deletes it).
// Every file is stat'ed first: a read-only file fails without calling ExifTool (which would
// leave a temp file behind), and with `expect` a file that changed outside the app is skipped.
// onWriteFailed(path) fires when ExifTool itself failed on a file (e.g. to clean up its temp file).
import { gpsWriteArgs, gpsRemoveArgs, writeSucceeded } from './exiftool-protocol.js';

export const READ_ONLY_ERROR = 'file is read-only';

const messageOf = e => (e instanceof Error ? e.message : String(e));

// The location the file should have once the op is done.
function targetGps(op) {
  if (op.kind === 'write') return { lat: op.lat, lon: op.lon };
  if (op.kind === 'restore' && op.gps) return { lat: op.gps.lat, lon: op.gps.lon };
  return null;
}

async function runOp(op, gps, { exiftool }) {
  const { photo } = op;
  const args = gps ? gpsWriteArgs(photo.path, gps.lat, gps.lon) : gpsRemoveArgs(photo.path);
  const res = await exiftool.run(args);
  if (!writeSucceeded(res)) throw new Error(res.stderr.trim() || res.stdout.trim() || 'ExifTool did not update the file');
}

function recordProvenance(op, old, photo, prov) {
  prov.rekey(old, photo);
  if (op.kind === 'restore') {
    prov.delete(photo);
    if (op.entry !== undefined) prov.set(photo, structuredClone(op.entry));
  } else {
    prov.set(photo, { source: op.kind === 'write' ? op.source : 'removed' });
  }
}

// onApplied(op) fires after each op whose file and provenance were both updated.
export async function applyOps(ops, { exiftool, prov, statFile, onProgress, onApplied, onWriteFailed }) {
  const failed = [];
  const skipped = [];
  let done = 0, processed = 0;
  for (const op of ops) {
    const { photo } = op;
    const old = { path: photo.path, size: photo.size, mtimeMs: photo.mtimeMs };
    const gps = targetGps(op);
    try {
      const now = await statFile(photo.path);
      if (op.expect && (now.size !== op.expect.size || now.mtimeMs !== op.expect.mtimeMs)) {
        skipped.push({ path: photo.path, reason: 'changed since' });
        onProgress?.(++processed, ops.length);
        continue;
      }
      if (now.readonly) throw new Error(READ_ONLY_ERROR);
      try {
        await runOp(op, gps, { exiftool });
      } catch (e) {
        await Promise.resolve(onWriteFailed?.(photo.path)).catch(() => {});
        throw e;
      }
    } catch (e) {
      failed.push({ path: photo.path, error: messageOf(e) });
      onProgress?.(++processed, ops.length);
      continue;
    }
    // The file is written from here on, so the photo reflects it even if stat fails.
    photo.gps = gps;
    try {
      const { size, mtimeMs } = await statFile(photo.path);
      photo.size = size;
      photo.mtimeMs = mtimeMs;
      recordProvenance(op, old, photo, prov);
      done++;
    } catch (e) {
      failed.push({ path: photo.path, error: messageOf(e) });
      onProgress?.(++processed, ops.length);
      continue;
    }
    onApplied?.(op);
    onProgress?.(++processed, ops.length);
  }
  return { done, failed, skipped };
}
