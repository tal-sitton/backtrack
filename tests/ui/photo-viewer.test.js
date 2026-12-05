import { describe, it, expect } from 'vitest';
import { stepIndex } from '../../src/ui/photo-viewer.js';

describe('stepIndex', () => {
  it('moves to the next and previous photo', () => {
    expect(stepIndex(3, 1, 10)).toBe(4);
    expect(stepIndex(3, -1, 10)).toBe(2);
  });
  it('stops at the first and last photo', () => {
    expect(stepIndex(0, -1, 10)).toBe(0);
    expect(stepIndex(9, 1, 10)).toBe(9);
  });
});
