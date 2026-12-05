import { describe, it, expect } from 'vitest';
import { orientTransform } from '../../src/core/orientation.js';

// Where the source point (x, y) lands under the transform.
const apply = ([a, b, c, d, e, f], x, y) => [a * x + c * y + e, b * x + d * y + f];

describe('orientTransform', () => {
  it('is null for upright, missing or unknown orientations', () => {
    for (const o of [1, undefined, null, 0, 9, '6']) expect(orientTransform(o, 160, 120)).toBeNull();
  });
  it('6 (camera turned clockwise) rotates 90° clockwise into a portrait box', () => {
    const t = orientTransform(6, 160, 120);
    expect([t.width, t.height]).toEqual([120, 160]);
    expect(apply(t.matrix, 0, 0)).toEqual([120, 0]);     // top-left -> top-right
    expect(apply(t.matrix, 160, 120)).toEqual([0, 160]); // bottom-right -> bottom-left
  });
  it('8 rotates 90° counter-clockwise into a portrait box', () => {
    const t = orientTransform(8, 160, 120);
    expect([t.width, t.height]).toEqual([120, 160]);
    expect(apply(t.matrix, 0, 0)).toEqual([0, 160]);     // top-left -> bottom-left
    expect(apply(t.matrix, 160, 0)).toEqual([0, 0]);     // top-right -> top-left
  });
  it('3 turns the image upside down in the same box', () => {
    const t = orientTransform(3, 160, 120);
    expect([t.width, t.height]).toEqual([160, 120]);
    expect(apply(t.matrix, 0, 0)).toEqual([160, 120]);
  });
  it('keeps every corner inside the output box for all 8 orientations', () => {
    for (let o = 2; o <= 8; o++) {
      const t = orientTransform(o, 160, 120);
      for (const [x, y] of [[0, 0], [160, 0], [0, 120], [160, 120]]) {
        const [X, Y] = apply(t.matrix, x, y);
        expect(X).toBeGreaterThanOrEqual(0); expect(X).toBeLessThanOrEqual(t.width);
        expect(Y).toBeGreaterThanOrEqual(0); expect(Y).toBeLessThanOrEqual(t.height);
      }
    }
  });
});
