// The letter a Ctrl/Cmd shortcut refers to, independent of the keyboard layout.
// A Latin e.key wins (so AZERTY's 'z' stays 'z'); otherwise (e.g. Hebrew 'ז') the
// physical key from e.code is used. '' for anything that is not a letter key.
export function shortcutKey(e) {
  if (typeof e.key === 'string' && /^[a-z]$/i.test(e.key)) return e.key.toLowerCase();
  if (typeof e.code === 'string' && /^Key[A-Z]$/.test(e.code)) return e.code.slice(3).toLowerCase();
  return '';
}

const ZOOM_CODES = new Set(['Equal', 'Minus', 'Digit0', 'NumpadAdd', 'NumpadSubtract', 'Numpad0']);

// Ctrl/Cmd + '=', '+', '-', '0' (main row or numpad): the browser's page-zoom keys.
export function isPageZoomKey(e) {
  if (!(e.ctrlKey || e.metaKey) || e.altKey) return false;
  return ZOOM_CODES.has(e.code) || ['=', '+', '-', '0'].includes(e.key);
}
