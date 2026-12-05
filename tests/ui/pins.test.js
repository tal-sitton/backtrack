import { describe, it, expect } from 'vitest';
import { pinsToShow, canDragPin, shiftPositions } from '../../src/ui/pins.js';

const A = { path: 'a', gps: { lat: 1, lon: 2 } };
const B = { path: 'b', gps: null };
const C = { path: 'c', gps: { lat: 3, lon: 4 } };

describe('pinsToShow', () => {
  it('shows all located photos when nothing is selected', () => {
    expect(pinsToShow([A, B, C], new Set())).toEqual([A, C]);
  });
  it('shows only located photos among the selected', () => {
    expect(pinsToShow([A, B, C], new Set([B.path, C.path]))).toEqual([C]);
  });
  it('shows nothing when the selection has no location', () => {
    expect(pinsToShow([A], new Set([B.path]))).toEqual([]);
  });
});

describe('canDragPin', () => {
  const ok = { selected: new Set(['a']), busy: false, tagging: false };
  it('allows one or more selected photos while idle when at least one is located', () => {
    expect(canDragPin([A, B], ok)).toBe(true);
    expect(canDragPin([A, C], { ...ok, selected: new Set(['a', 'c']) })).toBe(true);
    expect(canDragPin([A, B], { ...ok, selected: new Set(['a', 'b']) })).toBe(true);
  });
  it('refuses with nothing selected, no located photo, busy or tagging', () => {
    expect(canDragPin([A, C], { ...ok, selected: new Set() })).toBe(false);
    expect(canDragPin([A, B], { ...ok, selected: new Set(['b']) })).toBe(false);
    expect(canDragPin([A], { ...ok, busy: true })).toBe(false);
    expect(canDragPin([A], { ...ok, tagging: true })).toBe(false);
  });
  it('refuses while a selected photo is still loading', () => {
    expect(canDragPin([A, { ...C, loading: true }], { ...ok, selected: new Set(['a', 'c']) })).toBe(false);
  });
});

describe('shiftPositions', () => {
  it('moves every photo by the same offset', () => {
    expect(shiftPositions([A, C], 1, -2)).toEqual([
      { path: 'a', lat: 2, lon: 0 },
      { path: 'c', lat: 4, lon: 2 },
    ]);
  });
  it('skips photos without a location', () => {
    expect(shiftPositions([A, B], 0, 0)).toEqual([{ path: 'a', lat: 1, lon: 2 }]);
  });
  it('clamps latitude and wraps longitude', () => {
    const P = { path: 'p', gps: { lat: 89, lon: 179 } };
    expect(shiftPositions([P], 5, 3)).toEqual([{ path: 'p', lat: 90, lon: -178 }]);
    const Q = { path: 'q', gps: { lat: -89, lon: -179 } };
    expect(shiftPositions([Q], -5, -3)).toEqual([{ path: 'q', lat: -90, lon: 178 }]);
  });
});
