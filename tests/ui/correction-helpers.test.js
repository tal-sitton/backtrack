import { describe, it, expect } from 'vitest';
import { pushRecentZone, zoneDisplay, overrideSummary, updateFolderCorrections, ownZoneNote } from '../../src/ui/correction-helpers.js';

describe('pushRecentZone', () => {
  it('puts the zone first, dedupes and caps at 5', () => {
    expect(pushRecentZone(['a', 'b', 'c'], 'b')).toEqual(['b', 'a', 'c']);
    expect(pushRecentZone(['a', 'b', 'c', 'd', 'e'], 'f')).toEqual(['f', 'a', 'b', 'c', 'd']);
    expect(pushRecentZone(undefined, 'x')).toEqual(['x']);
  });
});

describe('zoneDisplay', () => {
  it('describes the zone mode', () => {
    expect(zoneDisplay({ mode: 'local' })).toBe('Follows local time');
    expect(zoneDisplay(undefined)).toBe('Follows local time');
    expect(zoneDisplay({ mode: 'fixed', tz: 'Asia/Tokyo' })).toBe('Japan — Tokyo (UTC+9)');
    expect(zoneDisplay({ mode: 'fixed', tz: 'UTC+02:00' })).toBe('UTC+02:00 (fixed)');
  });
});

describe('overrideSummary', () => {
  const f = n => ({ path: n, size: 1, mtimeMs: 1 });
  const prov = { get: file => (file.path === 'a' || file.path === 'b' ? { correction: {} } : {}) };
  it('counts selected photos with their own correction', () => {
    expect(overrideSummary([f('a'), f('b'), f('c')], prov)).toEqual({ withOverride: 2, total: 3, text: '2 of 3 selected have their own correction' });
  });
  it('is empty when none have one', () => {
    expect(overrideSummary([f('c')], prov).text).toBe('');
  });
});

describe('updateFolderCorrections', () => {
  it('sets one folder without mutating', () => {
    const s = { settings: { folderCorrections: { x: 1 }, recentZones: [] } };
    const out = updateFolderCorrections(s.settings, 'y', 2);
    expect(out.folderCorrections).toEqual({ x: 1, y: 2 });
    expect(s.settings.folderCorrections).toEqual({ x: 1 });
  });
  it('removes the folder when the correction is undefined (undo back to no setting)', () => {
    const settings = { folderCorrections: { x: 1, y: 2 } };
    const out = updateFolderCorrections(settings, 'y', undefined);
    expect(out.folderCorrections).toEqual({ x: 1 });
    expect('y' in out.folderCorrections).toBe(false);
    expect(settings.folderCorrections).toEqual({ x: 1, y: 2 });
  });
});

describe('ownZoneNote', () => {
  const fixed = { mode: 'fixed', tz: 'Asia/Jerusalem' };
  const withOff = { offsetMin: 120 };
  const noOff = { offsetMin: null };

  it('is empty when the zone follows local time', () => {
    expect(ownZoneNote([withOff, withOff], { mode: 'local' }, 'folder')).toBe('');
    expect(ownZoneNote([withOff], undefined, 'folder')).toBe('');
  });
  it('is empty when no photo records its own zone', () => {
    expect(ownZoneNote([noOff, {}], fixed, 'folder')).toBe('');
    expect(ownZoneNote([], fixed, 'folder')).toBe('');
  });
  it('counts photos with an offset in the folder', () => {
    expect(ownZoneNote([withOff, noOff, withOff], fixed, 'folder')).toBe(
      "2 of 3 photos in this folder record their own time zone, so the zone setting doesn't apply to them (drift still does).");
  });
  it('counts a zero offset (UTC) as its own zone', () => {
    expect(ownZoneNote([{ offsetMin: 0 }], fixed, 'folder')).toBe(
      "1 of 1 photo in this folder records its own time zone, so the zone setting doesn't apply to it (drift still does).");
  });
  it('words the selection case', () => {
    expect(ownZoneNote([withOff, noOff], fixed, 'selected')).toBe(
      "1 of the 2 selected photos records its own time zone, so the zone setting doesn't apply to it (drift still does).");
  });
});
