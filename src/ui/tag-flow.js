import { settled } from '../core/progressive.js';
import { confirmDialog } from './dialog.js';
import { tagChoices, progressLabel, summaryCounts } from './tag-helpers.js';
import { pickAndLoadTimeline } from '../platform/timeline-loader.js';
import { withWriteLock, runWrites } from './run-writes.js';
import { makeLocator, needsTagConfirmation, planTag } from '../core/plan.js';
import { confirmMessage, tagSummary, tagButtonLabel, TIMELINE_LOADING } from '../core/copy.js';
import { DEFAULT_CORRECTION } from '../core/correction.js';

export const runTag = state => withWriteLock(state, () => tag(state));

async function tag(state) {
  // The saved Timeline loads in the background at startup; picking another one now would be refused.
  if (state.get().timelineLoading) { state.set({ message: TIMELINE_LOADING }); return; }
  if (!state.get().timeline && !(await pickAndLoadTimeline(state))) return;
  const { photos, selected, prov, folder, settings, timeline } = state.get();
  const chosen = settled(photos).filter(p => selected.has(p.path));
  if (!chosen.length) return;

  let choice = 'all';
  const affected = needsTagConfirmation(chosen, prov);
  if (affected.length) {
    choice = await confirmDialog({ message: confirmMessage(affected.length, chosen.length), choices: tagChoices() });
    if (choice === 'cancel') return;
  }
  const correction = settings?.folderCorrections?.[folder] ?? DEFAULT_CORRECTION;
  const { ops, counts } = planTag(chosen, { prov, locate: makeLocator(timeline, correction, prov), choice });

  await runWrites(state, {
    ops, folder, progressLabel, stoppedPrefix: 'Tagging stopped', historyLabel: tagButtonLabel(chosen.length),
    summarize: (result, provError) =>
      tagSummary(summaryCounts(counts, ops, result.failed)) + (provError ? ' (could not save tag history)' : ''),
  });
}
