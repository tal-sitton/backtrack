// Runs JSON.parse + parseTimeline off the main thread. No Tauri imports here.
import { parseTimeline } from '../core/timeline.js';

self.onmessage = (e) => {
  try {
    self.postMessage({ index: parseTimeline(JSON.parse(e.data)) });
  } catch (err) {
    self.postMessage({ error: err?.message ?? String(err) });
  }
};
