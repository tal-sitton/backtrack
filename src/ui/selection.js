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
