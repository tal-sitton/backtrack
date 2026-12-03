import { getAllCountries, getAllTimezones, getTimezone } from 'countries-and-timezones';

const MAX_RESULTS = 20;
const SMALL_COUNTRY = 4; // countries with this many zones or fewer list them all
const MINUS = '\u2212';
const PREFERRED_ZONES = [
  'America/New_York', 'America/Chicago', 'America/Denver', 'America/Los_Angeles',
  'America/Phoenix', 'America/Anchorage', 'Pacific/Honolulu',
  'Europe/Lisbon', 'Europe/Madrid', 'America/Sao_Paulo', 'Europe/Moscow', 'America/Toronto', 'Australia/Sydney',
];

const countries = Object.fromEntries(Object.entries(getAllCountries())
  .map(([id, c]) => [id, { ...c, name: id === 'US' ? 'United States' : c.name }]));
const zones = getAllTimezones();

function fmtOffset(min) {
  const sign = min < 0 ? MINUS : '+';
  const a = Math.abs(min);
  const h = Math.floor(a / 60), m = a % 60;
  return sign + h + (m ? ':' + String(m).padStart(2, '0') : '');
}

function offsetText(std, dst) {
  return 'UTC' + (std === dst ? fmtOffset(std) : fmtOffset(std) + '/' + fmtOffset(dst));
}

function cityOf(tz) {
  return tz.slice(tz.lastIndexOf('/') + 1).replace(/_/g, ' ');
}

// Offset from Intl (January vs July of the current year) for zones the package lacks.
function intlOffsets(tz) {
  const year = new Date().getUTCFullYear();
  const at = (month) => {
    const parts = new Intl.DateTimeFormat('en-US', { timeZone: tz, timeZoneName: 'longOffset' })
      .formatToParts(new Date(Date.UTC(year, month, 1)));
    const name = parts.find(p => p.type === 'timeZoneName')?.value ?? 'GMT';
    const m = /([+-])(\d{2}):(\d{2})/.exec(name);
    if (!m) return 0;
    const v = Number(m[2]) * 60 + Number(m[3]);
    return m[1] === '-' ? -v : v;
  };
  const jan = at(0), jul = at(6);
  return { std: Math.min(jan, jul), dst: Math.max(jan, jul) };
}

function offsetsOf(tz) {
  const z = zones[tz];
  if (z) return { std: z.utcOffset, dst: z.dstOffset ?? z.utcOffset };
  return intlOffsets(tz);
}

export function zoneLabel(tz) {
  if (/^UTC[+-]\d{2}:\d{2}$/.test(tz)) return `${tz} (fixed)`;
  let off;
  try { off = offsetsOf(tz); } catch { return tz; }
  const text = offsetText(off.std, off.dst);
  const z = zones[tz];
  const country = z?.countries?.[0] && countries[z.countries[0]]?.name;
  return country ? `${country} \u2014 ${cityOf(tz)} (${text})` : `${cityOf(tz)} (${text})`;
}

function parseFixed(query) {
  const m = /^(?:utc|gmt)?\s*([+-])\s*(\d{1,2})(?::?(\d{2}))?$/i.exec(query.trim());
  if (!m) return null;
  const mins = Number(m[3] ?? 0);
  if (mins > 59) return null;
  const total = (m[1] === '-' ? -1 : 1) * (Number(m[2]) * 60 + mins);
  if (total < -720 || total > 840) return null;
  const a = Math.abs(total);
  const sign = total < 0 ? '-' : '+';
  const tz = `UTC${sign}${String(Math.floor(a / 60)).padStart(2, '0')}:${String(a % 60).padStart(2, '0')}`;
  return { tz, label: zoneLabel(tz) };
}

function isRealZone(name) {
  return name.includes('/') && !name.startsWith('Etc/');
}

function countryZones(country) {
  const list = country.timezones.filter(n => zones[n] && !zones[n].aliasOf);
  const rank = (n) => { const i = zones[n].countries[0] === country.id ? PREFERRED_ZONES.indexOf(n) : -1; return i < 0 ? PREFERRED_ZONES.length : i; };
  // Stable sort: preferred zones first, otherwise the package's order.
  const sorted = [...list].sort((a, b) => rank(a) - rank(b));
  if (list.length <= SMALL_COUNTRY) return sorted;
  const seen = new Set();
  return sorted.filter((n) => {
    const key = `${zones[n].utcOffset}/${zones[n].dstOffset}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

let allNames;
function allZoneNames() {
  if (!allNames) {
    const set = new Set(Object.keys(zones).filter(n => zones[n].countries.length && !zones[n].aliasOf && isRealZone(n)));
    try {
      for (const n of Intl.supportedValuesOf('timeZone')) if (isRealZone(n) && !zones[n]) set.add(n);
    } catch { /* Intl.supportedValuesOf unavailable */ }
    allNames = [...set];
  }
  return allNames;
}

export function searchZones(query, recent = []) {
  const q = String(query ?? '').trim().toLowerCase();
  const fixed = parseFixed(q);
  if (fixed) return [fixed];

  const ordered = [];
  const seen = new Set();
  const add = (tz) => { if (!seen.has(tz)) { seen.add(tz); ordered.push(tz); } };

  for (const tz of recent) {
    if (!q || zoneLabel(tz).toLowerCase().includes(q)) add(tz);
  }
  if (q) {
    const all = Object.values(countries);
    const exact = all.filter(c => c.name.toLowerCase() === q);
    // An exact country name wins over longer names that merely contain it.
    for (const c of exact.length ? exact : all.filter(c => c.name.toLowerCase().includes(q))) {
      countryZones(c).forEach(add);
    }
    const rank = (tz) => {
      const city = cityOf(tz).toLowerCase();
      return city === q ? 0 : city.startsWith(q) ? 1 : 2;
    };
    allZoneNames()
      .filter(tz => cityOf(tz).toLowerCase().includes(q))
      .sort((a, b) => rank(a) - rank(b))
      .forEach(add);
  }
  return ordered.slice(0, MAX_RESULTS).map(tz => ({ tz, label: zoneLabel(tz) }));
}

let browseList;
// Every zone, sorted by standard UTC offset then label: what the picker shows before typing.
// Recent zones come first. Each entry is { tz, label }.
export function browseZones(recent = []) {
  if (!browseList) {
    browseList = allZoneNames()
      .map(tz => { let std = 0; try { std = offsetsOf(tz).std; } catch { /* keep 0 */ } return { tz, std, label: zoneLabel(tz) }; })
      .sort((a, b) => a.std - b.std || a.label.localeCompare(b.label))
      .map(({ tz, label }) => ({ tz, label }));
  }
  const seen = new Set(recent);
  return [...recent.map(tz => ({ tz, label: zoneLabel(tz) })), ...browseList.filter(z => !seen.has(z.tz))];
}
