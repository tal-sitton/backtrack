import { test, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { parseTimeline, timelineRange, timelineRangeOf } from '../../src/core/timeline.js';

const fixture = JSON.parse(readFileSync(new URL('../fixtures/synthetic-export.json', import.meta.url), 'utf8'));
const idx = parseTimeline(fixture);

test('visits', () => {
  expect(idx.visits).toHaveLength(2);
  expect(idx.visits[0]).toEqual({ startMs: Date.parse('2024-05-01T09:00:00Z'),
    endMs: Date.parse('2024-05-01T10:00:00Z'), lat: 38.6916, lon: -9.216, offsetMin: 60 });
  expect(idx.visits[1].offsetMin).toBe(120);
});
test('path, activity, raw and visit endpoints become points', () => {
  const at = iso => idx.points.find(p => p.t === Date.parse(iso));
  expect(at('2024-05-01T10:10:00Z')).toMatchObject({ lat: 38.695, lon: -9.2, offsetMin: 60 });
  expect(at('2024-05-01T10:30:00Z')).toMatchObject({ lat: 38.71, lon: -9.14 });
  expect(at('2024-05-01T10:25:00Z')).toMatchObject({ lat: 38.705, lon: -9.16 });
  expect(at('2024-05-01T09:00:00Z')).toMatchObject({ lat: 38.6916 });
});
test('points sorted and unique by t', () => {
  for (let i = 1; i < idx.points.length; i++) expect(idx.points[i].t).toBeGreaterThan(idx.points[i - 1].t);
  expect(idx.visits[0].startMs).toBeLessThan(idx.visits[1].startMs);
});
test('rejects unknown format', () => {
  expect(() => parseTimeline({})).toThrow('Unrecognized Timeline format');
});
test('skips segments with unparseable coords instead of throwing', () => {
  const bad = { semanticSegments: [
    { startTime: '2024-05-01T10:00:00.000+01:00', endTime: '2024-05-01T11:00:00.000+01:00',
      visit: { topCandidate: { placeLocation: { latLng: 'nope' } } } },
    { startTime: '2024-05-01T10:00:00.000+01:00', endTime: '2024-05-01T11:00:00.000+01:00',
      timelinePath: [{ point: 'x', time: '2024-05-01T10:10:00.000+01:00' }] },
    { startTime: '2024-05-01T10:00:00.000+01:00', endTime: '2024-05-01T11:00:00.000+01:00',
      activity: { start: { latLng: 'bad' } } },
    { startTime: '2024-05-01T10:00:00.000+01:00', timelineMemory: {} },
  ], rawSignals: [{ wifiScan: {} }, { position: { LatLng: 'zz', timestamp: 'q' } }] };
  const r = parseTimeline(bad);
  expect(r.visits).toEqual([]);
  expect(r.points).toEqual([]);
});

test('timelineRange spans earliest to latest visit/point', () => {
  const r = timelineRange(idx);
  const times = [...idx.points.map(p => p.t), ...idx.visits.flatMap(v => [v.startMs, v.endMs])];
  expect(r).toEqual({ fromMs: Math.min(...times), toMs: Math.max(...times) });
});
test('timelineRange covers visits outside the point span', () => {
  expect(timelineRange({ visits: [{ startMs: 5, endMs: 50 }], points: [{ t: 10 }, { t: 20 }] }))
    .toEqual({ fromMs: 5, toMs: 50 });
});
test('timelineRange of an empty index is null', () => {
  expect(timelineRange({ visits: [], points: [] })).toBeNull();
});
test('timelineRange handles a very large index (no argument spreading)', () => {
  const visits = Array.from({ length: 500_000 }, (_, i) => ({ startMs: i, endMs: i + (i === 1234 ? 10_000_000 : 1) }));
  expect(timelineRange({ visits, points: [] })).toEqual({ fromMs: 0, toMs: 1234 + 10_000_000 });
});
test('timelineRangeOf memoizes per index object', () => {
  const index = { visits: [{ startMs: 5, endMs: 50 }], points: [] };
  const first = timelineRangeOf(index);
  expect(first).toEqual({ fromMs: 5, toMs: 50 });
  index.visits[0].endMs = 99; // not recomputed for the same object
  expect(timelineRangeOf(index)).toBe(first);
  expect(timelineRangeOf({ visits: [], points: [] })).toBeNull();
});
