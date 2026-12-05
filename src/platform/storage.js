import { load } from '@tauri-apps/plugin-store';
import { Provenance } from '../core/provenance.js';

const SETTINGS_DEFAULTS = { lastFolder: null, timelinePath: null, recentZones: [], folderCorrections: {}, thumbSize: 160 };

let settingsStore;
let provStore;
const getSettingsStore = () => (settingsStore ??= load('settings.json', { autoSave: false, defaults: {} }));
const getProvStore = () => (provStore ??= load('provenance.json', { autoSave: false, defaults: {} }));

export async function loadSettings() {
  const store = await getSettingsStore();
  const out = { ...SETTINGS_DEFAULTS };
  for (const key of Object.keys(SETTINGS_DEFAULTS)) {
    const v = await store.get(key);
    if (v !== undefined && v !== null) out[key] = v;
  }
  return out;
}

export async function saveSettings(patch) {
  const store = await getSettingsStore();
  for (const [k, v] of Object.entries(patch)) await store.set(k, v);
  await store.save();
}

export async function loadProvenance() {
  const store = await getProvStore();
  return new Provenance((await store.get('entries')) ?? {});
}

export async function saveProvenance(prov) {
  const store = await getProvStore();
  await store.set('entries', prov.toJSON());
  await store.save();
}
