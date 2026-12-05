import { describe, it, expect } from 'vitest';
import { visibleRange, revealScrollTop } from '../../src/ui/virtual-grid.js';

describe('visibleRange', () => {
  it('covers viewport plus overscan from the top', () => {
    expect(visibleRange({ scrollTop: 0, viewportHeight: 400, rowHeight: 200, columns: 4, count: 100, overscanRows: 1 })).toEqual({ start: 0, end: 12 });
  });
  it('clamps end to count when scrolled', () => {
    expect(visibleRange({ scrollTop: 1000, viewportHeight: 400, rowHeight: 200, columns: 4, count: 30, overscanRows: 1 })).toEqual({ start: 16, end: 30 });
  });
  it('is empty for no items', () => {
    expect(visibleRange({ scrollTop: 0, viewportHeight: 400, rowHeight: 200, columns: 4, count: 0, overscanRows: 1 })).toEqual({ start: 0, end: 0 });
  });
});

describe('revealScrollTop', () => {
  const base = { columns: 4, rowHeight: 200, viewportHeight: 500 };
  it('keeps the scroll when the row is fully visible', () => {
    expect(revealScrollTop({ ...base, index: 5, scrollTop: 100 })).toBe(100);
  });
  it('centres a row below the viewport', () => {
    // index 40 → row 10 → top 2000; centred: 2000 - (500 - 200) / 2 = 1850
    expect(revealScrollTop({ ...base, index: 40, scrollTop: 0 })).toBe(1850);
  });
  it('centres a row above the viewport, never below 0', () => {
    expect(revealScrollTop({ ...base, index: 0, scrollTop: 900 })).toBe(0);
    expect(revealScrollTop({ ...base, index: 12, scrollTop: 2000 })).toBe(450);
  });
  it('centres a row that is only partly visible', () => {
    // row 2 spans 400..600, viewport 0..500
    expect(revealScrollTop({ ...base, index: 8, scrollTop: 0 })).toBe(250);
  });
});
