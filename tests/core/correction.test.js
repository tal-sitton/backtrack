import { test, expect } from 'vitest';
import { parseDrift, formatDrift, effectiveCorrection } from '../../src/core/correction.js';

test('parseDrift', () => {
  expect(parseDrift('+20 min')).toBe(20);
  expect(parseDrift('\u22122 h')).toBe(-120);
  expect(parseDrift('-2h')).toBe(-120);
  expect(parseDrift('15')).toBe(15);
  expect(parseDrift('abc')).toBeNull();
  expect(parseDrift('')).toBeNull();
});
test('formatDrift', () => {
  expect(formatDrift(20)).toBe('+20 min');
  expect(formatDrift(-120)).toBe('\u22122 h');
  expect(formatDrift(0)).toBe('+0 min');
  expect(formatDrift(-90)).toBe('\u221290 min');
});
test('effectiveCorrection', () => {
  const C1 = { zone: { mode: 'local' }, driftMin: 5 }, C2 = { zone: { mode: 'local' }, driftMin: 0 };
  expect(effectiveCorrection({ correction: C1 }, C2)).toBe(C1);
  expect(effectiveCorrection(undefined, C2)).toBe(C2);
  expect(effectiveCorrection({ source: 'x' }, C2)).toBe(C2);
});
