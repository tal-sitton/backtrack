import { describe, it, expect } from 'vitest';
import { fileKey, Provenance, locationSource, statusColor } from '../../src/core/provenance.js';

const f = { path: 'D:\a.jpg', size: 10, mtimeMs: 5 };
const gps = { lat: 1, lon: 2 };

describe('provenance', () => {
  it('builds a file key', () => {
    expect(fileKey(f)).toBe('D:\a.jpg|10|5');
  });

  it('classifies location source', () => {
    const p = new Provenance();
    p.set(f, { source: 'timeline' });
    expect(locationSource({ ...f, gps }, p.get(f))).toBe('timeline');
    expect(locationSource({ ...f, gps }, p.get({ ...f, size: 11 }))).toBe('pre-existing');
    expect(locationSource({ ...f, gps: null }, p.get(f))).toBe('none');
    expect(locationSource({ ...f, gps: null }, { source: 'removed' })).toBe('removed');
    expect(locationSource({ ...f, gps }, { source: 'manual' })).toBe('manual');
  });

  it('rekeys and round-trips through JSON', () => {
    const p = new Provenance();
    p.set(f, { source: 'timeline' });
    p.rekey(f, { ...f, size: 99 });
    expect(p.get(f)).toBeUndefined();
    expect(p.get({ ...f, size: 99 }).source).toBe('timeline');
    const q = new Provenance(JSON.parse(JSON.stringify(p)));
    expect(q.get({ ...f, size: 99 }).source).toBe('timeline');
  });

  it('merges patches and removes keys set to undefined', () => {
    const p = new Provenance();
    const correction = { zone: { id: 'x' }, driftMin: 3 };
    p.set(f, { source: 'manual' });
    p.set(f, { correction });
    expect(p.get(f)).toEqual({ source: 'manual', correction });
    p.set(f, { correction: undefined });
    expect(p.get(f)).toEqual({ source: 'manual' });
    p.set(f, { source: undefined });
    expect(p.get(f)).toBeUndefined();
  });

  it('deletes an entry', () => {
    const p = new Provenance();
    p.set(f, { source: 'manual' });
    p.delete(f);
    expect(p.get(f)).toBeUndefined();
    expect(p.toJSON()).toEqual({});
    p.delete(f); // deleting a missing entry is fine
  });

  it('maps source to status color', () => {
    expect(['timeline', 'pre-existing', 'manual', 'none', 'removed'].map(statusColor))
      .toEqual(['green', 'green', 'blue', 'grey', 'red']);
  });
});
