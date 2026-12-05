import { createVirtualGrid } from './virtual-grid.js';
import { shortcutKey } from './shortcut-key.js';
import { applyClick, selectAll, arrowStep } from './selection.js';
import { locationSource, statusColor } from '../core/provenance.js';
import { loadFallbackThumb } from '../platform/photos.js';
import { loadSettings, saveSettings } from '../platform/storage.js';
import { openPhotoViewer } from './photo-viewer.js';
import {
  DEFAULT_THUMB, clampThumb, thumbFromWheel, thumbFromPinch, cellHeightFor,
  anchorFromPoint, anchorScrollTop,
} from './zoom-helpers.js';

const MAX_FALLBACK = 2;

export const isTextInput = el =>
  el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable);

export function createGallery({ container, state }) {
  const pending = new Set();
  let queue = [];
  let running = 0;
  let gen = 0; // bumped when the photo list is replaced; stale decodes are discarded
  let cursor = null; // the photo last clicked or moved to with the arrow keys

  function pump() {
    while (running < MAX_FALLBACK && queue.length) {
      const photo = queue.shift();
      running++;
      const myGen = gen;
      loadFallbackThumb(photo.path)
        .then(url => {
          if (myGen === gen) photo.thumbUrl = url; else URL.revokeObjectURL(url);
        })
        .catch(() => { if (myGen === gen) photo.thumbUrl = ''; }) // '' = tried and failed; never retried
        .finally(() => {
          running--;
          if (myGen === gen) pending.delete(photo);
          grid.refresh();
          pump();
        });
    }
  }

  function renderCell(i, cell) {
    const s = state.get();
    const photo = s.photos[i];
    cell.classList.toggle('selected', s.selected.has(photo.path));
    cell.title = photo.name;
    cell.classList.toggle('loading', !!photo.loading);
    if (photo.thumbUrl) {
      const img = document.createElement('img');
      img.src = photo.thumbUrl;
      img.draggable = false;
      img.alt = photo.name;
      cell.appendChild(img);
    } else if (photo.thumbUrl === null && !photo.loading && !pending.has(photo)) {
      pending.add(photo);
      queue.push(photo);
      queueMicrotask(pump);
    }
    if (!photo.loading) {
      const dot = document.createElement('span');
      dot.className = `dot ${statusColor(locationSource(photo, s.prov.get(photo)))}`;
      cell.appendChild(dot);
    }
    if (s.prov.get(photo)?.correction) {
      const clock = document.createElement('span');
      clock.className = 'clock-badge';
      clock.textContent = '\u{1F552}';
      clock.title = 'Has its own clock correction';
      cell.appendChild(clock);
    }
    const name = document.createElement('span');
    name.className = 'cell-name';
    name.textContent = photo.name;
    cell.appendChild(name);
    cell.addEventListener('click', e => {
      const cur = state.get();
      const r = applyClick(cur.selected, cur.photos.map(p => p.path), photo.path,
        { ctrl: e.ctrlKey || e.metaKey, shift: e.shiftKey }, cur.anchor);
      state.set({ selected: r.selected, anchor: r.anchor });
      cursor = photo.path;
      container.focus();
    });
    cell.addEventListener('dblclick', e => {
      if (e.ctrlKey || e.metaKey || e.shiftKey || photo.loading) return;
      openPhotoViewer(state, photo.path);
    });
  }

  const grid = createVirtualGrid(container, {
    cellWidth: DEFAULT_THUMB, cellHeight: cellHeightFor(DEFAULT_THUMB),
    getCount: () => state.get().photos.length, renderCell,
  });

  // --- Thumbnail size: ctrl+wheel (touchpad pinch / mouse) and two-finger touch pinch ---
  let thumb = DEFAULT_THUMB;
  let saveTimer = null;
  container.style.setProperty('--cell-h', `${cellHeightFor(thumb)}px`);

  // cx/cy: gesture centre in client coords; the photo under it stays put while resizing.
  function setThumb(size, cx, cy) {
    size = clampThumb(size);
    if (size === thumb) return;
    const m = grid.metrics();
    const rect = container.getBoundingClientRect();
    const anchor = anchorFromPoint({
      x: cx - rect.left, y: cy - rect.top, scrollTop: container.scrollTop,
      cellWidth: m.cellWidth, cellHeight: m.cellHeight, columns: m.columns, count: state.get().photos.length,
    });
    thumb = size;
    const h = cellHeightFor(size);
    container.style.setProperty('--cell-h', `${h}px`);
    grid.setCellSize(size, h);
    if (anchor) {
      container.scrollTop = anchorScrollTop({ ...anchor, columns: grid.metrics().columns, cellHeight: h });
      grid.refresh();
    }
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      saveSettings({ thumbSize: thumb }).catch(err => console.warn('Could not save thumbSize', err));
    }, 300);
  }

  loadSettings()
    .then(s => {
      if (thumb === DEFAULT_THUMB && !saveTimer) {
        thumb = clampThumb(s.thumbSize);
        const h = cellHeightFor(thumb);
        container.style.setProperty('--cell-h', `${h}px`);
        grid.setCellSize(thumb, h);
      }
    })
    .catch(() => {});

  container.addEventListener('wheel', e => {
    if (!e.ctrlKey) return;
    e.preventDefault(); // never let the page zoom
    setThumb(thumbFromWheel(thumb, e.deltaY, e.deltaMode), e.clientX, e.clientY);
  }, { passive: false });

  const pointers = new Map();
  let pinch = null;
  let suppressClickUntil = 0;
  const dist = () => {
    const [a, b] = [...pointers.values()];
    return Math.hypot(a.x - b.x, a.y - b.y);
  };
  const centre = () => {
    const [a, b] = [...pointers.values()];
    return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  };
  container.addEventListener('pointerdown', e => {
    if (e.pointerType !== 'touch') return;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.size === 2) {
      pinch = { startDist: Math.max(1, dist()), startSize: thumb };
      suppressClickUntil = Date.now() + 1000; // refreshed on release
    }
  });
  container.addEventListener('pointermove', e => {
    if (!pointers.has(e.pointerId)) return;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pinch && pointers.size === 2) {
      const c = centre();
      setThumb(thumbFromPinch(pinch.startSize, dist() / pinch.startDist), c.x, c.y);
    }
  });
  const endPointer = (e, cancelled) => {
    if (!pointers.delete(e.pointerId)) return;
    if (pointers.size < 2 && pinch) {
      pinch = null;
      suppressClickUntil = cancelled ? 0 : Date.now() + 300;
    }
  };
  container.addEventListener('pointerup', e => endPointer(e, false));
  container.addEventListener('pointercancel', e => endPointer(e, true));
  // Stop the browser claiming a two-finger move as a pan (it would cancel the pointers).
  const blockTwoFingerPan = e => { if (e.touches.length >= 2) e.preventDefault(); };
  container.addEventListener('touchstart', blockTwoFingerPan, { passive: false });
  container.addEventListener('touchmove', blockTwoFingerPan, { passive: false });
  // A click on empty space (not on a photo or the progress bar) clears the selection, like Esc.
  // Both press and release must be on empty space, and never at the end of a pinch.
  const isEmptySpot = target => !target.closest('.grid-cell, .load-progress-wrap');
  let pressedEmpty = false;
  container.addEventListener('pointerdown', e => { pressedEmpty = e.isPrimary && isEmptySpot(e.target); });
  container.addEventListener('click', e => {
    if (!pressedEmpty || !isEmptySpot(e.target) || Date.now() < suppressClickUntil) return;
    if (e.ctrlKey || e.metaKey || e.shiftKey) return;
    if (state.get().selected.size) state.set({ selected: new Set(), anchor: null });
  });

  // A pinch must not select the photo the fingers happen to lift from.
  container.addEventListener('click', e => {
    if (Date.now() < suppressClickUntil) { e.stopPropagation(); e.preventDefault(); }
  }, true);

  // Progress bar pinned to the top of the scroll area (zero-height sticky wrapper, so it
  // never shifts the grid).
  const progressWrap = document.createElement('div');
  progressWrap.className = 'load-progress-wrap';
  const progressBox = document.createElement('div');
  progressBox.className = 'load-progress';
  const progressText = document.createElement('span');
  const progressTrack = document.createElement('div');
  progressTrack.className = 'load-progress-track';
  const progressFill = document.createElement('div');
  progressTrack.appendChild(progressFill);
  progressBox.append(progressText, progressTrack);
  progressWrap.appendChild(progressBox);
  progressWrap.hidden = true;
  container.prepend(progressWrap);

  let lastLoadId = state.get().loadId;
  let lastCount = state.get().photos.length;
  let lastReveal = state.get().reveal;
  state.subscribe(s => {
    const pr = s.progress;
    progressWrap.hidden = !pr;
    if (pr) {
      progressText.textContent = pr.opening ? 'Opening folder…' : `Reading photos… ${pr.done} of ${pr.total}`;
      progressFill.style.width = pr.opening ? '0%' : `${pr.total ? (pr.done / pr.total) * 100 : 0}%`;
    }
    // A different list (new folder / reopen) resets scroll and the fallback queue; the
    // re-sort at the end of a load and later mutations keep the scroll position.
    if (s.photos.length !== lastCount || s.loadId !== lastLoadId) {
      gen++;
      queue = [];
      pending.clear();
      grid.scrollToTop();
      lastCount = s.photos.length;
      lastLoadId = s.loadId;
    }
    grid.refresh();
    // A pin clicked on the map asks to bring its photo into view.
    if (s.reveal !== lastReveal) {
      lastReveal = s.reveal;
      const i = s.reveal ? s.photos.findIndex(p => p.path === s.reveal.path) : -1;
      if (i >= 0) grid.reveal(i);
    }
  });

  document.addEventListener('keydown', e => {
    // An open dialog (e.g. the overwrite popup) owns the keyboard: Esc cancels it only.
    if (isTextInput(document.activeElement) || document.querySelector('dialog[open]')) return;
    const s = state.get();
    if ((e.ctrlKey || e.metaKey) && !e.altKey && shortcutKey(e) === 'a') {
      e.preventDefault();
      state.set({ selected: selectAll(s.photos.map(p => p.path)) });
    } else if (e.key === 'Escape' && s.selected.size) {
      state.set({ selected: new Set(), anchor: null });
    } else if (!e.ctrlKey && !e.metaKey && !e.altKey && !document.activeElement?.closest?.('.leaflet-container')) {
      moveWithKeys(e, s);
    }
  });

  // ←/→/↑/↓ move the selection through the grid (Shift extends it); Enter opens the photo.
  // Not while the map has focus: its arrow keys pan the map.
  function moveWithKeys(e, s) {
    const paths = s.photos.map(p => p.path);
    const at = cursor && s.selected.has(cursor) ? cursor : s.selected.size ? (s.anchor ?? [...s.selected][0]) : null;
    if (e.key === 'Enter') {
      if (at && !s.photos[paths.indexOf(at)]?.loading) { e.preventDefault(); openPhotoViewer(state, at); }
      return;
    }
    const from = at ? paths.indexOf(at) : -1;
    const to = arrowStep(from, e.key, grid.metrics().columns, paths.length);
    if (to === null) return;
    e.preventDefault();
    const path = paths[to];
    const r = e.shiftKey && from >= 0
      ? applyClick(s.selected, paths, path, { shift: true }, s.anchor ?? paths[from])
      : { selected: new Set([path]), anchor: path };
    cursor = path;
    state.set({ selected: r.selected, anchor: r.anchor, reveal: { path } });
  }

  return grid;
}
