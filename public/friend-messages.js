export function createFriendMessages({ api, get, accountHeader }) {
  const section = get('friend-messages');
  const list = get('friend-message-list');
  const scroll = get('friend-message-scroll');
  const earlier = get('friend-load-messages');
  const status = get('friend-message-status');
  const form = get('friend-message-form');
  const draft = get('friend-message-body');
  const send = form.querySelector('[type="submit"]');
  const timestamp = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });
  let friend;
  let active = false;
  let entries = [];
  let hasEarlier = false;
  let request;
  let sending = false;
  let draftKey;

  function element(tag, text) {
    const node = document.createElement(tag);
    node.textContent = text;
    return node;
  }

  function draw() {
    list.replaceChildren(...entries.map(entry => {
      const item = element('li', '');
      item.classList.toggle('own', Boolean(entry.own));
      const time = new Date(entry.sentAt);
      const info = element('small', (entry.own ? 'You' : '@' + friend.username) + ' · ');
      const date = element('time', timestamp.format(time));
      date.dateTime = time.toISOString();
      info.append(date);
      item.append(info, element('p', entry.body));
      return item;
    }));
    earlier.hidden = !hasEarlier;
    scroll.hidden = !entries.length;
    status.textContent = entries.length ? '' : 'No messages yet.';
  }

  function receive(result, before) {
    const initial = !entries.length;
    const height = scroll.scrollHeight;
    const nearBottom = height - scroll.clientHeight - scroll.scrollTop < 48;
    const existing = new Map(entries.map(entry => [entry.id, entry]));
    const overlap = result.messages.some(entry => existing.has(entry.id));
    if (!before && !overlap && result.messages.length) existing.clear();
    const previous = entries;
    for (const entry of result.messages) existing.set(entry.id, entry);
    entries = [...existing.values()].sort((a, b) => a.id - b.id);
    if (before || initial || !overlap) hasEarlier = result.hasEarlier;
    const updated = previous.length !== entries.length || previous[0]?.id !== entries[0]?.id ||
      previous.at(-1)?.id !== entries.at(-1)?.id;
    if (initial || updated || before) {
      draw();
      if (before) scroll.scrollTop += scroll.scrollHeight - height;
      else if (nearBottom || sending) scroll.scrollTop = scroll.scrollHeight;
    } else status.textContent = '';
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
      if (request === key) receive(result, before);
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
    active = visible;
    friend = selected;
    section.hidden = !active || !friend;
    if (!friend || changed) {
      request = undefined;
      entries = [];
      hasEarlier = false;
      sending = false;
      draftKey = undefined;
      draft.value = '';
      send.disabled = earlier.disabled = false;
      draw();
      status.textContent = friend ? 'Loading messages…' : '';
    } else if (renamed) draw();
    if (opening || changed) void refresh();
  }

  draft.oninput = () => { draftKey = undefined; };
  form.onsubmit = async event => {
    event.preventDefault();
    const body = draft.value.trim();
    if (!body || !friend || sending) return;
    const key = Symbol();
    request = key;
    sending = true;
    send.disabled = true;
    earlier.disabled = true;
    status.textContent = '';
    draftKey ??= crypto.randomUUID();
    const messageKey = draftKey;
    try {
      const result = await api('friends/messages', { friend: friend.id, body, key: messageKey }, accountHeader());
      if (request !== key) return;
      if (draftKey === messageKey) {
        draft.value = '';
        draftKey = undefined;
      }
      receive(result);
    } catch (error) {
      if (request === key) status.textContent = error.message;
    } finally {
      if (request === key) {
        request = undefined;
        sending = false;
        send.disabled = earlier.disabled = false;
      }
    }
  };
  earlier.onclick = () => void refresh(entries[0]?.id);
  setInterval(() => void refresh(), 8_000);
  document.addEventListener('visibilitychange', () => void refresh());
  return { show };
}
