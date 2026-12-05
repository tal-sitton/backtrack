// Gallery order: capture time ascending (unknown times last), then file name.
export function comparePhotos(a, b) {
  if (a.wallMs === null && b.wallMs !== null) return 1;
  if (b.wallMs === null && a.wallMs !== null) return -1;
  if (a.wallMs !== b.wallMs && a.wallMs !== null) return a.wallMs - b.wallMs;
  return a.name.localeCompare(b.name);
}
