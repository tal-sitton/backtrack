import { timelineRangeOf } from '../core/timeline.js';
import { timelineRangeLabel } from '../core/copy.js';

// Shows load state in #banner. The "Replace Timeline…" toolbar button handles replacing
// once a Timeline is loaded, so the button here only appears when none is.
export function createTimelineBanner({ container, state, onPick }) {
  function render(s) {
    container.replaceChildren();
    const text = document.createElement('span');
    let withButton = false;
    if (s.timelineLoading) {
      text.textContent = 'Loading Timeline…';
    } else if (s.timelineError) {
      text.textContent = s.timelineError;
      withButton = true;
    } else if (s.timeline) {
      const range = timelineRangeOf(s.timeline);
      text.textContent = range ? timelineRangeLabel(range) : 'Timeline: no locations found';
    } else if (s.settingsLoaded && !s.timelinePath) {
      text.textContent = 'Load your Timeline export (Timeline.json)';
      withButton = true;
    } else {
      return;
    }
    container.className = s.timelineError ? 'banner-error' : '';
    container.appendChild(text);
    if (withButton) {
      const btn = document.createElement('button');
      btn.textContent = 'Load Timeline…';
      btn.addEventListener('click', onPick);
      container.appendChild(btn);
    }
  }
  state.subscribe(render);
  render(state.get());
}
