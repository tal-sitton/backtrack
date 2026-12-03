import { settled } from '../core/progressive.js';
import { confirmDialog } from './dialog.js';
import { withWriteLock, runWrites } from './run-writes.js';
import { setChoices, setProgressLabel, searchErrorMessage, createLatest, SEARCHING, NO_RESULTS } from './search-helpers.js';
import { searchPlace } from '../platform/nominatim.js';
import { needsSetConfirmation, planBulkSet } from '../core/plan.js';
import { confirmMessage, setButtonLabel, setDone } from '../core/copy.js';

const el = (tag, props = {}) => Object.assign(document.createElement(tag), props);

export function mountSearchPanel(root, state, map) {
  root.className = 'search-panel';
  const wrap = el('div', { className: 'sp-wrap' });
  const input = el('input', { type: 'text', placeholder: 'Search for a place, then press Enter', autocomplete: 'off', spellcheck: false });
  input.setAttribute('aria-label', 'Search for a place');
  const clearBtn = el('button', { type: 'button', textContent: '×', title: 'Clear search', hidden: true, className: 'sp-clear' });
  const list = el('ul', { className: 'sp-results', hidden: true });
  list.setAttribute('role', 'listbox');
  wrap.append(input, clearBtn, list);
  const status = el('div', { className: 'sp-status', hidden: true });
  const setBtn = el('button', { type: 'button', className: 'sp-set', hidden: true });
  const setHint = el('div', { className: 'sp-hint', hidden: true, textContent: 'Places the selected photos here by hand, instead of using the Timeline.' });
  root.append(wrap, status, setBtn, setHint);

  const latest = createLatest();
  let results = [];
  let active = 0;
  let picked = null;
  let running = false;

  const setStatus = text => { status.textContent = text ?? ''; status.hidden = !text; };
  const closeList = () => { list.hidden = true; };

  function renderList() {
    list.replaceChildren();
    results.forEach((r, i) => {
      const li = el('li', { className: i === active ? 'active' : '' });
      li.setAttribute('role', 'option');
      li.append(el('span', { className: 'sp-name', textContent: r.name }), el('span', { className: 'sp-sub', textContent: r.displayName }));
      li.addEventListener('mousedown', e => { e.preventDefault(); pick(r); });
      list.appendChild(li);
    });
    list.hidden = results.length === 0;
  }

  function updateButton() {
    setBtn.hidden = !picked;
    setHint.hidden = !picked;
    if (!picked) return;
    const s = state.get();
    setBtn.textContent = setButtonLabel(s.selected.size, picked.name);
    setBtn.disabled = s.selected.size === 0 || !!s.busy || !!s.tagging;
  }

  function pick(r) {
    picked = r;
    results = [];
    closeList();
    setStatus('');
    input.value = r.name;
    clearBtn.hidden = false;
    map.showSearchResult({ lat: r.lat, lon: r.lon, name: r.name });
    updateButton();
  }

  function clearAll() {
    latest.next(); // drop any search still in flight
    picked = null;
    results = [];
    input.value = '';
    clearBtn.hidden = true;
    closeList();
    setStatus('');
    map.clearSearchResult();
    updateButton();
  }

  async function search() {
    const q = input.value.trim();
    if (!q) return;
    const ticket = latest.next();
    results = [];
    closeList();
    setStatus(SEARCHING);
    try {
      const found = await searchPlace(q);
      if (!latest.isCurrent(ticket)) return;
      results = found;
      active = 0;
      setStatus(found.length ? '' : NO_RESULTS);
      renderList();
    } catch (err) {
      if (!latest.isCurrent(ticket)) return;
      setStatus(searchErrorMessage(err));
    }
  }

  input.addEventListener('input', () => {
    clearBtn.hidden = !input.value;
    if (!input.value.trim()) clearAll();
  });
  input.addEventListener('keydown', e => {
    if (e.key === 'Enter') {
      e.preventDefault();
      if (!list.hidden && results[active]) pick(results[active]); else search();
    } else if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && results.length) {
      e.preventDefault();
      if (list.hidden) { renderList(); return; }
      active = (active + (e.key === 'ArrowDown' ? 1 : -1) + results.length) % results.length;
      renderList();
      list.children[active]?.scrollIntoView({ block: 'nearest' });
    } else if (e.key === 'Escape' && !list.hidden) {
      e.preventDefault();
      e.stopPropagation();
      closeList();
    }
  });
  input.addEventListener('blur', closeList);
  clearBtn.addEventListener('click', clearAll);

  function runSet() {
    if (running || !picked) return;
    const place = picked;
    const { photos, selected, folder } = state.get();
    const chosen = settled(photos).filter(p => selected.has(p.path));
    if (!chosen.length) return;
    running = true;
    return withWriteLock(state, () => bulkSet(place, chosen, folder)).finally(() => { running = false; });
  }

  async function bulkSet(place, chosen, folder) {
    let choice = 'all';
    const affected = needsSetConfirmation(chosen);
    if (affected.length) {
      choice = await confirmDialog({ message: confirmMessage(affected.length, chosen.length), choices: setChoices(chosen.length, affected.length) });
      if (choice === 'cancel') return;
    }
    const ops = planBulkSet(chosen, { lat: place.lat, lon: place.lon }, choice);
    if (!ops.length) { state.set({ message: 'Nothing to set', tagFailures: null }); return; }
    const run = await runWrites(state, {
      ops, folder, progressLabel: setProgressLabel, stoppedPrefix: 'Setting stopped',
      historyLabel: setButtonLabel(chosen.length, place.name),
      summarize: (result, provError) => setDone(result.done) + (provError ? ' (could not save tag history)' : ''),
    });
    // Done with this place: clear the search (unless the user already picked another one).
    if (run?.started && run.result.done > 0 && picked === place) clearAll();
  }

  setBtn.addEventListener('click', runSet);
  let last = {};
  state.subscribe(s => {
    if (['selected', 'busy', 'tagging'].every(k => last[k] === s[k])) return;
    last = { selected: s.selected, busy: s.busy, tagging: s.tagging };
    updateButton();
  });
  updateButton();
}
