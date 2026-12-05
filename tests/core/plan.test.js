import { describe, test, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { parseTimeline } from '../../src/core/timeline.js';
import { Provenance } from '../../src/core/provenance.js';
import { DEFAULT_CORRECTION } from '../../src/core/correction.js';
import { makeLocator, needsTagConfirmation, needsSetConfirmation, planTag, planBulkSet } from '../../src/core/plan.js';

const mk = (name, extra = {}) => ({ path: `/p/${name}.jpg`, name, size: 1, mtimeMs: 1, wallMs: 1, offsetMin: null, gps: null, thumbUrl: '', ...extra });
const gps = { lat: 9, lon: 9 };
const A = mk('A');
const B = mk('B', { gps });
const C = mk('C', { gps });
const D = mk('D', { gps });
const E = mk('E', { wallMs: null });
const F = mk('F', { gps });
const prov = new Provenance();
prov.set(C, { source: 'timeline' });
prov.set(D, { source: 'timeline' });
prov.set(F, { source: 'manual' });
const locate = p => (p === D || p === F) ? null : { lat: 1, lon: 2 };

test('needsTagConfirmation lists photos with a non-timeline location', () => {
  expect(needsTagConfirmation([A, B, C, D, E, F], prov)).toEqual([B, F]);
});
test('needsSetConfirmation lists every photo with a location', () => {
  expect(needsSetConfirmation([A, B, C, E])).toEqual([B, C]);
});
test('without', () => {
  const { ops, counts } = planTag([A, B, C, D, E, F], { prov, locate, choice: 'without' });
  expect(ops.map(o => [o.photo, o.kind])).toEqual([[A, 'write'], [C, 'write'], [D, 'remove']]);
  expect(ops[0]).toMatchObject({ lat: 1, lon: 2, source: 'timeline' });
  expect(counts).toEqual({ tagged: 2, noData: 0, noDate: 1, removed: 1, skipped: 2 });
});
test('all keeps manual photo with no data', () => {
  const { ops, counts } = planTag([B, F], { prov, locate, choice: 'all' });
  expect(ops.map(o => o.photo)).toEqual([B]);
  expect(counts.noData).toBe(1);
  expect(counts.removed).toBe(0);
});
test('photo without capture time is skipped and counted', () => {
  const spy = vi.fn(() => ({ lat: 1, lon: 2 }));
  const { ops, counts } = planTag([E], { prov, locate: spy, choice: 'all' });
  expect(ops).toEqual([]);
  expect(counts.noDate).toBe(1);
  expect(spy).not.toHaveBeenCalled();
});
test('locate is not called for protected photos when choice is without', () => {
  const spy = vi.fn(() => ({ lat: 1, lon: 2 }));
  planTag([B, F], { prov, locate: spy, choice: 'without' });
  expect(spy).not.toHaveBeenCalled();
});
test('planBulkSet', () => {
  expect(planBulkSet([A, B, C], { lat: 3, lon: 4 }, 'without').map(o => o.photo)).toEqual([A]);
  const ops = planBulkSet([A, B], { lat: 3, lon: 4 }, 'all');
  expect(ops.every(o => o.kind === 'write' && o.source === 'manual' && o.lat === 3 && o.lon === 4)).toBe(true);
  expect(ops.map(o => o.photo)).toEqual([A, B]);
});

describe('makeLocator', () => {
  const index = parseTimeline(JSON.parse(readFileSync(new URL('../fixtures/synthetic-export.json', import.meta.url), 'utf8')));
  const wall = iso => Date.parse(iso + 'Z');
  test('returns lat/lon without how, or null', () => {
    const p = mk('x', { wallMs: wall('2024-05-01T11:15:00') });
    const loc = makeLocator(index, DEFAULT_CORRECTION, new Provenance())(p);
    expect(Object.keys(loc).sort()).toEqual(['lat', 'lon']);
    expect(loc.lat).toBeCloseTo(38.6975, 6);
    expect(makeLocator(index, DEFAULT_CORRECTION, new Provenance())(mk('y', { wallMs: wall('2024-05-01T12:30:00') }))).toBeNull();
  });
  test('uses per-photo correction override', () => {
    const p = mk('z', { wallMs: wall('2024-05-01T12:15:00') });
    const pv = new Provenance();
    expect(makeLocator(index, DEFAULT_CORRECTION, pv)(p)).toBeNull();
    pv.set(p, { correction: { zone: { mode: 'local' }, driftMin: -60 } });
    const loc = makeLocator(index, DEFAULT_CORRECTION, pv)(p);
    expect(loc.lat).toBeCloseTo(38.6975, 6);
  });
});
