// Pure helpers for the map's pins.
export function pinsToShow(photos, selected) {
  const pool = selected.size ? photos.filter(p => selected.has(p.path)) : photos;
  return pool.filter(p => p.gps);
}

// Identifies the set of pins (not their positions), so the map refits only when it changes.
export const pinSetKey = pins => pins.map(p => p.path).sort().join('\n');

// A pin is draggable only for a single selected, located photo while nothing else is writing.
export function canDragPin(photos, { selected, busy, tagging }) {
  if (busy || tagging || selected.size !== 1) return false;
  const [path] = selected;
  return photos.some(p => p.path === path && p.gps && !p.loading);
}
