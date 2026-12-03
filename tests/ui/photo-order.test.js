import { describe, it, expect } from 'vitest';
import { comparePhotos } from '../../src/platform/photo-order.js';

describe('comparePhotos', () => {
  it('sorts by wallMs, nulls last, then name', () => {
    const p = [
      { name: 'z', wallMs: null }, { name: 'b', wallMs: 5 },
      { name: 'a', wallMs: null }, { name: 'c', wallMs: 5 }, { name: 'd', wallMs: 1 },
    ];
    expect(p.sort(comparePhotos).map(x => x.name)).toEqual(['d', 'b', 'c', 'a', 'z']);
  });
});
