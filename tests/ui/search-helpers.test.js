import { describe, it, expect } from 'vitest';
import { setChoices, setProgressLabel, searchErrorMessage, createLatest, NO_RESULTS, SEARCHING } from '../../src/ui/search-helpers.js';

describe('setChoices', () => {
  it('offers overwrite, only-without (default) and cancel', () => {
    const c = setChoices(12, 4);
    expect(c.map(x => x.id)).toEqual(['all', 'without', 'cancel']);
    expect(c.find(x => x.id === 'without').label).toBe('Set only the 8 without a location');
    expect(c.filter(x => x.default).map(x => x.id)).toEqual(['without']);
    expect(c[0].label).toBe('Overwrite all');
  });
});

describe('setProgressLabel', () => {
  it('reads Setting X of Y', () => expect(setProgressLabel(3, 12)).toBe('Setting 3 of 12…'));
});

describe('searchErrorMessage', () => {
  it('maps network failures to the offline message', () => {
    const offline = 'Search needs an internet connection';
    expect(searchErrorMessage(new TypeError('Failed to fetch'))).toBe(offline);
    expect(searchErrorMessage('error sending request for url (https://x): connection refused')).toBe(offline);
    expect(searchErrorMessage(new Error('dns error: failed to lookup address'))).toBe(offline);
    expect(searchErrorMessage(new Error('NetworkError when attempting to fetch resource'))).toBe(offline);
  });
  it('passes other errors through', () => {
    expect(searchErrorMessage(new Error('Place search failed (HTTP 429)'))).toBe('Place search failed (HTTP 429)');
    expect(searchErrorMessage(undefined)).toBe('Search failed');
  });
});

describe('createLatest', () => {
  it('only the newest ticket is current', () => {
    const latest = createLatest();
    const a = latest.next();
    expect(latest.isCurrent(a)).toBe(true);
    const b = latest.next();
    expect(latest.isCurrent(a)).toBe(false);
    expect(latest.isCurrent(b)).toBe(true);
  });
});

describe('messages', () => {
  it('has fixed strings', () => {
    expect(SEARCHING).toBe('Searching…');
    expect(NO_RESULTS).toBe('No places found');
  });
});

describe('setChoices with nothing unlocated', () => {
  it('offers only Overwrite all (default) and Cancel', () => {
    const c = setChoices(5, 5);
    expect(c.map(x => x.id)).toEqual(['all', 'cancel']);
    expect(c.filter(x => x.default).map(x => x.id)).toEqual(['all']);
  });
});
