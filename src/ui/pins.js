// Pure helpers for the map's pins.
export function pinsToShow(photos, selected) {
  const pool = selected.size ? photos.filter(p => selected.has(p.path)) : photos;
  return pool.filter(p => p.gps);
}

// The selected pins are draggable while nothing else is writing, once every selected photo
// has finished loading and at least one of them has a location.
export function canDragPin(photos, { selected, busy, tagging }) {
  if (busy || tagging || !selected.size) return false;
  const sel = photos.filter(p => selected.has(p.path));
  return sel.every(p => !p.loading) && sel.some(p => p.gps);
}

// New positions for the located photos moved together by (dLat, dLon): latitude clamped to
// the poles, longitude wrapped into [-180, 180).
export function shiftPositions(photos, dLat, dLon) {
  const wrap = lon => ((((lon + 180) % 360) + 360) % 360) - 180;
  return photos.filter(p => p.gps).map(p => ({
    path: p.path,
    lat: Math.max(-90, Math.min(90, p.gps.lat + dLat)),
    lon: wrap(p.gps.lon + dLon),
  }));
}
