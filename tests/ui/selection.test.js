import { describe, it, expect } from 'vitest';
import { applyClick, selectAll } from '../../src/ui/selection.js';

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
