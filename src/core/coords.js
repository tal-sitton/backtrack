const PAIR = /^\s*(-?\d+(?:\.\d+)?)\s*°?\s*,\s*(-?\d+(?:\.\d+)?)\s*°?\s*$/;

export function parseLatLng(s) {
  if (typeof s !== 'string') return null;
  const m = PAIR.exec(s);
  if (!m) return null;
  const lat = Number(m[1]);
  const lon = Number(m[2]);
  if (Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
  return { lat, lon };
}

export function parseIsoOffsetMin(iso) {
  const m = /([+-])(\d\d):(\d\d)$/.exec(iso);
  if (!m) return 0; // 'Z' or no suffix
  const min = Number(m[2]) * 60 + Number(m[3]);
  return m[1] === '-' ? -min : min;
}
