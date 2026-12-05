export const DEFAULT_GAPS = { interpolateMs: 15 * 60_000, nearestMs: 30 * 60_000 };

// Index of the last element with key(el) <= x, or -1.
function lastAtOrBefore(arr, x, key) {
  let lo = 0, hi = arr.length - 1, r = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (key(arr[mid]) <= x) { r = mid; lo = mid + 1; } else hi = mid - 1;
  }
  return r;
}

// prefixMax[i] = max endMs over visits[0..i]; lets the backward walk stop early.
const prefixCache = new WeakMap();
function prefixMaxEnd(visits) {
  let p = prefixCache.get(visits);
  if (!p) {
    p = new Array(visits.length);
    let m = -Infinity;
    for (let i = 0; i < visits.length; i++) { m = Math.max(m, visits[i].endMs); p[i] = m; }
    prefixCache.set(visits, p);
  }
  return p;
}

// Shortest visit with startMs <= t <= endMs, or null.
export function containingVisit(index, t) {
  const visits = index.visits;
  const prefix = prefixMaxEnd(visits);
  let best = null;
  for (let i = lastAtOrBefore(visits, t, v => v.startMs); i >= 0 && prefix[i] >= t; i--) {
    const v = visits[i];
    if (v.endMs >= t && (!best || v.endMs - v.startMs < best.endMs - best.startMs)) best = v;
  }
  return best;
}

export function matchLocation(index, utcMs, gaps = DEFAULT_GAPS) {
  const v = containingVisit(index, utcMs);
  if (v) return { lat: v.lat, lon: v.lon, how: 'visit' };

  const pts = index.points;
  const pi = lastAtOrBefore(pts, utcMs, p => p.t);
  const before = pi >= 0 ? pts[pi] : null;
  const after = pi + 1 < pts.length ? pts[pi + 1] : null;

  if (before && after) {
    const db = utcMs - before.t, da = after.t - utcMs;
    if (db <= gaps.interpolateMs && da <= gaps.interpolateMs) {
      if (db === 0) return { lat: before.lat, lon: before.lon, how: 'interpolated' };
      const f = db / (after.t - before.t);
      return { lat: before.lat + (after.lat - before.lat) * f, lon: before.lon + (after.lon - before.lon) * f, how: 'interpolated' };
    }
  }
  let near = null, nd = Infinity;
  if (before) { near = before; nd = utcMs - before.t; }
  if (after && after.t - utcMs < nd) { near = after; nd = after.t - utcMs; }
  if (near && nd <= gaps.nearestMs) return { lat: near.lat, lon: near.lon, how: 'nearest' };
  return null;
}
