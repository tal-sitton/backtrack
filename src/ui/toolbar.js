import { selectionLabel, tagButtonLabel, TIMELINE_LOADING } from '../core/copy.js';

// Left: folder button + selection label. Right: action buttons. The status message and the
// failure list get their own full-width row under the toolbar, so they never collide with buttons.
// (later tasks append their own buttons to #toolbar-right).
export function createToolbar({ left, right, state, onPickFolder, onReplaceTimeline, onTag, onUndo, onRedo }) {
  const folderBtn = document.createElement('button');
  folderBtn.className = 'folder-btn';
  folderBtn.addEventListener('click', onPickFolder);
  const selLabel = document.createElement('span');
  selLabel.className = 'selection-label';
  const status = document.createElement('span');
  status.className = 'toolbar-status';
  const failures = document.createElement('details');
  failures.className = 'tag-failures';
  failures.hidden = true;
  left.append(folderBtn, selLabel);
  const statusRow = document.createElement('div');
  statusRow.id = 'status-row';
  statusRow.append(status, failures);
  left.closest('header').after(statusRow);

  const tagBtn = document.createElement('button');
  tagBtn.id = 'tag-btn';
  tagBtn.className = 'primary';
  const replaceBtn = document.createElement('button');
  replaceBtn.textContent = 'Replace Timeline…';
  replaceBtn.addEventListener('click', onReplaceTimeline);
  tagBtn.addEventListener('click', () => onTag?.());
  tagBtn.title = 'Find each photo\'s location in your Timeline by its capture time';
  const undoBtn = document.createElement('button');
  undoBtn.textContent = '↶ Undo';
  undoBtn.addEventListener('click', () => onUndo?.());
  const redoBtn = document.createElement('button');
  redoBtn.textContent = '↷ Redo';
  redoBtn.addEventListener('click', () => onRedo?.());
  right.append(undoBtn, redoBtn, replaceBtn, tagBtn);

  let shownFailures = null;
  function renderFailures(list) {
    if (list === shownFailures) return;
    shownFailures = list;
    failures.hidden = !list;
    failures.open = false;
    failures.replaceChildren();
    if (!list) return;
    const sum = document.createElement('summary');
    sum.textContent = 'Show errors';
    const ul = document.createElement('ul');
    for (const f of list) {
      const li = document.createElement('li');
      const name = document.createElement('span');
      name.className = 'failure-name';
      name.textContent = f.name;
      const why = document.createElement('span');
      why.className = 'failure-reason';
      why.textContent = f.error;
      li.append(name, why);
      ul.appendChild(li);
    }
    failures.append(sum, ul);
  }

  function render(s) {
    folderBtn.textContent = s.folder ?? 'Open folder…';
    folderBtn.title = s.folder ?? '';
    selLabel.textContent = s.folder ? selectionLabel(s.selected.size, s.photos.length) : '';
    status.textContent = s.message ?? '';
    status.title = s.message ?? '';
    status.hidden = !s.message;
    statusRow.hidden = !s.message && !s.tagFailures;
    renderFailures(s.tagFailures ?? null);
    tagBtn.textContent = tagButtonLabel(s.selected.size);
    folderBtn.disabled = !!s.tagging;
    replaceBtn.disabled = s.timelineLoading || !!s.tagging;
    tagBtn.disabled = s.selected.size === 0 || s.busy || !!s.tagging || !!s.timelineLoading;
    tagBtn.title = s.timelineLoading ? TIMELINE_LOADING : 'Find each photo\'s location in your Timeline by its capture time';
    const locked = !!s.busy || !!s.tagging;
    const nextUndo = s.history?.peekUndo();
    const nextRedo = s.history?.peekRedo();
    undoBtn.disabled = locked || !nextUndo;
    redoBtn.disabled = locked || !nextRedo;
    undoBtn.title = nextUndo ? `Undo: ${nextUndo.label}` : 'Nothing to undo';
    redoBtn.title = nextRedo ? `Redo: ${nextRedo.label}` : 'Nothing to redo';
  }
  state.subscribe(render);
  render(state.get());
  return { tagBtn };
}
