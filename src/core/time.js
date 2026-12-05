import { DEFAULT_CORRECTION } from './correction.js';
import { containingVisit } from './match.js';
export { DEFAULT_CORRECTION };

const MIN = 60000;

export function parseExifDateTime(s) {
  const m = /^(\d{4}):(\d{2}):(\d{2}) (\d{2}):(\d{2}):(\d{2})/.exec(String(s ?? ''));
  if (!m) return null;
  const [y, mo, d, h, mi, se] = m.slice(1).map(Number);
  if (y === 0 || mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  return Date.UTC(y, mo - 1, d, h, mi, se);
}

export function parseOffset(s) {
  const m = /^([+-])(\d{2}):(\d{2})$/.exec(String(s ?? '').trim());
  if (!m) return null;
  const v = Number(m[2]) * 60 + Number(m[3]);
  return m[1] === '-' ? -v : v;
}

const dtfCache = new Map();
function zoneOffsetAt(tz, utcMs) {
  let dtf = dtfCache.get(tz);
  if (!dtf) {
    dtf = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric',
      month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' });
    dtfCache.set(tz, dtf);
  }
  const p = {};
  for (const { type, value } of dtf.formatToParts(new Date(utcMs))) p[type] = Number(value);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour % 24, p.minute, p.second);
  return Math.round((asUtc - Math.floor(utcMs / 1000) * 1000) / MIN);
}

export function zonedWallToUtc(wallMs, zone) {
  const fixed = /^UTC([+-])(\d{2}):(\d{2})$/.exec(zone);
  if (fixed) {
    const v = Number(fixed[2]) * 60 + Number(fixed[3]);
    return wallMs - (fixed[1] === '-' ? -v : v) * MIN;
  }
  let u = wallMs;
  for (let i = 0; i < 2; i++) u = wallMs - zoneOffsetAt(zone, u) * MIN;
  return u;
}

// Index of the last element with key(el) <= x, or -1.
function lastAtOrBefore(arr, x, key) {
  let lo = 0, hi = arr.length - 1, r = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (key(arr[mid]) <= x) { r = mid; lo = mid + 1; } else hi = mid - 1;
  }
  return r;
}

// Nearest entry to utcMs: { offsetMin, dist } (dist 0 inside a visit). Ties go to the earlier entry.
function nearest(index, utcMs) {
  const v = containingVisit(index, utcMs);
  if (v) return { offsetMin: v.offsetMin, dist: 0 };
  const pi = lastAtOrBefore(index.points, utcMs, p => p.t);
  const before = pi >= 0 ? index.points[pi] : null;
  const after = pi + 1 < index.points.length ? index.points[pi + 1] : null;
  if (!before && !after) return null;
  if (!after) return { offsetMin: before.offsetMin, dist: utcMs - before.t };
  if (!before) return { offsetMin: after.offsetMin, dist: after.t - utcMs };
  const db = utcMs - before.t, da = after.t - utcMs;
  return db <= da ? { offsetMin: before.offsetMin, dist: db } : { offsetMin: after.offsetMin, dist: da };
}

export function offsetAt(index, utcMs) {
  const n = nearest(index, utcMs);
  return n ? n.offsetMin : null;
}

const offsetsCache = new WeakMap();
function distinctOffsets(index) {
  let s = offsetsCache.get(index);
  if (!s) {
    s = new Set();
    for (const v of index.visits) s.add(v.offsetMin);
    for (const p of index.points) s.add(p.offsetMin);
    s.delete(null); s.delete(undefined);
    offsetsCache.set(index, s);
  }
  return s;
}

export function resolveLocalWall(wallMs, index) {
  const offsets = distinctOffsets(index);
  if (offsets.size === 0) return null;
  let best = null;
  for (const off of offsets) {
    const u = wallMs - off * MIN;
    const n = nearest(index, u);
    if (!n || n.offsetMin !== off) continue;
    if (!best || n.dist < best.dist || (n.dist === best.dist && u < best.u)) best = { u, dist: n.dist };
  }
  if (best) return best.u;
  const off = offsetAt(index, wallMs);
  return off == null ? null : wallMs - off * MIN;
}

export function photoUtcMs(photo, correction, index) {
  if (photo.wallMs == null) return null;
  const wall = photo.wallMs + (correction.driftMin || 0) * MIN;
  if (photo.offsetMin != null) return wall - photo.offsetMin * MIN;
  if (correction.zone.mode === 'fixed') return zonedWallToUtc(wall, correction.zone.tz);
  return resolveLocalWall(wall, index);
}
