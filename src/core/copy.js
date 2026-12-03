// User-facing strings that carry counts.
const photos = n => `${n} ${n === 1 ? 'photo' : 'photos'}`;

export const selectionLabel = (n, total) => `${n} of ${total} selected`;

export const tagButtonLabel = n => (n > 0 ? `Tag ${photos(n)} from Timeline` : 'Tag from Timeline');

export const confirmMessage = (affected, total) =>
  `${affected} of ${total} ${affected === 1 ? 'already has' : 'already have'} a location`;

export function tagSummary({ tagged, noData, noDate, removed, failed }) {
  const parts = [`${tagged} tagged`];
  if (noData) parts.push(`${noData} had no Timeline data`);
  if (removed) parts.push(`${removed} ${removed === 1 ? 'location' : 'locations'} removed`);
  if (noDate) parts.push(`${noDate} had no capture time`);
  if (failed) parts.push(`${failed} could not be written`);
  return parts.join(', ');
}

export const setButtonLabel = (n, place) => `Set ${photos(n)} to ${place}`;

export const setOnlyWithoutLabel = n => `Set only the ${n} without a location`;

export const setDone = n => `${photos(n)} set`;

const rangeDate = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
export const timelineRangeLabel = ({ fromMs, toMs }) =>
  `Timeline: ${rangeDate.format(fromMs)} \u2013 ${rangeDate.format(toMs)}`;

export const TIMELINE_LOADING = 'Timeline is still loading…';

// A short reason for the "could not be written" list: no paths, no ExifTool jargon.
export function friendlyWriteError(error, path = '') {
  const text = String(error ?? '');
  if (/read-only|renaming temporary file|permission denied|access is denied|used by another process/i.test(text)) {
    return 'file is read-only or open in another program';
  }
  let short = text.split(/\r?\n/)[0];
  for (const p of [path, String(path).replace(/\\/g, '/')]) if (p) short = short.split(p).join('');
  short = short.trim().replace(/\s*[-:]$/, '').replace(/^Error:\s*/i, '');
  if (!short) return 'could not be written';
  return short.length > 100 ? `${short.slice(0, 97)}…` : short;
}
