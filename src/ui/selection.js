// Pure selection logic for the gallery.

export function selectAll(orderedPaths) {
  return new Set(orderedPaths);
}

export function applyClick(selected, orderedPaths, path, { ctrl = false, shift = false } = {}, anchor = null) {
  if (shift) {
    const from = anchor == null ? -1 : orderedPaths.indexOf(anchor);
    const to = orderedPaths.indexOf(path);
    if (from < 0 || to < 0) return { selected: new Set([path]), anchor: path };
    const [lo, hi] = from <= to ? [from, to] : [to, from];
    return { selected: new Set(orderedPaths.slice(lo, hi + 1)), anchor };
  }
  if (ctrl) {
    const next = new Set(selected);
    if (next.has(path)) next.delete(path); else next.add(path);
    return { selected: next, anchor: path };
  }
  return { selected: new Set([path]), anchor: path };
}

// The photo an arrow key moves to in a grid of `columns` per row: ←/→ one photo, ↑/↓ one row.
// Stays put at the edges (↓ into a shorter last row lands on its last photo). index -1 (nothing
// selected yet) starts at the first photo. null for any other key or an empty list.
export function arrowStep(index, key, columns, count) {
  const deltas = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -columns, ArrowDown: columns };
  if (!(key in deltas) || count <= 0) return null;
  if (index < 0) return 0;
  const to = index + deltas[key];
  if (to < 0) return index;
  return Math.min(count - 1, to);
}
