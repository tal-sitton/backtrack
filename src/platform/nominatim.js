import { createRateLimiter } from '../core/rate-limit.js';

export const USER_AGENT = 'Backtrack/0.1 (personal desktop app)';

const sharedLimiter = createRateLimiter(1000);

// Uses the Tauri HTTP plugin by default: a WebView fetch cannot set User-Agent.
export async function searchPlace(query, { fetch, limiter = sharedLimiter } = {}) {
  const q = (query ?? '').trim();
  if (!q) return [];
  const doFetch = fetch ?? (await import('@tauri-apps/plugin-http')).fetch;
  const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&limit=8&q=${encodeURIComponent(q)}`;
  const res = await limiter(() => doFetch(url, { headers: { 'User-Agent': USER_AGENT } }));
  if (!res.ok) throw new Error(`Place search failed (HTTP ${res.status})`);
  const rows = await res.json();
  return rows.map((r) => ({
    name: r.name || String(r.display_name).split(',')[0].trim(),
    displayName: r.display_name,
    lat: Number(r.lat),
    lon: Number(r.lon),
  }));
}
