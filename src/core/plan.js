// Decides which photos get written, removed, skipped or counted, before any file is touched.
import { locationSource } from './provenance.js';
import { photoUtcMs } from './time.js';
import { effectiveCorrection } from './correction.js';
import { matchLocation } from './match.js';

export function makeLocator(index, folderCorrection, prov) {
  return photo => {
    const correction = effectiveCorrection(prov.get(photo), folderCorrection);
    const utc = photoUtcMs(photo, correction, index);
    if (utc == null) return null;
    const m = matchLocation(index, utc);
    return m ? { lat: m.lat, lon: m.lon } : null;
  };
}

const sourceOf = (photo, prov) => locationSource(photo, prov.get(photo));

export function needsTagConfirmation(photos, prov) {
  return photos.filter(p => p.gps && sourceOf(p, prov) !== 'timeline');
}

export function needsSetConfirmation(photos) {
  return photos.filter(p => p.gps);
}

export function planTag(photos, { prov, locate, choice }) {
  const ops = [];
  const counts = { tagged: 0, noData: 0, noDate: 0, removed: 0, skipped: 0 };
  for (const photo of photos) {
    if (photo.wallMs == null) { counts.noDate++; continue; }
    const source = sourceOf(photo, prov);
    if (photo.gps && source !== 'timeline' && choice === 'without') { counts.skipped++; continue; }
    const loc = locate(photo);
    if (loc) {
      ops.push({ photo, kind: 'write', lat: loc.lat, lon: loc.lon, source: 'timeline' });
      counts.tagged++;
    } else if (source === 'timeline') {
      ops.push({ photo, kind: 'remove' });
      counts.removed++;
    } else {
      counts.noData++;
    }
  }
  return { ops, counts };
}

export function planBulkSet(photos, { lat, lon }, choice) {
  return photos
    .filter(p => !(choice === 'without' && p.gps))
    .map(photo => ({ photo, kind: 'write', lat, lon, source: 'manual' }));
}
