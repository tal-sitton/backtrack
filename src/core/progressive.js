// Pure helpers for progressive folder loading.

// Coalesces update requests: the first fires at once, later ones at most once per
// intervalMs. flush() runs a pending update now (final update on completion).
export function createBatcher(fn, intervalMs, {
  now = () => Date.now(),
  schedule = (cb, delay) => { const id = setTimeout(cb, delay); return () => clearTimeout(id); },
} = {}) {
  let last = -Infinity;
  let cancelTimer = null;
  let dirty = false;
  function fire() {
    cancelTimer = null;
    dirty = false;
    last = now();
    fn();
  }
  return {
    request() {
      if (cancelTimer) { dirty = true; return; }
      const wait = last + intervalMs - now();
      if (wait <= 0) { fire(); return; }
      dirty = true;
      cancelTimer = schedule(fire, wait);
    },
    flush() {
      if (!dirty) return;
      cancelTimer?.();
      fire();
    },
    cancel() {
      cancelTimer?.();
      cancelTimer = null;
      dirty = false;
    },
  };
}

export function joinPath(folder, name) {
  const sep = folder.includes('\\') ? '\\' : '/';
  return folder.endsWith(sep) ? folder + name : folder + sep + name;
}

export function makePlaceholder(folder, name) {
  return {
    path: joinPath(folder, name), name,
    size: null, mtimeMs: null, wallMs: null, offsetMin: null, gps: null, thumbUrl: null, loading: true,
  };
}

// Photos still being read (or never finished) must not be written to.
export const settled = photos => photos.filter(p => !p.loading);
export const hasUnfinished = photos => photos.some(p => p.loading);
