import { test, expect } from 'vitest';
import { parseLatLng, parseIsoOffsetMin } from '../../src/core/coords.js';

test('parses degree-formatted pairs', () => {
  expect(parseLatLng('48.1374°, 11.5755°')).toEqual({ lat: 48.1374, lon: 11.5755 });
  expect(parseLatLng('-33.9°, -70.6°')).toEqual({ lat: -33.9, lon: -70.6 });
});
test('rejects garbage and out-of-range', () => {
  expect(parseLatLng('garbage')).toBeNull();
  expect(parseLatLng('95°, 10°')).toBeNull();
  expect(parseLatLng('10°, 181°')).toBeNull();
  expect(parseLatLng(undefined)).toBeNull();
});
test('parseIsoOffsetMin', () => {
  expect(parseIsoOffsetMin('2024-05-01T10:00:00.000+01:00')).toBe(60);
  expect(parseIsoOffsetMin('2024-05-01T10:00:00.000-03:30')).toBe(-210);
  expect(parseIsoOffsetMin('2024-05-01T10:00:00Z')).toBe(0);
});
