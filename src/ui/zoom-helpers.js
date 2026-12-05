// Pure helpers for pinch / ctrl+wheel zoom (gallery thumbnail size and map zoom).

export const MIN_THUMB = 80;
export const MAX_THUMB = 320;
export const DEFAULT_THUMB = 160; // cell width; the cell height keeps the original 160x150 aspect

const WHEEL_LINE_PX = 16;
const THUMB_PER_WHEEL_PX = 0.01; // exp rate: deltaY 100 changes the size by a factor of e
const MAP_ZOOM_PER_WHEEL_PX = 0.02; // deltaY 50 = one zoom level

export function clampThumb(size) {
  if (typeof size !== 'number' || !Number.isFinite(size)) return DEFAULT_THUMB;
  return Math.round(Math.min(MAX_THUMB, Math.max(MIN_THUMB, size)));
}

// Touchpad pinch-out arrives as ctrl+wheel with negative deltaY: bigger thumbnails.
export function thumbFromWheel(size, deltaY, deltaMode = 0) {
  const px = deltaMode === 1 ? deltaY * WHEEL_LINE_PX : deltaY;
  return clampThumb(size * Math.exp(-px * THUMB_PER_WHEEL_PX));
}

export function thumbFromPinch(startSize, ratio) {
  if (!(ratio > 0) || !Number.isFinite(ratio)) return clampThumb(startSize);
  return clampThumb(startSize * ratio);
}

export const cellHeightFor = width => Math.round((width * 150) / 160);

// The item under a viewport-relative point, plus its row's offset from the viewport top.
export function anchorFromPoint({ x, y, scrollTop, cellWidth, cellHeight, columns, count }) {
  if (count <= 0) return null;
  const row = Math.max(0, Math.floor((scrollTop + y) / cellHeight));
  const col = Math.min(columns - 1, Math.max(0, Math.floor(x / cellWidth)));
  return { index: Math.min(count - 1, row * columns + col), offset: row * cellHeight - scrollTop };
}

// scrollTop that puts the anchor item's row at the same offset from the viewport top.
export function anchorScrollTop({ index, offset, columns, cellHeight }) {
  return Math.max(0, Math.floor(index / columns) * cellHeight - offset);
}

export function mapZoomFromWheel(zoom, deltaY, deltaMode = 0) {
  const px = deltaMode === 1 ? deltaY * WHEEL_LINE_PX : deltaY;
  return zoom - px * MAP_ZOOM_PER_WHEEL_PX;
}

export const PINCH_IDLE_MS = 200;

// Whole zoom level to settle on when a ctrl+wheel gesture goes idle.
export function snapZoomTarget(zoom, minZoom = 0, maxZoom = Infinity) {
  return Math.min(maxZoom, Math.max(minZoom, Math.round(zoom)));
}
