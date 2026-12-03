import { describe, it, expect } from 'vitest';
import { visibleRange } from '../../src/ui/virtual-grid.js';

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
