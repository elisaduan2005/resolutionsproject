import { dateKey, weekFor } from './schedule.js';

export async function compressPhoto(file) {
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 15_000_000) {
    throw new Error('Choose a JPEG, PNG, or WebP photo under 15 MB.');
  }
  const image = await createImageBitmap(file);
  try {
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d', { alpha: false });
    for (const maxSide of [1200, 900, 640]) {
      const scale = Math.min(1, maxSide / Math.max(image.width, image.height));
      canvas.width = Math.max(1, Math.round(image.width * scale));
      canvas.height = Math.max(1, Math.round(image.height * scale));
      context.fillStyle = '#fff';
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      const encoded = canvas.toDataURL('image/jpeg', 0.78);
      const prefix = 'data:image/jpeg;base64,';
      if (encoded.startsWith(prefix) && encoded.length <= prefix.length + 230_000) {
        return encoded.slice(prefix.length);
      }
    }
    throw new Error('This photo is too large to send.');
  } finally {
    image.close();
  }
}

export function createFriendMessages({ api, get, accountHeader, showNotifications }) {
  const tabIcon = get('tab-icon');
  const pageTitle = document.title;
  const section = get('friend-messages');
  const list = get('friend-message-list');
  const scroll = get('friend-message-scroll');
  const earlier = get('friend-load-messages');
  const clear = get('friend-clear-messages');
  const status = get('friend-message-status');
  const form = get('friend-message-form');
  const draft = get('friend-message-body');
  const flag = get('friend-message-flag');
  const photoInput = get('friend-message-photo');
  const photoChoose = get('friend-message-photo-choose');
  const photoName = get('friend-message-photo-name');
  const photoRemove = get('friend-message-photo-remove');
  let attachment;
  let preparingPhoto;
  const send = form.querySelector('[type="submit"]');
  const editDialog = get('friend-message-edit-dialog');
  const editForm = get('friend-message-edit-form');
  const editBody = get('friend-message-edit-body');
  const editError = get('friend-message-edit-error');
  const editSave = get('friend-message-edit-save');
  let editing;
  const timestamp = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });
  let friend;
  const drafts = new Map();
  let active = false;
  let entries = [];
  let hasEarlier = false;
  let request;
  let sending = false;
  let draftKey;
  let account = '';
  let badgeRequest;
  let readThrough = new Map();

  function drawBadge(result = {}) {
    const alerts = [
      result.unread && 'Unread message',
      result.resolutions?.length && 'New challenge invitation',
      result.requests?.length && 'New friend request',
    ].filter(Boolean);
    const icon = alerts.length ? '/favicon-unread.png' : '/favicon.png';
    if (tabIcon.getAttribute('href') !== icon) tabIcon.href = icon;
    const title = document.querySelector('.header-actions a[aria-current="page"]')?.title || pageTitle;
    document.title = [...alerts, title].join(' · ');
  }

  async function refreshBadge() {
    if (!account || badgeRequest) return;
    const key = Symbol();
    badgeRequest = key;
    try {
      const result = await api('friends/unread-messages?week=' + dateKey(weekFor(new Date())), undefined, accountHeader());
      if (badgeRequest === key) {
        drawBadge(result);
        showNotifications(account, result);
      }
    } catch (error) {
      if (badgeRequest === key && error.status === 401) {
        drawBadge();
        showNotifications('', {});
      }
    } finally {
      if (badgeRequest === key) badgeRequest = undefined;
    }
  }

  function setAccount(email) {
    if (email === account) return;
    drafts.clear();
    draft.value = '';
    account = email;
    badgeRequest = undefined;
    readThrough = new Map();
    drawBadge();
    showNotifications(account, {});
    void refreshBadge();
  }

  async function markRead() {
    if (!active || !friend || document.hidden) return;
    const sender = friend.id;
    const through = entries.findLast(entry => !entry.own)?.id;
    const reads = readThrough;
    const previous = reads.get(sender) || 0;
    if (!through || through <= previous) return;
    reads.set(sender, through);
    try {
      await api('friends/read-messages', { friend: sender, through }, accountHeader());
      if (reads !== readThrough) return;
      badgeRequest = undefined;
      void refreshBadge();
    } catch {
      if (reads.get(sender) === through) reads.set(sender, previous);
    }
  }

  function flagDraft(message = '') {
    flag.textContent = message;
    if (message) draft.setAttribute('aria-invalid', 'true');
    else draft.removeAttribute('aria-invalid');
  }

  function element(tag, text) {
    const node = document.createElement(tag);
    node.textContent = text;
    return node;
  }

  function actionIcon(label, path) {
    const button = element('button', '');
    button.title = label;
    button.setAttribute('aria-label', label);
    button.innerHTML = `<svg width="16" height="16" viewBox="0 0 24 24" stroke="currentColor" fill="none"
      stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8" aria-hidden="true"><path d="${path}"/></svg>`;
    return button;
  }

  function draw() {
    list.replaceChildren(...entries.map(entry => {
      const item = element('li', '');
      item.classList.toggle('own', Boolean(entry.own));
      const time = new Date(entry.sentAt);
      const info = element('small', (entry.own ? 'You' : '@' + (entry.username || friend.username)) + ' · ');
      const date = element('time', timestamp.format(time));
      date.dateTime = time.toISOString();
      info.append(date);
      if (entry.edited) info.append(' · Edited');
      item.append(info);
      if (entry.hasPhoto) {
        const link = element('a', '');
        link.href = '/api/friends/message-photo?id=' + entry.id + (friend.id < 0 ? '&group=1' : '');
        link.target = '_blank';
        link.rel = 'noopener';
        const photo = element('img', '');
        photo.className = 'friend-message-photo';
        photo.src = link.href;
        photo.alt = 'Open attached photo';
        photo.loading = 'lazy';
        link.append(photo);
        item.append(link);
      }
      if (entry.body) item.append(element('p', entry.body));
      if (entry.own) {
        const actions = element('div', '');
        actions.className = 'friend-message-actions';
        const edit = actionIcon('Edit message', 'M4 16 17 3l4 4L8 20l-5 1z M14 6l4 4');
        edit.type = 'button';
        edit.onclick = () => {
          if (sending) return;
          editing = entry.id;
          editBody.value = entry.body;
          editError.textContent = '';
          editDialog.showModal();
        };
        const remove = actionIcon('Delete message', 'M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7m4-7v7');
        remove.type = 'button';
        remove.onclick = () => {
          if (!sending && window.confirm('Delete this message for everyone?')) {
            void changeMessage(entry.id);
          }
        };
        actions.append(edit, remove);
        item.append(actions);
      }
      return item;
    }));
    earlier.hidden = !hasEarlier;
    clear.hidden = !entries.length;
    scroll.hidden = !entries.length;
    status.textContent = entries.length ? '' : 'Send a message to start the conversation.';
  }

  function receive(result, before, replace = false) {
    const initial = !entries.length;
    const height = scroll.scrollHeight;
    const nearBottom = height - scroll.clientHeight - scroll.scrollTop < 48;
    const existing = new Map(entries.filter(entry => entry.id > (result.clearedThrough ?? 0)).map(entry => [entry.id, entry]));
    const cleared = existing.size < entries.length;
    const overlap = result.messages.some(entry => existing.has(entry.id));
    if (replace) existing.clear();
    const previous = entries;
    for (const entry of result.messages) existing.set(entry.id, entry);
    entries = [...existing.values()].sort((a, b) => a.id - b.id);
    if (replace || before || initial || !overlap || cleared) hasEarlier = result.hasEarlier;
    const updated = previous.length !== entries.length || entries.some((entry, index) =>
      entry.id !== previous[index].id || entry.body !== previous[index].body || entry.edited !== previous[index].edited);
    if (initial || updated || before) {
      draw();
      if (before) scroll.scrollTop += scroll.scrollHeight - height;
      else if (nearBottom || sending) scroll.scrollTop = scroll.scrollHeight;
    } else if (!entries.length) status.textContent = 'Send a message to start the conversation.';
    if (!before && (nearBottom || initial || sending)) void markRead();
  }

  async function refresh(before) {
    if (!friend || !active || request || sending || document.hidden) return;
    const key = Symbol();
    request = key;
    earlier.disabled = true;
    const query = new URLSearchParams({ friend: friend.id });
    if (before) query.set('before', before);
    try {
      const result = await api('friends/messages?' + query, undefined, accountHeader());
      if (request !== key) return;
      const oldest = entries[0]?.id;
      let first = result.messages[0]?.id;
      while (!before && oldest && result.hasEarlier && first > oldest) {
        query.set('before', first);
        const page = await api('friends/messages?' + query, undefined, accountHeader());
        if (request !== key) return;
        result.messages = [...page.messages, ...result.messages];
        result.hasEarlier = page.hasEarlier;
        result.clearedThrough = Math.max(result.clearedThrough, page.clearedThrough);
        first = page.messages[0]?.id;
      }
      result.messages = result.messages.filter(entry => entry.id > result.clearedThrough);
      receive(result, before, !before);
    } catch (error) {
      if (request !== key) return;
      if (error.status === 401 || error.status === 404) {
        entries = [];
        hasEarlier = false;
        draw();
      }
      status.textContent = error.message;
    } finally {
      if (request === key) {
        request = undefined;
        earlier.disabled = false;
      }
    }
  }

  function show(selected, visible) {
    const changed = selected?.id !== friend?.id;
    const opening = visible && !active;
    const renamed = friend?.username !== selected?.username;
    if (changed && friend && !sending) {
      if (draft.value) drafts.set(friend.id, draft.value);
      else drafts.delete(friend.id);
    }
    active = visible;
    friend = selected;
    section.hidden = !active || !friend;
    if (!friend || changed) {
      request = undefined;
      if (editDialog.open) editDialog.close();
      entries = [];
      hasEarlier = false;
      sending = false;
      draftKey = undefined;
      draft.value = drafts.get(friend?.id) || '';
      drafts.delete(friend?.id);
      resetPhoto();
      flagDraft();
      photoRemove.disabled = photoChoose.disabled = editSave.disabled = send.disabled = earlier.disabled = false;
      clear.disabled = false;
      draw();
      status.textContent = friend ? 'Loading messages…' : '';
    } else if (renamed) draw();
    if (opening || changed) void refresh();
  }

  scroll.addEventListener('scroll', () => {
    if (scroll.scrollHeight - scroll.clientHeight - scroll.scrollTop < 48) void markRead();
  });
  draft.addEventListener('keydown', event => {
    if (event.key !== 'Enter' || event.shiftKey || event.isComposing || event.keyCode === 229) return;
    event.preventDefault();
    if (!event.repeat && (draft.value.trim() || attachment) && !send.disabled) form.requestSubmit(send);
  });
  draft.oninput = () => {
    draftKey = undefined;
    flagDraft();
  };
  function resetPhoto() {
    preparingPhoto = undefined;
    attachment = undefined;
    photoInput.value = '';
    photoName.textContent = '';
    photoRemove.hidden = true;
    draftKey = undefined;
  }


  photoChoose.onclick = () => photoInput.click();
  photoRemove.onclick = () => {
    if (sending) return;
    resetPhoto();
    send.disabled = false;
    photoChoose.focus();
  };
  photoInput.onchange = async () => {
    const file = photoInput.files[0];
    if (!file || sending) return;
    resetPhoto();
    const key = Symbol();
    preparingPhoto = key;
    send.disabled = true;
    photoName.textContent = 'Preparing photo…';
    try {
      const photo = await compressPhoto(file);
      if (preparingPhoto !== key) return;
      attachment = photo;
      photoName.textContent = file.name;
      photoRemove.hidden = false;
    } catch (error) {
      if (preparingPhoto === key) {
        photoName.textContent = error instanceof DOMException ? 'This photo could not be opened.' : error.message;
      }
    } finally {
      if (preparingPhoto === key) {
        preparingPhoto = undefined;
        send.disabled = sending;
      }
    }
  };

  form.onsubmit = async event => {
    event.preventDefault();
    const body = draft.value.trim();
    if ((!body && !attachment) || !friend || sending || preparingPhoto) return;
    const key = Symbol();
    request = key;
    sending = true;
    photoChoose.disabled = photoRemove.disabled = send.disabled = earlier.disabled = clear.disabled = true;
    status.textContent = '';
    flagDraft();
    draftKey ??= crypto.randomUUID();
    const messageKey = draftKey;
    try {
      const result = await api('friends/messages', { friend: friend.id, body, photo: attachment, key: messageKey }, accountHeader());
      if (request !== key) return;
      if (draftKey === messageKey) draft.value = '';
      resetPhoto();
      receive(result);
    } catch (error) {
      if (request !== key) return;
      if (error.code === 'message_flagged') {
        if (draftKey === messageKey) {
          flagDraft(error.message);
          draft.focus();
        }
      } else status.textContent = error.message;
    } finally {
      if (request === key) {
        request = undefined;
        sending = false;
        photoChoose.disabled = photoRemove.disabled = send.disabled = earlier.disabled = clear.disabled = false;
      }
    }
  };
  async function changeMessage(id, body) {
    if (!friend || sending) return;
    const deleting = body === undefined;
    const key = Symbol();
    request = key;
    sending = true;
    editSave.disabled = send.disabled = earlier.disabled = clear.disabled = true;
    status.textContent = editError.textContent = '';
    try {
      const action = deleting ? 'delete-message' : 'edit-message';
      const changed = await api('friends/' + action, { friend: friend.id, id, body }, accountHeader());
      if (request !== key) return;
      if (deleting) entries = entries.filter(entry => entry.id !== id);
      else entries = entries.map(entry => entry.id === id ? { ...entry, ...changed } : entry);
      if (editDialog.open) editDialog.close();
      draw();
      draft.focus();
    } catch (error) {
      if (request !== key) return;
      (editDialog.open ? editError : status).textContent = error.message;
    } finally {
      if (request === key) {
        request = undefined;
        sending = false;
        editSave.disabled = earlier.disabled = clear.disabled = false;
        send.disabled = Boolean(preparingPhoto);
        if (!entries.length) void refresh();
      }
    }
  }

  editForm.onsubmit = event => {
    if (event.submitter?.value === 'cancel') {
      if (sending) event.preventDefault();
      return;
    }
    event.preventDefault();
    void changeMessage(editing, editBody.value.trim());
  };
  editDialog.addEventListener('cancel', event => {
    if (sending) event.preventDefault();
  });
  editBody.oninput = () => { editError.textContent = ''; };

  clear.onclick = async () => {
    if (!friend || sending || !entries.length ||
        !window.confirm('Clear your history with ' + (friend.name || '@' + friend.username) + '? Other people keep their copies.')) return;
    const key = Symbol();
    request = key;
    sending = true;
    send.disabled = earlier.disabled = clear.disabled = true;
    try {
      const result = await api('friends/clear-messages', { friend: friend.id }, accountHeader());
      if (request !== key) return;
      receive(result, undefined, true);
      status.textContent = 'Chat history cleared.';
      draft.focus();
      badgeRequest = undefined;
      void refreshBadge();
    } catch (error) {
      if (request === key) status.textContent = error.message;
    } finally {
      if (request === key) {
        request = undefined;
        sending = false;
        earlier.disabled = clear.disabled = false;
        send.disabled = Boolean(preparingPhoto);
      }
    }
  };
  earlier.onclick = () => void refresh(entries[0]?.id);
  function poll() {
    void refreshBadge();
    void refresh();
  }

  setInterval(poll, 8_000);
  document.addEventListener('visibilitychange', poll);
  return { show, setAccount };
}
