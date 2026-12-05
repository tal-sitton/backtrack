import { settled } from '../core/progressive.js';
import { searchZones, browseZones } from '../core/timezones.js';
import { parseDrift, formatDrift, DEFAULT_CORRECTION } from '../core/correction.js';
import { saveSettings, saveProvenance } from '../platform/storage.js';
import { pushRecentZone, zoneDisplay, overrideSummary, updateFolderCorrections, ownZoneNote } from './correction-helpers.js';
import { captureCorrection, correctionRecord } from '../core/history.js';

const LOCAL_OPTION = { tz: null, label: 'Follows local time' };
const DRIFT_HINT = 'e.g. +20 min or −2 h';
const ZONE_PLACEHOLDER = 'Type a country, city or UTC+3';
const ZONE_LIST_HINT = 'Type to search, or pick from the list';
const ZONE_LABEL = 'Change camera time zone';
const DRIFT_LABEL = 'Change clock drift';

const el = (tag, props = {}) => Object.assign(document.createElement(tag), props);
const photosText = n => `${n} ${n === 1 ? 'photo' : 'photos'}`;

export function mountCorrectionPanel(root, state) {
  root.className = 'correction-panel';
  const title = el('div', { className: 'cp-title', textContent: 'Camera clock' });

  const zoneRow = el('div', { className: 'cp-row' });
  const zoneLbl = el('label', { textContent: 'Time zone', htmlFor: 'cp-zone' });
  const zoneWrap = el('div', { className: 'cp-zone-wrap' });
  const zoneInput = el('input', { id: 'cp-zone', type: 'text', autocomplete: 'off', spellcheck: false, placeholder: ZONE_PLACEHOLDER, title: 'Click to choose the time zone the camera clock was set to' });
  const list = el('ul', { className: 'cp-results', hidden: true });
  list.setAttribute('role', 'listbox');
  zoneWrap.append(zoneInput, list);
  zoneRow.append(zoneLbl, zoneWrap);

  const driftRow = el('div', { className: 'cp-row' });
  const driftLbl = el('label', { textContent: 'Clock drift', htmlFor: 'cp-drift' });
  const driftInput = el('input', { id: 'cp-drift', type: 'text', autocomplete: 'off' });
  const hint = el('span', { className: 'cp-hint' });
  driftRow.append(driftLbl, driftInput, hint);

  const selRow = el('div', { className: 'cp-row cp-sel' });
  const applyBtn = el('button', { type: 'button' });
  const clearBtn = el('button', { type: 'button', textContent: 'Revert to folder setting', title: 'Remove the selected photos\' own clock correction' });
  const summary = el('span', { className: 'cp-hint' });
  selRow.append(applyBtn, clearBtn, summary);

  const zoneNote = el('div', { className: 'cp-hint cp-note', hidden: true });

  root.append(title, zoneRow, zoneNote, driftRow, selRow);

  let options = [];
  let active = 0;

  const folderCorrection = () => {
    const s = state.get();
    return (s.folder && s.settings?.folderCorrections?.[s.folder]) || DEFAULT_CORRECTION;
  };
  // Corrections must not change while photos are being written (or undone/redone): a record
  // pushed mid-run would stop the run's own history record from moving.
  const locked = () => { const s = state.get(); return !s.folder || !!s.busy || !!s.tagging; };
  const selectedPhotos = () => {
    const s = state.get();
    return settled(s.photos).filter(p => s.selected.has(p.path));
  };

  // Snapshot of the correction state of `photos` (and the folder) for the undo record.
  const capture = photos => {
    const s = state.get();
    return captureCorrection(s.settings, s.folder, photos, s.prov);
  };
  // Pushes an undo record when something actually changed; returns the state patch.
  function record(label, before, photos) {
    const s = state.get();
    const r = correctionRecord(label, s.folder, before, capture(photos));
    if (!r || !s.history) return {};
    s.history.push(r);
    return { historyVersion: (s.historyVersion ?? 0) + 1 };
  }

  async function saveCorrection(c, recentZones, label) {
    if (locked()) return;
    const s = state.get();
    const before = capture([]);
    let settings = updateFolderCorrections(s.settings ?? {}, s.folder, c);
    if (recentZones) settings = { ...settings, recentZones };
    state.set({ settings });
    state.set(record(label, before, []));
    try {
      const patch = { folderCorrections: settings.folderCorrections };
      if (recentZones) patch.recentZones = recentZones;
      await saveSettings(patch);
    } catch (err) {
      state.set({ message: `Could not save clock correction: ${err?.message ?? err}` });
    }
  }

  function closeList() { list.hidden = true; options = []; }

  let items = [];
  let browsing = false;
  function renderList() {
    list.replaceChildren();
    if (browsing) {
      const hintLi = el('li', { className: 'cp-list-hint', textContent: ZONE_LIST_HINT });
      hintLi.setAttribute('role', 'presentation');
      hintLi.addEventListener('mousedown', e => e.preventDefault());
      list.appendChild(hintLi);
    }
    items = options.map((o, i) => {
      const li = el('li', { textContent: o.label, className: i === active ? 'active' : '' });
      li.setAttribute('role', 'option');
      li.addEventListener('mousedown', e => { e.preventDefault(); pick(o); });
      list.appendChild(li);
      return li;
    });
    list.hidden = options.length === 0;
  }

  function openList() {
    if (locked()) { closeList(); return; }
    const s = state.get();
    const query = zoneInput.value === zoneDisplay(folderCorrection().zone) ? '' : zoneInput.value;
    const recent = s.settings?.recentZones ?? [];
    browsing = !query.trim();
    options = [LOCAL_OPTION, ...(browsing ? browseZones(recent) : searchZones(query, recent))];
    active = 0;
    renderList();
  }

  function pick(o) {
    closeList();
    if (locked()) { zoneInput.value = zoneDisplay(folderCorrection().zone); zoneInput.blur(); return; }
    const s = state.get();
    const c = folderCorrection();
    if (o.tz) {
      saveCorrection({ ...c, zone: { mode: 'fixed', tz: o.tz } }, pushRecentZone(s.settings?.recentZones, o.tz), ZONE_LABEL);
    } else {
      saveCorrection({ ...c, zone: { mode: 'local' } }, undefined, ZONE_LABEL);
    }
    zoneInput.value = zoneDisplay(folderCorrection().zone);
    zoneInput.blur();
  }

  zoneInput.addEventListener('focus', () => { zoneInput.select(); openList(); });
  zoneInput.addEventListener('input', openList);
  zoneInput.addEventListener('blur', () => { closeList(); zoneInput.value = zoneDisplay(folderCorrection().zone); });
  zoneInput.addEventListener('keydown', e => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (list.hidden) { openList(); return; }
      active = (active + (e.key === 'ArrowDown' ? 1 : -1) + options.length) % options.length;
      renderList();
      items[active]?.scrollIntoView({ block: 'nearest' });
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (options[active]) pick(options[active]);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      closeList();
      zoneInput.value = zoneDisplay(folderCorrection().zone);
    }
  });

  function commitDrift() {
    if (locked()) { driftInput.value = formatDrift(folderCorrection().driftMin); return; }
    const min = parseDrift(driftInput.value);
    if (min === null) {
      hint.textContent = DRIFT_HINT;
      driftInput.value = formatDrift(folderCorrection().driftMin);
      return;
    }
    hint.textContent = '';
    driftInput.value = formatDrift(min);
    if (min !== folderCorrection().driftMin) saveCorrection({ ...folderCorrection(), driftMin: min }, undefined, DRIFT_LABEL);
  }
  driftInput.addEventListener('blur', commitDrift);
  driftInput.addEventListener('keydown', e => {
    if (e.key === 'Enter') { e.preventDefault(); commitDrift(); }
  });

  async function setOverrides(correction, label) {
    const s = state.get();
    if (s.busy || s.tagging) return;
    const photos = selectedPhotos();
    if (!photos.length) return;
    const before = capture(photos);
    for (const p of photos) s.prov.set(p, { correction: structuredClone(correction) });
    state.set({ prov: s.prov, ...record(label(photos.length), before, photos) });
    try {
      await saveProvenance(s.prov);
    } catch (err) {
      state.set({ message: `Could not save corrections: ${err?.message ?? err}` });
    }
  }
  // The values above become the selected photos' own correction, and the folder goes back to
  // the default, so the rest of the folder is unaffected. One undo step covers both.
  async function applyToSelected() {
    const s = state.get();
    if (s.busy || s.tagging || !s.folder) return;
    const photos = selectedPhotos();
    if (!photos.length) return;
    const c = folderCorrection();
    const correction = { zone: { ...c.zone }, driftMin: c.driftMin };
    const folderWasSet = JSON.stringify(c) !== JSON.stringify(DEFAULT_CORRECTION);
    const before = capture(photos);
    for (const p of photos) s.prov.set(p, { correction: structuredClone(correction) });
    const settings = updateFolderCorrections(s.settings ?? {}, s.folder, undefined);
    state.set({ prov: s.prov, settings });
    state.set({
      ...record(`Apply correction to ${photosText(photos.length)}`, before, photos),
      message: folderWasSet ? `Correction applied to ${photosText(photos.length)}; folder setting back to default` : null,
    });
    try {
      await saveProvenance(s.prov);
      await saveSettings({ folderCorrections: settings.folderCorrections });
    } catch (err) {
      state.set({ message: `Could not save corrections: ${err?.message ?? err}` });
    }
  }
  applyBtn.addEventListener('click', applyToSelected);
  clearBtn.addEventListener('click', () => setOverrides(undefined, n => `Revert ${photosText(n)} to folder setting`));

  let lastFolder = state.get().folder;
  function render(s) {
    const enabled = !!s.folder;
    const writing = !!s.busy || !!s.tagging;
    if (s.folder !== lastFolder) {
      lastFolder = s.folder;
      closeList();
      hint.textContent = '';
    }
    if (!enabled || writing) {
      closeList();
      if (document.activeElement === zoneInput || document.activeElement === driftInput) document.activeElement.blur();
    }
    for (const x of [zoneInput, driftInput]) x.disabled = !enabled || writing;
    const c = folderCorrection();
    if (document.activeElement !== zoneInput) zoneInput.value = zoneDisplay(c.zone);
    if (document.activeElement !== driftInput) driftInput.value = formatDrift(c.driftMin);
    const sel = enabled ? selectedPhotos() : [];
    selRow.hidden = sel.length === 0;
    const note = !enabled ? ''
      : sel.length ? ownZoneNote(sel, c.zone, 'selected') : ownZoneNote(settled(s.photos), c.zone, 'folder');
    zoneNote.textContent = note;
    zoneNote.hidden = !note;
    applyBtn.textContent = `Apply to the ${sel.length} selected only`;
    applyBtn.title = 'These photos keep this correction; the folder setting goes back to default';
    clearBtn.hidden = !sel.some(p => s.prov.get(p)?.correction);
    applyBtn.disabled = writing;
    clearBtn.disabled = writing;
    summary.textContent = sel.length ? overrideSummary(sel, s.prov).text : '';
  }
  state.subscribe(render);
  render(state.get());
}
