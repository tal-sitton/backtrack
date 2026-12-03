import { describe, it, expect, vi } from 'vitest';
import { searchPlace, USER_AGENT } from '../../src/platform/nominatim.js';

const limiter = (fn) => fn();
const okFetch = (rows) => vi.fn(async () => ({ ok: true, json: async () => rows }));

describe('searchPlace', () => {
  it('builds the request', async () => {
    const fetch = okFetch([{ name: 'Belém Tower', display_name: 'Torre de Belém, Lisboa, Portugal', lat: '38.6916', lon: '-9.2160' }]);
    const r = await searchPlace('Belém Tower', { fetch, limiter });
    expect(fetch.mock.calls[0][0]).toBe('https://nominatim.openstreetmap.org/search?format=jsonv2&limit=8&q=Bel%C3%A9m%20Tower');
    expect(fetch.mock.calls[0][1].headers['User-Agent']).toBe(USER_AGENT);
    expect(r).toEqual([{ name: 'Belém Tower', displayName: 'Torre de Belém, Lisboa, Portugal', lat: 38.6916, lon: -9.216 }]);
  });

  it('empty name falls back to first part of display_name', async () => {
    const fetch = okFetch([{ name: '', display_name: 'Lisboa, Portugal', lat: '1', lon: '2' }]);
    const r = await searchPlace('Lisboa', { fetch, limiter });
    expect(r[0].name).toBe('Lisboa');
  });

  it('blank query returns [] without a request', async () => {
    const fetch = okFetch([]);
    expect(await searchPlace('   ', { fetch, limiter })).toEqual([]);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('HTTP error throws Error with the status', async () => {
    const fetch = vi.fn(async () => ({ ok: false, status: 429 }));
    await expect(searchPlace('x', { fetch, limiter })).rejects.toThrow(/429/);
  });
});
