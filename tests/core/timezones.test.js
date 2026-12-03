import { describe, it, expect } from 'vitest';
import { searchZones, zoneLabel } from '../../src/core/timezones.js';

describe('searchZones', () => {
  it('finds a country and labels its zone', () => {
    expect(searchZones('Israel')[0]).toEqual({ tz: 'Asia/Jerusalem', label: 'Israel — Jerusalem (UTC+2/+3)' });
  });
  it('lists main US zones only', () => {
    const us = searchZones('United States').map(z => z.tz);
    expect(us).toEqual(expect.arrayContaining(['America/New_York', 'America/Chicago', 'America/Denver', 'America/Los_Angeles']));
    expect(us.length).toBeLessThanOrEqual(8);
    expect(new Set(us).size).toBe(us.length);
  });
  it('lists the capital zone of a country first', () => {
    expect(searchZones('Portugal')[0].tz).toBe('Europe/Lisbon');
    expect(searchZones('Spain')[0].tz).toBe('Europe/Madrid');
    expect(searchZones('Portugal').map(z => z.tz)).toEqual(expect.arrayContaining(['Atlantic/Azores', 'Atlantic/Madeira']));
    expect(searchZones('Canada')[0].tz).toBe('America/Toronto');
  });
  it('normalizes a zero offset', () => {
    expect(searchZones('UTC-0')[0].tz).toBe('UTC+00:00');
  });
  it('searches by city, case-insensitively', () => {
    expect(searchZones('new york')[0].tz).toBe('America/New_York');
    expect(searchZones('Lisbon')[0]).toEqual({ tz: 'Europe/Lisbon', label: 'Portugal — Lisbon (UTC+0/+1)' });
  });
  it('normalizes raw UTC offsets', () => {
    expect(searchZones('UTC+2')[0]).toEqual({ tz: 'UTC+02:00', label: 'UTC+02:00 (fixed)' });
    expect(searchZones('utc-5')[0].tz).toBe('UTC-05:00');
    expect(searchZones('UTC+5:30')[0].tz).toBe('UTC+05:30');
    expect(searchZones('UTC+15')).toEqual([]);
    expect(searchZones('UTC-13')).toEqual([]);
  });
  it('puts matching recent zones first', () => {
    expect(searchZones('', ['Europe/Lisbon'])).toEqual([{ tz: 'Europe/Lisbon', label: 'Portugal — Lisbon (UTC+0/+1)' }]);
    expect(searchZones('Portugal', ['Atlantic/Azores'])[0].tz).toBe('Atlantic/Azores');
    expect(searchZones('Israel', ['Europe/Lisbon'])[0].tz).toBe('Asia/Jerusalem');
  });
  it('returns nothing for nonsense and caps at 20', () => {
    expect(searchZones('zzzzqq')).toEqual([]);
    expect(searchZones('a').length).toBeLessThanOrEqual(20);
  });
});

describe('zoneLabel', () => {
  it('formats offsets', () => {
    expect(zoneLabel('Asia/Tokyo')).toBe('Japan — Tokyo (UTC+9)');
    expect(zoneLabel('Asia/Kolkata')).toBe('India — Kolkata (UTC+5:30)');
    expect(zoneLabel('America/New_York')).toBe('United States — New York (UTC−5/−4)');
    expect(zoneLabel('UTC+02:00')).toBe('UTC+02:00 (fixed)');
  });
});

describe('browseZones', () => {
  it('lists every zone once, recent first, then by UTC offset', async () => {
    const { browseZones } = await import('../../src/core/timezones.js');
    const list = browseZones(['Asia/Jerusalem']);
    expect(list[0]).toEqual({ tz: 'Asia/Jerusalem', label: 'Israel \u2014 Jerusalem (UTC+2/+3)' });
    expect(list.length).toBeGreaterThan(300);
    expect(new Set(list.map(z => z.tz)).size).toBe(list.length);
    const rest = list.slice(1).map(z => z.tz);
    expect(rest.indexOf('Pacific/Honolulu')).toBeLessThan(rest.indexOf('Europe/London'));
    expect(rest.indexOf('Europe/London')).toBeLessThan(rest.indexOf('Asia/Tokyo'));
  });
});
