import { open } from '@tauri-apps/plugin-dialog';
import { exists } from '@tauri-apps/plugin-fs';
import { createState } from './ui/state.js';
import { createToolbar } from './ui/toolbar.js';
import { createGallery } from './ui/gallery.js';
import { createTimelineBanner } from './ui/timeline-banner.js';
import { loadSavedTimeline, pickAndLoadTimeline } from './platform/timeline-loader.js';
import { listPhotos } from './platform/photos.js';
import { loadSettings, saveSettings, loadProvenance } from './platform/storage.js';
import { createBatcher, hasUnfinished } from './core/progressive.js';
import { Provenance } from './core/provenance.js';
import { runTag } from './ui/tag-flow.js';
import { closeExifToolOnWindowClose } from './platform/exiftool-tauri.js';
import { mountMap } from './ui/map.js';
import { mountSearchPanel } from './ui/search-panel.js';
import { mountCorrectionPanel } from './ui/correction-panel.js';
import { createHistory } from './core/history.js';
import { restore, installUndoShortcuts } from './ui/undo-flow.js';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { isPageZoomKey } from './ui/shortcut-key.js';

// WebView2 pinch zoom is on so a touchpad pinch reaches the page as ctrl+wheel (with it off,
// the gesture is dropped entirely). The page itself must never zoom: the map and gallery
// handle ctrl+wheel themselves, and everything else just swallows it. Same for Ctrl+=/-/0.
window.addEventListener('wheel', e => { if (e.ctrlKey) e.preventDefault(); }, { capture: true, passive: false });
window.addEventListener('keydown', e => { if (isPageZoomKey(e)) e.preventDefault(); }, { capture: true });

const state = createState({
  folder: null,
  photos: [],
  selected: new Set(),
  anchor: null,
  timeline: null,
  timelinePath: null,
  timelineLoading: false,
  timelineError: null,
  settingsLoaded: false,
  prov: new Provenance(),
  settings: {},
  busy: false,
  progress: null,
  loadId: 0,
  message: null,
  tagFailures: null,
  tagging: false,
  history: createHistory(), // undo/redo for the current folder and session only
  historyVersion: 0,
});

// A different folder (or none) starts with an empty history.
const historyFor = folder =>
  (folder === state.get().folder ? {} : { history: createHistory(), historyVersion: state.get().historyVersion + 1 });

function revokeThumbs(photos) {
  for (const p of photos) if (p.thumbUrl) URL.revokeObjectURL(p.thumbUrl);
}

let openSeq = 0;
const BATCH_MS = 100;

async function openFolder(folder) {
  if (state.get().tagging) return; // a tag run owns the current photos
  const seq = ++openSeq;
  const stale = () => seq !== openSeq;
  let list = [];
  let total = 0;
  let done = 0;
  // At most one state update per 100 ms while photos fill in.
  const batcher = createBatcher(() => {
    if (!stale()) state.set({ photos: [...list], progress: { done, total } });
  }, BATCH_MS);
  state.set({ busy: true, message: null, progress: { opening: true } });
  let photos;
  try {
    photos = await listPhotos(folder, {
      shouldStop: stale,
      onListed: placeholders => {
        if (stale()) return;
        revokeThumbs(state.get().photos);
        list = placeholders;
        total = placeholders.length;
        state.set({ ...historyFor(folder), folder, photos: [...list], selected: new Set(), anchor: null, loadId: seq, progress: { done: 0, total } });
      },
      onPhoto: () => batcher.request(),
      onProgress: d => { done = d; },
    });
  } catch (err) {
    batcher.cancel();
    if (!stale()) {
      // Never leave half-read placeholders behind with busy cleared.
      const cleared = hasUnfinished(state.get().photos);
      if (cleared) revokeThumbs(state.get().photos);
      state.set({
        busy: false, progress: null, message: `Could not open folder: ${err?.message ?? err}`,
        ...(cleared ? { ...historyFor(null), photos: [], folder: null, selected: new Set(), anchor: null, loadId: seq } : {}),
      });
    }
    return;
  }
  batcher.cancel();
  if (stale()) return; // the newer open replaced (and revoked) these photos
  state.set({ photos, busy: false, progress: null, message: null });
  try {
    await saveSettings({ lastFolder: folder });
    state.set({ settings: { ...state.get().settings, lastFolder: folder } });
  } catch (err) {
    console.warn('Could not save last folder', err);
  }
}

async function pickFolder() {
  const dir = await open({ directory: true, multiple: false });
  if (typeof dir === 'string') await openFolder(dir);
}

createToolbar({
  left: document.getElementById('toolbar-left'),
  right: document.getElementById('toolbar-right'),
  state,
  onPickFolder: pickFolder,
  onReplaceTimeline: () => pickAndLoadTimeline(state),
  onTag: () => runTag(state),
  onUndo: () => restore(state, 'undo'),
  onRedo: () => restore(state, 'redo'),
});
installUndoShortcuts(state);
createTimelineBanner({
  container: document.getElementById('banner'),
  state,
  onPick: () => pickAndLoadTimeline(state),
});
closeExifToolOnWindowClose();
createGallery({ container: document.getElementById('gallery'), state });
const map = mountMap(document.getElementById('map-pane'), state);
mountSearchPanel(document.getElementById('search-pane'), state, map);
mountCorrectionPanel(document.getElementById('correction-pane'), state);

// The window starts hidden (tauri.conf.json); show it once the UI has painted.
requestAnimationFrame(() => setTimeout(() => getCurrentWindow().show().catch(() => {}), 0));

(async () => {
  try {
    const [settings, prov] = await Promise.all([loadSettings(), loadProvenance()]);
    state.set({ settings, prov, timelinePath: settings.timelinePath, settingsLoaded: true });
    loadSavedTimeline(state); // runs in the background; the folder opens meanwhile
    if (settings.lastFolder && await exists(settings.lastFolder).catch(() => false)) {
      await openFolder(settings.lastFolder);
    }
  } catch (err) {
    state.set({ settingsLoaded: true, message: `Could not load settings: ${err?.message ?? err}` });
  }
})();
