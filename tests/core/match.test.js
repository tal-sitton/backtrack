import { test, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { parseTimeline } from '../../src/core/timeline.js';
import { matchLocation, containingVisit } from '../../src/core/match.js';

const fixture = JSON.parse(readFileSync(new URL('../fixtures/synthetic-export.json', import.meta.url), 'utf8'));
const idx = parseTimeline(fixture);
const at = iso => matchLocation(idx, Date.parse(iso));

test('inside a visit', () => {
  expect(at('2024-05-01T09:30:00Z')).toEqual({ lat: 38.6916, lon: -9.216, how: 'visit' });
});
test('visit start boundary is inclusive', () => {
  expect(at('2024-05-02T13:00:00Z').how).toBe('visit');
});
test('interpolates between close points', () => {
  const m = at('2024-05-01T10:15:00Z');
  expect(m.how).toBe('interpolated');
  expect(m.lat).toBeCloseTo(38.6975, 6);
  expect(m.lon).toBeCloseTo(-9.19, 6);
});
test('nearest point when interpolation is not possible', () => {
  expect(at('2024-05-01T10:50:00Z')).toEqual({ lat: 38.71, lon: -9.14, how: 'nearest' });
});
test('null when too far from any data', () => {
  expect(at('2024-05-01T11:30:00Z')).toBeNull();
  expect(matchLocation({ visits: [], points: [] }, 0)).toBeNull();
  expect(matchLocation(idx, Date.parse('2024-05-01T10:50:00Z'), { interpolateMs: 15 * 60e3, nearestMs: 10 * 60e3 })).toBeNull();
});

const H = h => Date.UTC(2024, 5, 1, h, 0, 0);
const M = (h, m) => Date.UTC(2024, 5, 1, h, m, 0);
const v = (startMs, endMs, lat) => ({ startMs, endMs, lat, lon: 0, offsetMin: 0 });

test('nested visits: shortest containing visit wins', () => {
  const index = { visits: [v(H(10), H(14), 1), v(H(11), M(11, 30), 2)], points: [] };
  expect(matchLocation(index, M(11, 15))).toEqual({ lat: 2, lon: 0, how: 'visit' });
  expect(matchLocation(index, H(12))).toEqual({ lat: 1, lon: 0, how: 'visit' });
});
test('long earlier visit is not shadowed by a later short non-containing visit', () => {
  const index = { visits: [v(H(10), H(14), 1), v(H(11), M(11, 10), 2)], points: [] };
  expect(matchLocation(index, H(12))).toEqual({ lat: 1, lon: 0, how: 'visit' });
  expect(containingVisit(index, H(12)).lat).toBe(1);
});
test('containingVisit returns null outside every visit', () => {
  const index = { visits: [v(H(10), H(14), 1), v(H(11), M(11, 10), 2)], points: [] };
  expect(containingVisit(index, H(9))).toBeNull();
  expect(containingVisit(index, H(15))).toBeNull();
  expect(containingVisit({ visits: [], points: [] }, 0)).toBeNull();
});
