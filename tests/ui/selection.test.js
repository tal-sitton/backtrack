import { describe, it, expect } from 'vitest';
import { applyClick, selectAll, arrowStep } from '../../src/ui/selection.js';

const P = ['a', 'b', 'c', 'd', 'e'];

describe('applyClick', () => {
  it('plain click selects only that item', () => {
    expect([...applyClick(new Set(['a']), P, 'c', {}, 'a').selected]).toEqual(['c']);
  });
  it('ctrl adds', () => {
    expect([...applyClick(new Set(['a']), P, 'c', { ctrl: true }, 'a').selected].sort()).toEqual(['a', 'c']);
  });
  it('ctrl toggles off', () => {
    expect([...applyClick(new Set(['a', 'c']), P, 'c', { ctrl: true }, 'a').selected]).toEqual(['a']);
  });
  it('shift selects a range from the anchor and keeps the anchor', () => {
    const r = applyClick(new Set(['b']), P, 'd', { shift: true }, 'b');
    expect([...r.selected]).toEqual(['b', 'c', 'd']);
    expect(r.anchor).toBe('b');
  });
  it('shift without an anchor starts at the clicked item', () => {
    const r = applyClick(new Set(), P, 'd', { shift: true }, null);
    expect(r.anchor).toBe('d');
    expect([...r.selected]).toEqual(['d']);
  });
});

describe('selectAll', () => {
  it('selects every path', () => {
    expect([...selectAll(P)]).toEqual(P);
  });
});

describe('arrowStep', () => {
  // 10 photos in rows of 4: 0-3, 4-7, 8-9
  it('moves one photo left and right, across rows', () => {
    expect(arrowStep(5, 'ArrowRight', 4, 10)).toBe(6);
    expect(arrowStep(4, 'ArrowLeft', 4, 10)).toBe(3);
  });
  it('moves one row up and down', () => {
    expect(arrowStep(5, 'ArrowUp', 4, 10)).toBe(1);
    expect(arrowStep(5, 'ArrowDown', 4, 10)).toBe(9);
  });
  it('stays inside the list', () => {
    expect(arrowStep(0, 'ArrowLeft', 4, 10)).toBe(0);
    expect(arrowStep(9, 'ArrowRight', 4, 10)).toBe(9);
    expect(arrowStep(2, 'ArrowUp', 4, 10)).toBe(2);
    expect(arrowStep(7, 'ArrowDown', 4, 10)).toBe(9); // no photo below: the last one
  });
  it('starts at the first photo when nothing is selected', () => {
    expect(arrowStep(-1, 'ArrowDown', 4, 10)).toBe(0);
    expect(arrowStep(-1, 'ArrowLeft', 4, 10)).toBe(0);
  });
  it('returns null for other keys or an empty list', () => {
    expect(arrowStep(1, 'Enter', 4, 10)).toBe(null);
    expect(arrowStep(-1, 'ArrowDown', 4, 0)).toBe(null);
  });
});
