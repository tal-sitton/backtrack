import { describe, it, expect } from 'vitest';
import { pinsToShow, pinSetKey, canDragPin } from '../../src/ui/pins.js';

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

describe('pinSetKey', () => {
  it('is independent of order and ignores coordinates', () => {
    expect(pinSetKey([C, A])).toBe(pinSetKey([A, C]));
    expect(pinSetKey([A])).not.toBe(pinSetKey([A, C]));
    expect(pinSetKey([{ ...A, gps: { lat: 9, lon: 9 } }])).toBe(pinSetKey([A]));
  });
});

describe('canDragPin', () => {
  const ok = { selected: new Set(['a']), busy: false, tagging: false };
  it('allows exactly one selected located photo while idle', () => {
    expect(canDragPin([A, B], ok)).toBe(true);
  });
  it('refuses with no/many selected, no gps, busy or tagging', () => {
    expect(canDragPin([A, C], { ...ok, selected: new Set() })).toBe(false);
    expect(canDragPin([A, C], { ...ok, selected: new Set(['a', 'c']) })).toBe(false);
    expect(canDragPin([A, B], { ...ok, selected: new Set(['b']) })).toBe(false);
    expect(canDragPin([A], { ...ok, busy: true })).toBe(false);
    expect(canDragPin([A], { ...ok, tagging: true })).toBe(false);
  });
});
