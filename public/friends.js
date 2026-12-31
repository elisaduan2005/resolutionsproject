import { ask, loading, notify } from './ui.js';
import { handleLink, linkHandles } from './profiles.js';
import { createFriendMessages } from './friend-messages.js';

export function createFriendsUI({ api, get, accountHeader, openSignIn, onSharingChanged, chatFriend, showNotifications, chooseResolutionCopy, beforeRemoveFriend }) {
  const storageKey = 'resolve-friend-invite';
  let invite = '';
  function readInvite() {
    const token = new URLSearchParams(location.hash.slice(1)).get('friend');
    if (token === null) return false;
    history.replaceState(null, '', location.pathname + location.search);
    clearInvite();
    if (!/^[a-f0-9]{48}$/.test(token)) {
      notify('This invite link is invalid.');
      return false;
    }
    invite = token;
    try { sessionStorage.setItem(storageKey, invite); } catch {}
    return true;
  }
  if (!readInvite()) {
    try { invite = sessionStorage.getItem(storageKey) || ''; } catch {}
  }

  const friendPage = get('add-friend-page');
  const profileForm = get('friend-profile-form');
  const requestForm = get('friend-request-form');
  const panelStatus = get('friends-status');
  const dialogStatus = get('friend-dialog-status');
  const link = get('friend-link');
  const join = get('friend-join');
  const inviteDialog = get('join-invite-dialog');
  const inviteForm = get('join-invite-form');
  const removeFriend = get('friend-remove');
  const chatPanel = get('chat');
  const requestStatus = get('request-status');
  const shortcut = get('friend-shortcut');
  const trigger = get('add-friend');
  const preview = get('request-preview');
  let dismissTimer;
  function setRequests(open) {
    clearTimeout(dismissTimer);
    if (open && !email) return;
    if (open && preview.hidden) {
      get('friend-incoming').open = Boolean(state?.incoming.length);
      get('friend-outgoing').open = Boolean(state?.outgoing.length);
    }
    preview.hidden = !open;
    trigger.setAttribute('aria-expanded', String(open));
    if (open && !state) void refresh();
  }
  trigger.onclick = event => {
    if (location.hash === '#add-friend') {
      event.preventDefault();
      setRequests(preview.hidden);
    } else setRequests(false);
  };
  trigger.onpointerenter = event => {
    if (event.pointerType === 'mouse') setRequests(true);
  };
  shortcut.onpointerenter = () => clearTimeout(dismissTimer);
  shortcut.onpointerleave = event => {
    if (event.pointerType === 'mouse' && !preview.contains(document.activeElement)) {
      dismissTimer = setTimeout(() => setRequests(false), 180);
    }
  };
  shortcut.onkeydown = event => {
    if (event.key === 'Escape') {
      setRequests(false);
      trigger.focus();
    } else if (event.key === 'ArrowDown' && !preview.contains(event.target)) {
      event.preventDefault();
      setRequests(true);
      preview.querySelector('summary').focus();
    }
  };
  shortcut.onfocusout = event => {
    if (event.relatedTarget && !shortcut.contains(event.relatedTarget)) setRequests(false);
  };
  document.addEventListener('click', event => {
    if (!shortcut.contains(event.target) || event.target.closest('[data-profile]')) setRequests(false);
  });
  let email = '';
  let active = '';
  let state;
  let epoch = 0;
  let refreshId = 0;
  let usernameEdited = false;
  let editingHandle = false;
  function showHandle() {
    const name = state?.username;
    const editing = editingHandle || !name;
    profileForm.parentElement.hidden = !state;
    get('friend-identity').hidden = !name || editing;
    get('friend-handle').textContent = name ? '@' + name : '';
    profileForm.hidden = !state || !editing;
    get('cancel-handle').hidden = !name;
    if (!usernameEdited) {
      profileForm.elements.username.value = name || '';
      get('friend-name-help').textContent = nameHint;
    }
  }
  get('edit-handle').onclick = () => {
    editingHandle = true;
    showHandle();
    profileForm.elements.username.select();
  };
  get('cancel-handle').onclick = () => {
    editingHandle = usernameEdited = false;
    showHandle();
    get('edit-handle').focus();
  };
  let selectedFriend;
  let chatDraft;
  let unread = new Set();
  let lastUnread = "";
  const messages = createFriendMessages({ api, get, accountHeader, avatar, myName: () => state?.username, onLatest(id, entry) {
    const chat = [...(state?.friends || []), ...(state?.groups || [])].find(item => item.id === id);
    if (!chat) return;
    const preview = entry ? (entry.own ? 'You: ' : entry.username ? entry.username + ': ' : '') + (entry.body || 'Photo').slice(0,120) : undefined;
    if (chat.sentAt === entry?.sentAt && chat.preview === preview) return;
    chat.sentAt = entry?.sentAt;
    chat.preview = preview;
    drawChats();
  }, showNotifications(account, result) {
    unread = new Set((result.messages || []).map(item => item.sender));
    for (const row of document.querySelectorAll('[data-chat-id]')) {
      row.classList.toggle('unread', unread.has(Number(row.dataset.chatId)));
    }
    const signature = JSON.stringify(result.messages || []);
    if (active === 'chat' && signature !== lastUnread && state) void refresh();
    lastUnread = signature;
    showNotifications(account, result);
  } });

  const create = (tag, text) => Object.assign(document.createElement(tag), { textContent: text });
  const call = (action, body) => api('friends/' + action, body, accountHeader());
  const search = get('chat-search');
  const groupDialog = get('group-dialog');
  const groupForm = get('group-form');
  const options = get('chat-options');
  document.addEventListener('click', event => {
    if (!options.contains(event.target) || event.target.closest('button')) options.open = false;
  });
  options.onkeydown = event => {
    if (event.key === 'Escape') {
      options.open = false;
      options.querySelector('summary').focus();
    }
  };
  function avatar(item) {
    const name = item.name || item.username;
    const initials = item.name ? name.split(/\s+/).slice(0, 2).map(word => Array.from(word)[0]).join('') : Array.from(name)[0];
    const badge = create('span', initials.toUpperCase());
    badge.className = 'chat-avatar tone-' + (Math.abs(item.id) % 5);
    badge.setAttribute('aria-hidden', 'true');
    if (item.hasAvatar && !item.name) {
      const image = new Image();
      image.alt = '';
      image.onerror = () => image.remove();
      image.src = '/api/friends/avatar?username=' + encodeURIComponent(item.username);
      badge.append(image);
    }
    return badge;
  }
  function drawChats() {
    const focused = document.activeElement?.dataset.chatId;
    const term = search.value.trim().toLowerCase().replace(/^@/, '');
    let count = 0;
    for (const kind of ['groups', 'friends']) {
      const rows = (state?.[kind] || []).filter(item => (item.name || item.username).toLowerCase().includes(term));
      rows.sort((a,b) => (b.sentAt || 0) - (a.sentAt || 0));
      count += rows.length;
      const list = get(kind + '-list');
      get(kind + '-title').hidden = !rows.length;
      list.replaceChildren(...rows.map(item => {
        const row = create('li', '');
        const button = create('button', '');
        button.dataset.chatId = item.id;
        const lines = create('span', '');
        lines.className = 'chat-lines';
        const title = create('span', '');
        title.className = 'chat-line-title';
        title.append(create('strong', item.name || '@' + item.username));
        lines.append(title);
        if (item.sentAt) {
          const date = new Date(item.sentAt);
          const options = date.toDateString() === new Date().toDateString()
            ? {hour:'numeric',minute:'2-digit'} : {month:'short',day:'numeric'};
          const time = create('time', date.toLocaleString(undefined, options));
          time.dateTime = date.toISOString();
          time.title = date.toLocaleString();
          title.append(time);
          lines.append(create('small', item.preview));
        }
        button.append(avatar(item), lines);
        button.type = 'button';
        button.setAttribute('aria-pressed', String(item.id === selectedFriend?.id));
        button.classList.toggle('unread', unread.has(item.id));
        button.onclick = () => {
          chatFriend = chatDraft = undefined;
          selectFriend(item);
          list.querySelector('[aria-pressed="true"]')?.focus();
        };
        row.append(button);
        return row;
      }));
    }
    if (focused) document.querySelector('[data-chat-id="' + focused + '"]')?.focus({preventScroll:true});
    get('chat-no-results').hidden = !term || count > 0;
    get('new-group').hidden = search.hidden = !email;
  }
  search.oninput = drawChats;
  function selectFriend(friend) {
    if (friend?.id !== selectedFriend?.id) options.open = false;
    options.hidden = !friend;
    get('chat-avatar').replaceChildren(...(friend ? [avatar(friend)] : []));
    selectedFriend = friend;
    messages.show(friend, active === 'chat');
    const group = friend?.id < 0;
    get('friend-messages-heading').textContent = group ? friend.name : friend ? '@' + friend.username : 'Chat';
    if (friend && !group) linkHandles(get('friend-messages-heading'));
    get('group-people').hidden = !friend;
    get('group-people').textContent = group ? '@' + friend.members.split(', ').join(', @') : 'Direct message';
    if (group) linkHandles(get('group-people'));
    get('friend-chat-empty').hidden = Boolean(friend) || !email;
    removeFriend.hidden = !friend || group;
    get('leave-group').hidden = get('rename-group').hidden = !group;
    get('delete-group').hidden = !group || !friend.isCreator;
    drawChats();
  }

  let editingGroup;
  function setupGroupForm(group) {
    editingGroup = group?.id;
    get('group-title').textContent = group ? 'Rename group' : 'New group';
    groupForm.querySelector('fieldset').hidden = Boolean(group);
    groupForm.querySelector('.primary').textContent = group ? 'Save name' : 'Create group';
    get('group-error').textContent = '';
  }
  get('rename-group').onclick = () => {
    setupGroupForm(selectedFriend);
    groupForm.elements.groupName.value = selectedFriend.name;
    groupDialog.showModal();
    groupForm.elements.groupName.select();
  };
  get('delete-group').onclick = async () => {
    const group = selectedFriend;
    if (!group?.isCreator || !await ask('Everyone will lose access to “' + group.name + '” and its messages. This can’t be undone.', 'Delete group')) return;
    void perform(get('delete-group'), panelStatus, async current => {
      await call('delete-group', { friend: group.id });
      if (current === epoch) await refresh();
    });
  };
  get('new-group').onclick = () => {
    setupGroupForm();
    groupForm.reset();
    const friends = state?.friends || [];
    get('group-error').textContent = friends.length < 2 ? 'Add two friends to start a group.' : '';
    get('group-options').replaceChildren(...friends.map(friend => {
      const label = linkHandles(create('label', '@' + friend.username));
      const input = document.createElement('input');
      Object.assign(input, { type: 'checkbox', name: 'member', value: friend.id });
      input.setAttribute('aria-label', 'Select @' + friend.username);
      label.prepend(input);
      return label;
    }));
    groupDialog.showModal();
  };
  groupForm.oninput = () => { get('group-error').textContent = ''; };
  groupForm.onsubmit = event => {
    event.preventDefault();
    const data = new FormData(groupForm);
    const name = groupForm.elements.groupName;
    const error = get('group-error');
    if (!name.value.trim()) {
      error.textContent = 'Give your group a name.';
      name.focus();
      return;
    }
    if (!editingGroup && data.getAll('member').length < 2) {
      error.textContent = get('group-options').childElementCount < 2
        ? 'Add two friends to start a group.' : 'Choose at least two friends to start your group.';
      get('group-options').querySelector('input:not(:checked)')?.focus();
      return;
    }
    data.set('groupName', name.value.trim());
    void perform(event.submitter, get('group-error'), async current => {
      const result = editingGroup
        ? await call('rename-group', { friend: editingGroup, name: data.get('groupName') })
        : await call('create-group', {
        name: data.get('groupName'), members: data.getAll('member').map(Number),
      });
      if (current !== epoch) return;
      search.value = '';
      chatFriend = result.id;
      groupDialog.close();
      await refresh();
    });
  };
  get('leave-group').onclick = async () => {
    const group = selectedFriend;
    if (!group || !await ask('You’ll lose access to the chat for “' + group.name + '”.', 'Leave group')) return;
    void perform(get('leave-group'), panelStatus, async current => {
      await call('leave-group', { friend: group.id });
      if (current === epoch) await refresh();
    });
  };

  function listRows(rows, actions, status) {
    return rows.map(friend => {
      const row = create('li', '');
      row.append(handleLink(friend.username));
      const buttons = create('div', '');
      buttons.className = 'friend-buttons';
      for (const [action, label] of Object.entries(actions)) {
        const button = create('button', label);
        button.type = 'button';
        button.className = 'button ' + (action === 'accept' ? 'primary' : action === 'decline' ? 'friend-request-decline' : 'outline');
        button.setAttribute('aria-label', label + ' request for @' + friend.username);
        button.onclick = () => perform(button, status, async () => {
          const current = epoch;
          await call(action, { id: friend.id });
          if (current === epoch) await refresh();
        });
        buttons.append(button);
      }
      if (buttons.childElementCount) row.append(buttons);
      return row;
    });
  }

  function draw() {
    get('friends-sign-in').hidden = Boolean(email);
    const preferredFriend = active === 'chat' ? chatFriend : undefined;
    const chats = [...(state?.friends || []), ...(state?.groups || [])];
    const linkedFriend = chats.find(friend => friend.id === preferredFriend);

    // A newly created room may not be in the cached list until refresh finishes.
    const waitingForRoom = preferredFriend < 0 && !linkedFriend;
    selectFriend(waitingForRoom ? undefined : linkedFriend || chats.find(friend => friend.id === selectedFriend?.id) || chats[0]);
    if (linkedFriend) {
      if (chatDraft?.id === linkedFriend.id) messages.prefill(chatDraft.text);
      chatFriend = chatDraft = undefined;
    }
    const count = state?.incoming.length || 0;
    get('friend-request-count').textContent = count;
    get('friend-request-count').hidden = !count;
    get('add-friend').setAttribute('aria-label', count ? 'Add friend, ' + count + ' incoming requests' : 'Add friend');
    for (const [panel, rows, actions] of [
      [get('friend-incoming'), state?.incoming || [], { accept:'Accept', decline:'Decline' }],
      [get('friend-outgoing'), state?.outgoing || [], { cancel:'Cancel' }]
    ]) {
      panel.querySelector('summary span').textContent = rows.length;
      panel.classList.toggle('has-requests', Boolean(rows.length));
      panel.querySelector('ul').replaceChildren(...listRows(rows, actions, requestStatus));
    }
    panelStatus.textContent = !email ? (invite ? 'Sign in or create an account to accept your friend invite.' : 'Sign in to add friends.')
      : '';
    if (email && !state) loading(panelStatus, 'Loading friends');
    if (email && state && !chats.length) {
      const invite = document.createElement('a');
      invite.href = '#add-friend';
      invite.textContent = 'Add a friend';
      panelStatus.append(get('empty-bloom').content.cloneNode(true), invite, ' to start your first conversation.');
    }
    panelStatus.classList.toggle('friends-empty', Boolean(email && state && !state.friends.length));

    const invitation = state?.invite;
    get('friend-invitation').hidden = !invitation;
    join.hidden = !invitation?.username || invitation.own;
    join.textContent = state?.username ? 'Accept invite' : 'Choose a username to accept';
    get('friend-invitation-text').textContent = invitation?.unavailable ? 'This invite link has expired or is invalid.'
      : invitation?.own ? 'This is your invite link.'
      : invitation?.username ? '@' + invitation.username + ' invited you to connect.' : '';

    if (invitation?.username) linkHandles(get('friend-invitation-text'));
    showHandle();
    get('friend-dialog-actions').hidden = !state?.username;

  }

  async function refresh() {
    if (!email) return;
    const id = ++refreshId;
    try {
      const headers = accountHeader();
      if (invite) headers['X-Resolve-Friend-Invite'] = invite;
      const response = await api(active === 'chat' ? 'friends?chats=1' : 'friends', undefined, headers);
      if (id !== refreshId) return;
      state = response;
      requestStatus.textContent = '';
      draw();
    } catch (error) {
      if (id !== refreshId) return;
      if (error.status === 401) {
        state = undefined;
        draw();
      }
      panelStatus.textContent = error.message;
      if (!preview.hidden) requestStatus.textContent = error.message;
      if (!friendPage.hidden) dialogStatus.textContent = error.message;
    }
  }

  async function perform(button, status, action) {
    const current = epoch;
    button.disabled = true;
    status.textContent = '';
    try { await action(current); }
    catch (error) { if (current === epoch) status.textContent = error.message; }
    finally { button.disabled = false; }
  }

  function show(selected, account) {
    const changedAccount = account !== email;
    if (changedAccount) {
      link.value = '';
      get('friend-open').removeAttribute('href');
      groupDialog.close();
      setRequests(false);
      get('friend-incoming').open = get('friend-outgoing').open = false;
      requestStatus.textContent = '';
      search.value = '';
      email = account;
      if (chatDraft) chatFriend = chatDraft = undefined;
      messages.setAccount(account);
      epoch++;
      refreshId++;
      state = undefined;

      inviteDialog.close();
      link.value = '';
      get('friend-link-actions').hidden = true;
      get('friend-make-link').hidden = false;
      requestForm.reset();
      profileForm.reset();
      usernameEdited = false;
    }
    const changedView = selected !== active;
    active = selected;
    chatPanel.hidden = selected !== 'chat';
    if (changedView || changedAccount) draw();
    if (email && (changedView || changedAccount)) void refresh();
  }

  function openFriendPage() {
    get('friend-link-actions').hidden = true;
    get('friend-make-link').hidden = false;
    get('friend-login').hidden = Boolean(email);
    get('friend-tools').hidden = !email;
    if (!email) return;
    editingHandle = usernameEdited = false;
    dialogStatus.textContent = '';
    draw();
    void refresh();
  }

  get('friends-sign-in').onclick = openSignIn;
  async function confirmRemoval(friend, trigger, status, onRemoved) {
    const initialEpoch = epoch;
    if (!friend || !await ask('@' + friend.username + ' will be removed from your friends.', 'Remove friend')) return;
    const keep = await chooseResolutionCopy(true);
    if (keep === undefined || initialEpoch !== epoch) return;
    await perform(trigger, status, async current => {
      await beforeRemoveFriend();
      if (current !== epoch) return;
      await call('remove', { id: friend.id, keep });
      if (current !== epoch) return;
      if (state) {
        state.friends = state.friends.filter(item => item.id !== friend.id);
        draw();
      }
      await refresh();
      if (current !== epoch) return;
      onSharingChanged();
      await onRemoved('@' + friend.username + ' was removed.');
    });
  }
  removeFriend.onclick = () => confirmRemoval(selectedFriend, removeFriend, panelStatus,
    message => { panelStatus.textContent = message; });
  const nameHelp = get('friend-name-help');
  const nameHint = nameHelp.textContent;
  profileForm.elements.username.oninput = ({ target }) => {
    usernameEdited = true;
    const name = target.value;
    nameHelp.textContent = /[^A-Za-z0-9_]/.test(name)
      ? 'Use letters, numbers or underscores. The @ is already included.'
      : name && name.length < 3 ? 'Choose at least 3 characters.' : nameHint;
  };
  profileForm.onsubmit = event => {
    event.preventDefault();
    const name = profileForm.elements.username.value;
    void perform(profileForm.querySelector('button'), dialogStatus, async current => {
      const result = await call('username', { username: name });
      if (current !== epoch) return;
      profileForm.elements.username.value = result.username;
      editingHandle = usernameEdited = false;
      await refresh();
      if (current !== epoch) return;
      dialogStatus.textContent = 'Saved as @' + result.username + '.';
    });
  };

  requestForm.onsubmit = event => {
    event.preventDefault();
    const username = requestForm.elements.username.value;
    void perform(requestForm.querySelector('button'), dialogStatus, async current => {
      const response = await call('request', { username });
      if (current !== epoch) return;
      requestForm.reset();
      await refresh();
      if (current === epoch) dialogStatus.textContent = response.accepted ? 'You’re friends now.' : 'Friend request sent.';
    });
  };

  function clearInvite() {
    invite = '';
    try { sessionStorage.removeItem(storageKey); } catch {}
  }

  async function promptInvite() {
    if (!invite || !email) return;
    const current = epoch;
    await refresh();
    if (current !== epoch || !invite || inviteDialog.open || !state?.invite) return;
    if (state.invite.own || state.invite.unavailable) {
      notify(state.invite.own ? 'This is your invite link. Share it with a friend.' : 'This invite link has expired or is invalid.');
      clearInvite();
      state.invite = undefined;
      draw();
      return;
    }
    inviteForm.reset();
    inviteForm.elements.username.disabled = Boolean(state.username);
    get('join-invite-username').hidden = Boolean(state.username);
    get('join-invite-help').hidden = Boolean(state.username);
    get('join-invite-description').replaceChildren(handleLink(state.invite.username), ' invited you to connect.');
    get('join-invite-error').textContent = '';
    inviteDialog.showModal();
  }

  join.onclick = () => void promptInvite();
  inviteForm.onsubmit = event => {
    event.preventDefault();
    const button = inviteForm.querySelector('[type="submit"]');
    void perform(button, get('join-invite-error'), async current => {
      if (!inviteForm.elements.username.disabled) {
        const saved = await call('username', { username: inviteForm.elements.username.value });
        if (current !== epoch) return;
        state.username = saved.username;
        inviteForm.elements.username.disabled = true;
        get('join-invite-username').hidden = get('join-invite-help').hidden = true;
      }
      const result = await call('join', { invite });
      if (current !== epoch) return;
      clearInvite();
      inviteDialog.close();
      await refresh();
      if (current === epoch) (active === 'chat' ? panelStatus : get('status')).textContent = result.alreadyFriends ? 'You’re already friends.' : 'Friend added.';
    });
  };

  get('friend-make-link').onclick = event => {
    void perform(event.currentTarget, dialogStatus, async current => {
      const result = await call('invite', {});
      if (current !== epoch) return;
      const url = new URL('/', location.origin);
      url.hash = new URLSearchParams({ friend: result.invite }).toString();
      get('friend-open').href = link.value = url.href;
      get('friend-link-actions').hidden = false;
      get('friend-make-link').hidden = true;
      await copyLink();
    });
  };
  const share = get('friend-share');
  share.hidden = typeof navigator.share !== 'function';
  share.onclick = async () => {
    try { await navigator.share({ title:'Join me on Resolve', url:link.value }); }
    catch (error) { if (error.name !== 'AbortError') await copyLink(); }
  };
  get('friend-copy').onclick = copyLink;
  async function copyLink() {
    try {
      await navigator.clipboard.writeText(link.value);
      dialogStatus.textContent = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname)
        ? 'Copied. This local link only works on this device. Use the live site to invite friends on other devices.'
        : 'Invite copied.';
    } catch {
      get('friend-link-actions').hidden = false;
      link.select();
      dialogStatus.textContent = 'Copy the selected link to share your invite.';
    }
  }
  document.addEventListener('visibilitychange', () => { if (email && !document.hidden) void refresh(); });
  setInterval(() => { if (email && !document.hidden) void refresh(); }, 30_000);
  function openChat(friendId, text) {
    chatDraft = text ? { id: friendId, text } : undefined;
    search.value = '';
    chatFriend = friendId;
    get('chat-tab').click();
    if (chatFriend && state) { draw(); if (chatFriend) void refresh(); }
  }

  return { confirmRemoval, friends: () => state?.friends, refresh, show, openChat, openFriendPage, readInvite, promptInvite, hasInvite: () => Boolean(invite) };
}
