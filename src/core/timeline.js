import { parseLatLng, parseIsoOffsetMin } from './coords.js';

/**
 * @typedef {{startMs:number,endMs:number,lat:number,lon:number,offsetMin:number}} Visit
 * @typedef {{t:number,lat:number,lon:number,offsetMin:number}} Point
 * @typedef {{visits:Visit[],points:Point[]}} TimelineIndex
 */

function makePoint(latLng, iso) {
  const c = parseLatLng(latLng);
  const t = typeof iso === 'string' ? Date.parse(iso) : NaN;
  if (!c || Number.isNaN(t)) return null;
  return { t, lat: c.lat, lon: c.lon, offsetMin: parseIsoOffsetMin(iso) };
}

/** @returns {TimelineIndex} */
export function parseTimeline(json) {
  if (!json || !Array.isArray(json.semanticSegments)) throw new Error('Unrecognized Timeline format');
  const visits = [];
  const raw = [];
  const add = (p) => { if (p) raw.push(p); };

  for (const seg of json.semanticSegments) {
    if (seg.visit) {
      const ll = seg.visit.topCandidate?.placeLocation?.latLng;
      const start = makePoint(ll, seg.startTime);
      const end = makePoint(ll, seg.endTime);
      if (start && end) {
        visits.push({ startMs: start.t, endMs: end.t, lat: start.lat, lon: start.lon, offsetMin: start.offsetMin });
        raw.push(start, end);
      }
    } else if (Array.isArray(seg.timelinePath)) {
      for (const p of seg.timelinePath) add(makePoint(p?.point, p?.time));
    } else if (seg.activity) {
      add(makePoint(seg.activity.start?.latLng, seg.startTime));
      add(makePoint(seg.activity.end?.latLng, seg.endTime));
    }
  }
  for (const r of json.rawSignals ?? []) add(makePoint(r?.position?.LatLng, r?.position?.timestamp));

  visits.sort((a, b) => a.startMs - b.startMs);
  // stable sort keeps insertion order for equal t, so first-seen wins on dedupe
  raw.sort((a, b) => a.t - b.t);
  const points = [];
  for (const p of raw) if (!points.length || points[points.length - 1].t !== p.t) points.push(p);
  return { visits, points };
}

// Earliest and latest instant covered by the index, or null when it is empty.
// visits and points are each sorted ascending by start, so only their ends matter, except
// for the latest visit end (a long visit can end after later ones). Loops rather than
// spreading: an index can hold far more entries than a call's argument limit.
export function timelineRange(index) {
  const { visits, points } = index;
  let fromMs = Infinity;
  let toMs = -Infinity;
  if (visits.length) {
    fromMs = visits[0].startMs;
    for (const v of visits) if (v.endMs > toMs) toMs = v.endMs;
  }
  if (points.length) {
    fromMs = Math.min(fromMs, points[0].t);
    toMs = Math.max(toMs, points[points.length - 1].t);
  }
  return fromMs === Infinity ? null : { fromMs, toMs };
}

// timelineRange, computed once per index object (the banner re-renders on every state change).
const rangeCache = new WeakMap();
export function timelineRangeOf(index) {
  if (!rangeCache.has(index)) rangeCache.set(index, timelineRange(index));
  return rangeCache.get(index);
}
