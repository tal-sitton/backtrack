import { test, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { parseTimeline } from '../../src/core/timeline.js';
import { parseExifDateTime, parseOffset, zonedWallToUtc, offsetAt, resolveLocalWall, photoUtcMs, DEFAULT_CORRECTION } from '../../src/core/time.js';

const fixture = JSON.parse(readFileSync(new URL('../fixtures/synthetic-export.json', import.meta.url), 'utf8'));
const U = (...a) => Date.UTC(...a);
const idx = parseTimeline(fixture);
const local = DEFAULT_CORRECTION;
const israel = { zone: { mode: 'fixed', tz: 'Asia/Jerusalem' }, driftMin: 0 };

test('parseExifDateTime', () => {
  expect(parseExifDateTime('2024:05:01 11:15:00')).toBe(U(2024, 4, 1, 11, 15));
  expect(parseExifDateTime('0000:00:00 00:00:00')).toBeNull();
  expect(parseExifDateTime('garbage')).toBeNull();
  expect(parseExifDateTime(undefined)).toBeNull();
});
test('parseOffset', () => {
  expect(parseOffset('-05:30')).toBe(-330);
  expect(parseOffset('+02:00')).toBe(120);
  expect(parseOffset('x')).toBeNull();
  expect(parseOffset(undefined)).toBeNull();
});
test('zonedWallToUtc', () => {
  expect(zonedWallToUtc(U(2024, 6, 1, 12), 'Asia/Jerusalem')).toBe(U(2024, 6, 1, 9));
  expect(zonedWallToUtc(U(2024, 0, 15, 12), 'Asia/Jerusalem')).toBe(U(2024, 0, 15, 10));
  expect(zonedWallToUtc(U(2024, 0, 15, 12), 'UTC-05:00')).toBe(U(2024, 0, 15, 17));
  expect(zonedWallToUtc(U(2024, 0, 15, 12), 'UTC+02:00')).toBe(U(2024, 0, 15, 10));
});
test('offsetAt: containing visit, else nearest point, empty -> null', () => {
  expect(offsetAt(idx, Date.parse('2024-05-01T09:30:00Z'))).toBe(60);
  expect(offsetAt(idx, Date.parse('2024-05-02T12:00:00Z'))).toBe(120);
  expect(offsetAt({ visits: [], points: [] }, 0)).toBeNull();
});

test('local mode, Lisbon day', () => expect(photoUtcMs({ wallMs: U(2024, 4, 1, 11, 15), offsetMin: null }, local, idx)).toBe(U(2024, 4, 1, 10, 15)));
test('local mode, Madrid day', () => expect(photoUtcMs({ wallMs: U(2024, 4, 2, 15, 30), offsetMin: null }, local, idx)).toBe(U(2024, 4, 2, 13, 30)));
test('OffsetTimeOriginal wins over fixed zone', () => expect(photoUtcMs({ wallMs: U(2024, 4, 1, 11, 15), offsetMin: 60 }, israel, idx)).toBe(U(2024, 4, 1, 10, 15)));
test('fixed zone: camera on Israel time', () => expect(photoUtcMs({ wallMs: U(2024, 4, 1, 13, 15), offsetMin: null }, israel, idx)).toBe(U(2024, 4, 1, 10, 15)));
test('drift', () => expect(photoUtcMs({ wallMs: U(2024, 4, 1, 10, 55), offsetMin: null }, { zone: { mode: 'local' }, driftMin: 20 }, idx)).toBe(U(2024, 4, 1, 10, 15)));
test('no capture time', () => expect(photoUtcMs({ wallMs: null, offsetMin: null }, local, idx)).toBeNull());
test('empty index in local mode', () => expect(photoUtcMs({ wallMs: U(2024, 4, 1), offsetMin: null }, local, { visits: [], points: [] })).toBeNull());

const pts = (...a) => ({ visits: [], points: a.map(([iso, offsetMin]) => ({ t: Date.parse(iso), lat: 0, lon: 0, offsetMin })) });
test('DST spring-forward', () => {
  const i = pts(['2024-03-30T12:00:00Z', 60], ['2024-03-31T12:00:00Z', 120]);
  expect(resolveLocalWall(U(2024, 2, 31, 14), i)).toBe(U(2024, 2, 31, 12));
  expect(resolveLocalWall(U(2024, 2, 30, 13), i)).toBe(U(2024, 2, 30, 12));
});
test('DST repeated hour picks the instant with data', () => {
  const i = pts(['2024-10-27T00:10:00Z', 120], ['2024-10-27T01:30:00Z', 60]);
  expect(resolveLocalWall(U(2024, 9, 27, 2, 30), i)).toBe(Date.parse('2024-10-27T01:30:00Z'));
});
