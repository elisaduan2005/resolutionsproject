// Keep the status readable by assistive technology while the placeholders render.
export function loading(target, text) {
  const placeholder = document.createElement('span');
  placeholder.className = 'loading-lines';
  const label = document.createElement('span');
  label.className = 'sr-only';
  label.textContent = text;
  placeholder.append(label);
  target.replaceChildren(placeholder);
}

export function notify(text, undo) {
  const region = document.getElementById('notices');
  const note = document.createElement('div');
  note.className = 'notice';
  note.append(text);
  const timer = setTimeout(() => note.remove(), undo ? 12000 : 3000);
  if (undo) {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = 'Undo';
    button.onclick = async () => {
      clearTimeout(timer);
      button.disabled = true;
      try {
        await undo();
        if (note.isConnected) notify('Resolution restored.');
      } catch (error) {
        if (note.isConnected) notify(error.message);
      } finally {
        note.remove();
      }
    };
    note.append(button);
  }
  region.append(note);
}

export function ask(message, action) {
  const dialog = document.getElementById('decision');
  if (dialog.open) return Promise.resolve(false);
  const safe = /^(Continue|Share|Sign out)/.test(action);
  const leaving = /^(Leave|Remove)/.test(action);
  dialog.classList.toggle('destructive', !safe);
  const icon = action === 'Sign out' ? 'M10 4H4v16h6m-1-8h12m-5-5 5 5-5 5' : safe
    ? 'M12 3 3 7v5q0 6 9 10 9-4 9-10V7ZM12 9v4m0 3h.01'
    : leaving ? 'M10 4H4v16h6m-1-8h12m-5-5 5 5-5 5'
    : 'M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7m4-7v7';
  dialog.querySelector('path').setAttribute('d', icon);
  dialog.querySelector('h2').textContent = action === 'Continue' ? 'Delete your account?' : action + '?';
  dialog.querySelector('p').textContent = message;
  const accept = dialog.querySelector('[value="yes"]');
  accept.textContent = action === 'Delete from profile' ? 'Delete' : action;
  accept.className = 'button ' + (safe ? 'primary' : 'danger');
  dialog.returnValue = '';
  return new Promise(resolve => {
    dialog.addEventListener('close', () => resolve(dialog.returnValue === 'yes'), { once:true });
    dialog.showModal();
  });
}

// Keep native constraint checks while presenting errors inline.
document.addEventListener('invalid', event => {
  event.preventDefault();
  const field = event.target;
  if (field !== field.form?.querySelector(':invalid')) return;
  document.getElementById('field-error')?.remove();
  const error = document.createElement('p');
  error.id = 'field-error';
  error.role = 'alert';
  error.textContent = field.validationMessage;
  (field.closest('label') || field).after(error);
  field.focus();
  const clear = () => error.remove();
  field.addEventListener('input', clear, { once:true });
  field.closest('dialog')?.addEventListener('close', clear, { once:true });
}, true);
