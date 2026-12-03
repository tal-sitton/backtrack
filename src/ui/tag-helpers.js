// Pure helpers for the tag flow.
export const tagChoices = () => [
  { id: 'all', label: 'Overwrite all' },
  { id: 'without', label: 'Tag only the ones without a location', default: true },
  { id: 'cancel', label: 'Cancel' },
];

// A finished run may only put its photos back if the user is still in the folder it started in.
export const shouldApplyPhotos = (currentFolder, runFolder) => currentFolder === runFolder;

export const progressLabel = (done, total) => `Tagging ${done} of ${total}…`;

// planTag counts what it planned; files that failed to write are moved out of tagged/removed.
export function summaryCounts(counts, ops, failed) {
  const bad = new Set(failed.map(f => f.path));
  let tagged = counts.tagged, removed = counts.removed;
  for (const op of ops) {
    if (!bad.has(op.photo.path)) continue;
    if (op.kind === 'write') tagged--; else removed--;
  }
  return { tagged, noData: counts.noData, noDate: counts.noDate, removed, failed: failed.length };
}
