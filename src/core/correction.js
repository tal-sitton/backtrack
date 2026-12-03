export const DEFAULT_CORRECTION = { zone: { mode: 'local' }, driftMin: 0 };

export function parseDrift(text) {
  const m = /^\s*([+\-\u2212])?\s*(\d+(?:\.\d+)?)\s*(h|min|m)?\s*$/i.exec(String(text ?? ''));
  if (!m) return null;
  const unit = (m[3] || 'min').toLowerCase();
  const v = Math.round(parseFloat(m[2]) * (unit === 'h' ? 60 : 1));
  return m[1] === '-' || m[1] === '\u2212' ? -v : v;
}

export function formatDrift(min) {
  const sign = min < 0 ? '\u2212' : '+';
  const a = Math.abs(min);
  return a !== 0 && a % 60 === 0 ? `${sign}${a / 60} h` : `${sign}${a} min`;
}

export function effectiveCorrection(entry, folderCorrection) {
  return entry && entry.correction ? entry.correction : folderCorrection;
}
