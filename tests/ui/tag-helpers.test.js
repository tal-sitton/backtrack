import { describe, it, expect } from 'vitest';
import { tagChoices, progressLabel, summaryCounts, shouldApplyPhotos } from '../../src/ui/tag-helpers.js';

describe('tagChoices', () => {
  it('has the three choices with the middle one default', () => {
    const c = tagChoices();
    expect(c.map(x => x.id)).toEqual(['all', 'without', 'cancel']);
    expect(c.filter(x => x.default).map(x => x.id)).toEqual(['without']);
  });
});

describe('progressLabel', () => {
  it('shows done of total', () => expect(progressLabel(12, 48)).toBe('Tagging 12 of 48…'));
});

describe('summaryCounts', () => {
  const ops = [
    { photo: { path: 'a' }, kind: 'write' },
    { photo: { path: 'b' }, kind: 'write' },
    { photo: { path: 'c' }, kind: 'remove' },
  ];
  const counts = { tagged: 2, noData: 1, noDate: 0, removed: 1, skipped: 0 };
  it('subtracts failed ops from tagged/removed and reports failed count', () => {
    const r = summaryCounts(counts, ops, [{ path: 'b', error: 'x' }, { path: 'c', error: 'y' }]);
    expect(r).toEqual({ tagged: 1, noData: 1, noDate: 0, removed: 0, failed: 2 });
  });
  it('is unchanged without failures', () => {
    expect(summaryCounts(counts, ops, [])).toEqual({ tagged: 2, noData: 1, noDate: 0, removed: 1, failed: 0 });
  });
});

describe('shouldApplyPhotos', () => {
  it('applies only when still in the folder the run started in', () => {
    expect(shouldApplyPhotos('C:/a', 'C:/a')).toBe(true);
    expect(shouldApplyPhotos('C:/b', 'C:/a')).toBe(false);
  });
});
