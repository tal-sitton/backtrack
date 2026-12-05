// EXIF Orientation (1-8) -> how to draw an unrotated w x h image so it looks upright.
// Returns the output size and a canvas transform [a, b, c, d, e, f] (setTransform order),
// or null when the image is already upright (1, missing or unknown).
export function orientTransform(orientation, w, h) {
  switch (orientation) {
    case 2: return { width: w, height: h, matrix: [-1, 0, 0, 1, w, 0] };   // mirror
    case 3: return { width: w, height: h, matrix: [-1, 0, 0, -1, w, h] };  // 180°
    case 4: return { width: w, height: h, matrix: [1, 0, 0, -1, 0, h] };   // flip
    case 5: return { width: h, height: w, matrix: [0, 1, 1, 0, 0, 0] };    // transpose
    case 6: return { width: h, height: w, matrix: [0, 1, -1, 0, h, 0] };   // 90° clockwise
    case 7: return { width: h, height: w, matrix: [0, -1, -1, 0, h, w] };  // transverse
    case 8: return { width: h, height: w, matrix: [0, -1, 1, 0, 0, w] };   // 90° counter-clockwise
    default: return null;
  }
}
