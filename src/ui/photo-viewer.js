// A large view of one photo, opened by double-clicking it in the gallery. Shows the thumbnail at
// once and swaps in the full image when it has been read. ←/→ step through the folder; Esc, the
// close button or a click outside the photo closes it, leaving the last photo viewed selected.
import { loadFullImage } from '../platform/photos.js';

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
  const bar = document.createElement('div');
  bar.className = 'pv-bar';
  const button = (label, title, onClick) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = label;
    b.title = title;
    b.setAttribute('aria-label', title);
    b.addEventListener('click', onClick);
    return b;
  };
  const prev = button('‹', 'Previous photo (←)', () => show(index - 1));
  const next = button('›', 'Next photo (→)', () => show(index + 1));
  const caption = document.createElement('span');
  caption.className = 'pv-caption';
  const close = button('✕', 'Close (Esc)', () => finish());
  bar.append(prev, caption, next, close);
  dlg.append(img, bar);

  let fullUrl = null;
  let token = 0;
  async function show(i) {
    index = stepIndex(i, 0, photos.length);
    const photo = photos[index];
    const my = ++token;
    caption.textContent = `${photo.name}  ·  ${index + 1} of ${photos.length}`;
    prev.disabled = index === 0;
    next.disabled = index === photos.length - 1;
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
  dlg.addEventListener('click', e => { if (e.target === dlg) finish(); }); // the backdrop
  dlg.addEventListener('keydown', e => {
    if (e.key === 'ArrowLeft') { e.preventDefault(); show(index - 1); }
    else if (e.key === 'ArrowRight') { e.preventDefault(); show(index + 1); }
  });
  document.body.appendChild(dlg);
  dlg.showModal();
  close.focus();
  show(index);
}
