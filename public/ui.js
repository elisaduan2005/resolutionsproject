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
