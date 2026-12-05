// Modal confirm built on <dialog>. Resolves the chosen id; Esc resolves 'cancel'.
export function confirmDialog({ message, choices }) {
  return new Promise(resolve => {
    const previous = document.activeElement;
    const dlg = document.createElement('dialog');
    dlg.className = 'confirm-dialog';
    const text = document.createElement('p');
    text.textContent = message;
    const row = document.createElement('div');
    row.className = 'confirm-choices';
    const buttons = choices.map(c => {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = c.label;
      if (c.default) b.classList.add('primary');
      b.addEventListener('click', () => finish(c.id));
      return b;
    });
    row.append(...buttons);
    dlg.append(text, row);

    let done = false;
    function finish(id) {
      if (done) return;
      done = true;
      dlg.close();
      dlg.remove();
      previous?.focus?.();
      resolve(id);
    }
    dlg.addEventListener('cancel', e => { e.preventDefault(); finish('cancel'); });
    dlg.addEventListener('keydown', e => {
      if (e.key === 'Tab') { // trap focus inside the dialog
        const i = buttons.indexOf(document.activeElement);
        const next = e.shiftKey ? (i <= 0 ? buttons.length - 1 : i - 1) : (i + 1) % buttons.length;
        e.preventDefault();
        buttons[next].focus();
      }
    });
    document.body.appendChild(dlg);
    dlg.showModal();
    buttons[Math.max(0, choices.findIndex(c => c.default))].focus();
  });
}
