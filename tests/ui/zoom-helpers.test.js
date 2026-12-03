import { describe, it, expect } from 'vitest';
import {
  MIN_THUMB, MAX_THUMB, DEFAULT_THUMB, clampThumb, thumbFromWheel, thumbFromPinch,
  cellHeightFor, anchorFromPoint, anchorScrollTop, mapZoomFromWheel, snapZoomTarget,
} from '../../src/ui/zoom-helpers.js';

describe('clampThumb', () => {
  it('clamps to 80..320 and rounds', () => {
    expect(clampThumb(10)).toBe(MIN_THUMB);
    expect(clampThumb(9999)).toBe(MAX_THUMB);
    expect(clampThumb(150.6)).toBe(151);
  });
  it('falls back to the default for junk', () => {
    expect(clampThumb(NaN)).toBe(DEFAULT_THUMB);
    expect(clampThumb('x')).toBe(DEFAULT_THUMB);
    expect(clampThumb(undefined)).toBe(DEFAULT_THUMB);
  });
});

describe('thumbFromWheel', () => {
  it('pinching out (negative deltaY) grows, in (positive) shrinks', () => {
    expect(thumbFromWheel(160, -20)).toBeGreaterThan(160);
    expect(thumbFromWheel(160, 20)).toBeLessThan(160);
  });
  it('is clamped', () => {
    expect(thumbFromWheel(300, -5000)).toBe(MAX_THUMB);
    expect(thumbFromWheel(100, 5000)).toBe(MIN_THUMB);
  });
  it('treats line-mode deltas as larger', () => {
    expect(thumbFromWheel(160, -3, 1)).toBeGreaterThan(thumbFromWheel(160, -3, 0));
  });
});

describe('thumbFromPinch', () => {
  it('scales by the ratio and clamps', () => {
    expect(thumbFromPinch(160, 1.5)).toBe(240);
    expect(thumbFromPinch(160, 10)).toBe(MAX_THUMB);
    expect(thumbFromPinch(160, 0.1)).toBe(MIN_THUMB);
  });
  it('ignores a bad ratio', () => {
    expect(thumbFromPinch(160, 0)).toBe(160);
  });
});

describe('cellHeightFor', () => {
  it('keeps the 160x150 aspect', () => {
    expect(cellHeightFor(160)).toBe(150);
    expect(cellHeightFor(320)).toBe(300);
  });
});

describe('scroll anchoring', () => {
  it('finds the item under a point and its row offset from the viewport top', () => {
    // 4 columns of 100x100, scrolled 250; point (150, 30) -> content y 280 -> row 2, col 1 -> index 9
    const a = anchorFromPoint({ x: 150, y: 30, scrollTop: 250, cellWidth: 100, cellHeight: 100, columns: 4, count: 50 });
    expect(a).toEqual({ index: 9, offset: -50 }); // row top 200 - scrollTop 250
  });
  it('clamps the anchor to the last item', () => {
    const a = anchorFromPoint({ x: 350, y: 5000, scrollTop: 0, cellWidth: 100, cellHeight: 100, columns: 4, count: 10 });
    expect(a.index).toBe(9);
  });
  it('has no anchor for an empty grid', () => {
    expect(anchorFromPoint({ x: 0, y: 0, scrollTop: 0, cellWidth: 100, cellHeight: 100, columns: 4, count: 0 })).toBe(null);
  });
  it('keeps the anchored row at the same offset after resizing', () => {
    // index 9 now in 2 columns of 200 high: row 4 -> top 800; keep offset -50 -> scrollTop 850
    expect(anchorScrollTop({ index: 9, offset: -50, columns: 2, cellHeight: 200 })).toBe(850);
  });
  it('never goes negative', () => {
    expect(anchorScrollTop({ index: 0, offset: 40, columns: 3, cellHeight: 100 })).toBe(0);
  });
});

describe('mapZoomFromWheel', () => {
  it('moves the zoom proportionally to the delta, opposite in sign', () => {
    expect(mapZoomFromWheel(10, -50)).toBeCloseTo(11);
    expect(mapZoomFromWheel(10, 50)).toBeCloseTo(9);
    expect(mapZoomFromWheel(10, -3)).toBeGreaterThan(10);
  });
});

describe('snapZoomTarget', () => {
  it('rounds to the nearest whole level', () => {
    expect(snapZoomTarget(10.4)).toBe(10);
    expect(snapZoomTarget(10.6)).toBe(11);
  });
  it('stays within the map limits', () => {
    expect(snapZoomTarget(19.4, 0, 19)).toBe(19);
    expect(snapZoomTarget(0.2, 1, 19)).toBe(1);
  });
});
