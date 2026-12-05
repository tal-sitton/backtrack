import { test, expect } from 'vitest';
import { selectionLabel, tagButtonLabel, confirmMessage, tagSummary, setButtonLabel, setOnlyWithoutLabel, setDone, timelineRangeLabel, friendlyWriteError } from '../../src/core/copy.js';

test('selectionLabel', () => expect(selectionLabel(3, 48)).toBe('3 of 48 selected'));
test('tagButtonLabel', () => {
  expect(tagButtonLabel(3)).toBe('Tag 3 photos from Timeline');
  expect(tagButtonLabel(1)).toBe('Tag 1 photo from Timeline');
  expect(tagButtonLabel(0)).toBe('Tag from Timeline');
});
test('confirmMessage', () => {
  expect(confirmMessage(4, 12)).toBe('4 of 12 already have a location');
  expect(confirmMessage(1, 12)).toBe('1 of 12 already has a location');
});
test('tagSummary', () => {
  expect(tagSummary({ tagged: 42, noData: 6, noDate: 0, removed: 0, failed: 0 })).toBe('42 tagged, 6 had no Timeline data');
  expect(tagSummary({ tagged: 40, noData: 0, noDate: 2, removed: 3, failed: 1 })).toBe('40 tagged, 3 locations removed, 2 had no capture time, 1 could not be written');
  expect(tagSummary({ tagged: 0, noData: 0, noDate: 0, removed: 1, failed: 0 })).toBe('0 tagged, 1 location removed');
  expect(tagSummary({ tagged: 1, noData: 1, noDate: 0, removed: 0, failed: 0 })).toBe('1 tagged, 1 had no Timeline data');
});
test('set labels', () => {
  expect(setButtonLabel(12, 'Belém Tower')).toBe('Set 12 photos to Belém Tower');
  expect(setButtonLabel(1, 'Belém Tower')).toBe('Set 1 photo to Belém Tower');
  expect(setOnlyWithoutLabel(8)).toBe('Set only the 8 without a location');
  expect(setOnlyWithoutLabel(1)).toBe('Set only the 1 without a location');
  expect(setDone(12)).toBe('12 photos set');
  expect(setDone(1)).toBe('1 photo set');
});

test('timelineRangeLabel formats the range with an en dash', () => {
  const ms = iso => Date.parse(iso);
  expect(timelineRangeLabel({ fromMs: ms('2023-03-12T12:00:00Z'), toMs: ms('2026-11-28T12:00:00Z') }))
    .toBe('Timeline: 12 Mar 2023 \u2013 28 Nov 2026');
});

test('friendlyWriteError: short reasons without paths', () => {
  const path = 'C:\\Users\\me\\test-copy\\zz-readonly.jpg';
  expect(friendlyWriteError('Error renaming temporary file to C:/Users/me/test-copy/zz-readonly.jpg', path))
    .toBe('file is read-only or open in another program');
  expect(friendlyWriteError('file is read-only', path)).toBe('file is read-only or open in another program');
  expect(friendlyWriteError(`Error: Not a valid JPEG - ${path}`, path)).toBe('Not a valid JPEG');
  expect(friendlyWriteError('Error: Not a valid JPEG - C:/Users/me/test-copy/zz-readonly.jpg', path)).toBe('Not a valid JPEG');
  expect(friendlyWriteError('', path)).toBe('could not be written');
  expect(friendlyWriteError('x'.repeat(150)).length).toBe(98);
});
