// A large view of one photo, opened by double-clicking it in the gallery. Shows the thumbnail at
// once and swaps in the full image when it has been read. ←/→ step through the folder; Esc, the
// close button or a click outside the photo closes it, leaving the last photo viewed selected.
import { loadFullImage } from '../platform/photos.js';

// Stroke icons (built with DOM, no markup strings): chevrons and a cross on a 24px grid.
const ICONS = { prev: ['M15 5l-7 7 7 7'], next: ['M9 5l7 7-7 7'], close: ['M6 6l12 12', 'M18 6L6 18'] };
function icon(name) {
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  for (const [k, v] of Object.entries({ viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': '2.2', 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' })) svg.setAttribute(k, v);
  for (const d of ICONS[name]) {
    const path = document.createElementNS(NS, 'path');
    path.setAttribute('d', d);
    svg.appendChild(path);
  }
  return svg;
}

export const stepIndex = (index, delta, count) => Math.max(0, Math.min(count - 1, index + delta));

export function openPhotoViewer(state, startPath) {
  const photos = state.get().photos;
  let index = photos.findIndex(p => p.path === startPath);
  if (index < 0) return;
  const previous = document.activeElement;

  const dlg = document.createElement('dialog');
  dlg.className = 'photo-viewer';
  const img = document.createElement('img');
  img.alt = '';
  img.draggable = false;
  const button = (name, title, onClick) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = `pv-btn pv-${name}`;
    b.title = title;
    b.setAttribute('aria-label', title);
    b.appendChild(icon(name));
    b.addEventListener('click', onClick);
    return b;
  };
  const prev = button('prev', 'Previous photo (←)', () => show(index - 1));
  const next = button('next', 'Next photo (→)', () => show(index + 1));
  const close = button('close', 'Close (Esc)', () => finish());
  const caption = document.createElement('div');
  caption.className = 'pv-caption';
  dlg.append(img, prev, next, close, caption);

  let fullUrl = null;
  let token = 0;
  async function show(i) {
    index = stepIndex(i, 0, photos.length);
    const photo = photos[index];
    const my = ++token;
    caption.textContent = `${photo.name}  ·  ${index + 1} of ${photos.length}`;
    prev.hidden = index === 0;
    next.hidden = index === photos.length - 1;
    img.classList.add('pv-loading');
    img.src = photo.thumbUrl || '';
    try {
      const url = await loadFullImage(photo.path);
      if (my !== token || done) { URL.revokeObjectURL(url); return; }
      if (fullUrl) URL.revokeObjectURL(fullUrl);
      fullUrl = url;
      img.src = url;
    } catch {
      // Keep the thumbnail; the photo may have been moved or be unreadable.
    } finally {
      if (my === token) img.classList.remove('pv-loading');
    }
  }

  let done = false;
  function finish() {
    if (done) return;
    done = true;
    dlg.close();
    dlg.remove();
    if (fullUrl) URL.revokeObjectURL(fullUrl);
    const path = photos[index].path;
    if (state.get().photos.some(p => p.path === path)) {
      state.set({ selected: new Set([path]), anchor: path, reveal: { path } });
    }
    previous?.focus?.();
  }

  dlg.addEventListener('cancel', e => { e.preventDefault(); finish(); });
  // A click on the dark area closes, including the empty bands of the image box around the
  // photo (object-fit: contain), which belong to the <img> element.
  dlg.addEventListener('click', e => {
    if (e.target === dlg || (e.target === img && !onPicture(e))) finish();
  });
  function onPicture(e) {
    const r = img.getBoundingClientRect();
    if (!img.naturalWidth) return true;
    const scale = Math.min(r.width / img.naturalWidth, r.height / img.naturalHeight);
    const w = img.naturalWidth * scale;
    const h = img.naturalHeight * scale;
    const x = e.clientX - r.left - (r.width - w) / 2;
    const y = e.clientY - r.top - (r.height - h) / 2;
    return x >= 0 && y >= 0 && x <= w && y <= h;
  }
  dlg.addEventListener('keydown', e => {
    if (e.key === 'ArrowLeft') { e.preventDefault(); show(index - 1); }
    else if (e.key === 'ArrowRight') { e.preventDefault(); show(index + 1); }
  });
  document.body.appendChild(dlg);
  dlg.showModal();
  close.focus();
  show(index);
}
