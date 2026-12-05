import { describe, it, expect, vi } from 'vitest';
import { createState } from '../../src/ui/state.js';
import { TIMELINE_LOADING } from '../../src/core/copy.js';

const pick = vi.fn(async () => false);
vi.mock('../../src/platform/timeline-loader.js', () => ({ pickAndLoadTimeline: (...a) => pick(...a) }));
vi.mock('../../src/platform/exiftool-tauri.js', () => ({ getExifTool: async () => { throw new Error('not in tests'); } }));
vi.mock('../../src/platform/photos.js', () => ({ statFile: async () => ({ size: 1, mtimeMs: 1 }) }));
vi.mock('../../src/platform/storage.js', () => ({ saveProvenance: async () => {} }));
vi.mock('../../src/ui/dialog.js', () => ({ confirmDialog: async () => 'cancel' }));

const { runTag } = await import('../../src/ui/tag-flow.js');

describe('runTag while the saved Timeline is loading', () => {
  it('says so instead of silently doing nothing, and does not open the picker', async () => {
    const state = createState({
      photos: [{ path: 'D:/f/a.jpg', name: 'a.jpg' }], selected: new Set(['D:/f/a.jpg']),
      timeline: null, timelineLoading: true, busy: false, tagging: false, message: null,
    });
    await runTag(state);
    expect(state.get().message).toBe(TIMELINE_LOADING);
    expect(pick).not.toHaveBeenCalled();
    expect(state.get().tagging).toBe(false);
  });
});
