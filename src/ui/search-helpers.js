// Pure helpers for the place-search panel.
import { setOnlyWithoutLabel } from '../core/copy.js';

export const SEARCHING = 'Searching…';
export const NO_RESULTS = 'No places found';
export const OFFLINE = 'Search needs an internet connection';

export const setChoices = (total, affected) => {
  const cancel = { id: 'cancel', label: 'Cancel' };
  if (total - affected === 0) return [{ id: 'all', label: 'Overwrite all', default: true }, cancel];
  return [
    { id: 'all', label: 'Overwrite all' },
    { id: 'without', label: setOnlyWithoutLabel(total - affected), default: true },
    cancel,
  ];
};

export const setProgressLabel = (done, total) => `Setting ${done} of ${total}…`;

const NETWORK = /failed to fetch|networkerror|network error|error sending request|connection|dns|lookup address|timed out|offline/i;

export function searchErrorMessage(err) {
  const text = err?.message ?? (err == null ? '' : String(err));
  if (!text) return 'Search failed';
  return NETWORK.test(text) ? OFFLINE : text;
}

// Tickets so a slow older response can be told apart from the newest one.
export function createLatest() {
  let n = 0;
  return { next: () => ++n, isCurrent: t => t === n };
}
