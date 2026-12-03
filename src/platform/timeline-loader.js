import { open } from '@tauri-apps/plugin-dialog';
import { readTextFile } from '@tauri-apps/plugin-fs';
import { saveSettings } from './storage.js';

// Reads the file here, parses in a worker so the UI stays responsive.
export async function loadTimeline(path) {
  const text = await readTextFile(path);
  const worker = new Worker(new URL('./timeline-worker.js', import.meta.url), { type: 'module' });
  try {
    return await new Promise((resolve, reject) => {
      worker.onmessage = (e) => (e.data.error ? reject(new Error(e.data.error)) : resolve(e.data.index));
      worker.onerror = (e) => reject(new Error(e.message || 'Timeline worker failed'));
      worker.postMessage(text);
    });
  } finally {
    worker.terminate();
  }
}

let loading = false;

// Loads path into state. A failure keeps any previously loaded Timeline and shows the error.
async function runLoad(state, path) {
  if (loading) return false;
  loading = true;
  state.set({ timelineLoading: true, timelineError: null });
  try {
    const timeline = await loadTimeline(path);
    state.set({ timeline, timelinePath: path, timelineLoading: false });
    return true;
  } catch (err) {
    state.set({ timelineLoading: false, timelineError: err?.message ?? String(err) });
    return false;
  } finally {
    loading = false;
  }
}

export async function loadSavedTimeline(state) {
  const path = state.get().timelinePath;
  if (path) await runLoad(state, path);
}

// Returns true when a new Timeline was loaded; false when cancelled, busy or failed.
export async function pickAndLoadTimeline(state) {
  if (loading) return false;
  const path = await open({
    multiple: false,
    filters: [{ name: 'Timeline export', extensions: ['json'] }],
  });
  if (typeof path !== 'string') return false;
  if (!(await runLoad(state, path))) return false;
  try {
    await saveSettings({ timelinePath: path });
    state.set({ settings: { ...state.get().settings, timelinePath: path } });
  } catch (err) {
    console.warn('Could not save Timeline path', err);
  }
  return true;
}
