import { loading, notify } from './ui.js';
import { linkHandles } from './profiles.js';
import { dateKey, weekFor } from './schedule.js';

export function createFriendMessages({ api, get, accountHeader, showNotifications, avatar, onLatest }) {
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
  const quickDrafts = new Set();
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
    const icon = alerts.length ? '/flower-unread.svg?v=bloom' : '/flower.svg?v=bloom';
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
    quickDrafts.clear();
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
      if (!entry.own) linkHandles(info);
      const date = element('time', timestamp.format(time));
      date.dateTime = time.toISOString();
      info.append(date);
      if (entry.edited) info.append(' · Edited');
      item.append(info);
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
    status.replaceChildren();
    if (!entries.length && friend) {
      const greeting = element('strong', 'Say hi to ' + (friend.name || '@' + friend.username));
      status.append(avatar(friend), greeting);
    }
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
    if (updated || before || (initial && !status.querySelector('.chat-avatar'))) {
      draw();
      if (before) scroll.scrollTop += scroll.scrollHeight - height;
      else if (nearBottom || sending) scroll.scrollTop = scroll.scrollHeight;
    }
    if (!before) onLatest(friend.id, entries.at(-1));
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
    const renamed = friend?.username !== selected?.username || friend?.name !== selected?.name || friend?.hasAvatar !== selected?.hasAvatar;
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
      flagDraft();
      editSave.disabled = send.disabled = earlier.disabled = false;
      clear.disabled = false;
      draw();
      if (friend) loading(status, 'Loading messages');
    } else if (renamed) draw();
    if (opening || changed) void refresh();
  }

  scroll.addEventListener('scroll', () => {
    if (scroll.scrollHeight - scroll.clientHeight - scroll.scrollTop < 48) void markRead();
  });
  draft.addEventListener('keydown', event => {
    if (quickDrafts.has(friend?.id)) return;
    if (event.key !== 'Enter' || event.shiftKey || event.isComposing || event.keyCode === 229) return;
    event.preventDefault();
    if (!event.repeat && draft.value.trim() && !send.disabled) form.requestSubmit(send);
  });
  draft.oninput = () => {
    if (!draft.value) quickDrafts.delete(friend?.id);
    draftKey = undefined;
    flagDraft();
  };
  form.onsubmit = async event => {
    event.preventDefault();
    const body = draft.value.trim();
    if (!body || !friend || sending) return;
    const key = Symbol();
    request = key;
    sending = true;
    send.disabled = earlier.disabled = clear.disabled = true;
    status.textContent = '';
    flagDraft();
    draftKey ??= crypto.randomUUID();
    const messageKey = draftKey;
    try {
      const result = await api('friends/messages', { friend: friend.id, body, key: messageKey }, accountHeader());
      if (request !== key) return;
      if (draftKey === messageKey) {
        draft.value = '';
        quickDrafts.delete(friend.id);
      }
      draftKey = undefined;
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
        send.disabled = earlier.disabled = clear.disabled = false;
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
      onLatest(friend.id, entries.at(-1));
      notify(deleting ? 'Message deleted.' : 'Message updated.');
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
        send.disabled = false;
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
      notify('Chat history cleared.');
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
        send.disabled = false;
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
  function prefill(text) {
    const next = draft.value ? draft.value + ' ' + text : text;
    if (next.length <= draft.maxLength) {
      quickDrafts.add(friend.id);
      draft.value = next;
      draft.dispatchEvent(new Event('input', { bubbles: true }));
    } else {
      status.textContent = 'Shorten your draft to add this message.';
    }
    draft.focus();
  }

  return { show, setAccount, prefill };
}
