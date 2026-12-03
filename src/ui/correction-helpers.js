import { zoneLabel } from '../core/timezones.js';

export const MAX_RECENT_ZONES = 5;

export function pushRecentZone(recent, tz) {
  return [tz, ...(recent ?? []).filter(z => z !== tz)].slice(0, MAX_RECENT_ZONES);
}

export function zoneDisplay(zone) {
  return zone?.mode === 'fixed' ? zoneLabel(zone.tz) : 'Follows local time';
}

export function overrideSummary(photos, prov) {
  const total = photos.length;
  const withOverride = photos.filter(p => prov.get(p)?.correction).length;
  return {
    withOverride,
    total,
    text: withOverride ? `${withOverride} of ${total} selected have their own correction` : '',
  };
}

// An undefined correction removes the folder's entry (the folder then uses the default).
export function updateFolderCorrections(settings, folder, correction) {
  const folderCorrections = { ...settings.folderCorrections, [folder]: correction };
  if (correction === undefined) delete folderCorrections[folder];
  return { ...settings, folderCorrections };
}

// Photos that carry OffsetTimeOriginal use their own zone (photoUtcMs), so a fixed camera
// zone does not apply to them. scope: 'selected' | 'folder'. '' when nothing to say.
export function ownZoneNote(photos, zone, scope) {
  if (zone?.mode !== 'fixed') return '';
  const total = photos.length;
  const n = photos.filter(p => p.offsetMin != null).length;
  if (!n) return '';
  const one = n === 1;
  const of = scope === 'selected'
    ? `${n} of the ${total} selected ${total === 1 ? 'photo' : 'photos'}`
    : `${n} of ${total} ${total === 1 ? 'photo' : 'photos'} in this folder`;
  return `${of} ${one ? 'records its' : 'record their'} own time zone, so the zone setting doesn't apply to ${one ? 'it' : 'them'} (drift still does).`;
}
