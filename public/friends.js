import { createFriendMessages } from './friend-messages.js';

const inviteMessage = 'Add me on Resolve! 🎉\n\nHey guys! Ready to set your resolutions? Want to keep yourself and your friends accountable and achieve your goals together? Want to sync your goals with Google Calendar for easy access and tracking?\n\nJoin Resolve and make this your year!';

export function createFriendsUI({ api, get, accountHeader, openSignIn, openFriendResolution, onSharingChanged, chatFriend, showNotifications, chooseResolutionCopy, beforeRemoveFriend }) {
  const storageKey = 'resolve-friend-invite';
  const fragment = new URLSearchParams(location.hash.slice(1)).get('friend');
  let invite = /^[a-f0-9]{48}$/.test(fragment || '') ? fragment : '';
  try {
    if (invite) sessionStorage.setItem(storageKey, invite);
    else invite = sessionStorage.getItem(storageKey) || '';
  } catch {}
  if (fragment !== null) history.replaceState(null, '', location.pathname + location.search);

  const friendPage = get('add-friend-page');
  const profileForm = get('friend-profile-form');
  const requestForm = get('friend-request-form');
  const panelStatus = get('friends-status');
  const dialogStatus = get('friend-dialog-status');
  const link = get('friend-link');
  const join = get('friend-join');
  const inviteDialog = get('join-invite-dialog');
  const inviteForm = get('join-invite-form');
  const shareDialog = get('friend-resolutions-dialog');
  const shareForm = get('friend-resolution-form');
  const removeFriend = get('friend-remove');
  const manageSharing = get('friend-share-resolutions');
  const shareStatus = get('friend-resolutions-status');
  const chatPanel = get('chat');
  const resolutionsPanel = get('friend-resolutions');
  const shareRecipient = get('friend-share-recipient');
  let email = '';
  let active = '';
  let state;
  let epoch = 0;
  let refreshId = 0;
  let usernameEdited = false;
  let selectedFriend;
  let shared;
  let shareRefreshId = 0;
  let unread = new Set();
  const messages = createFriendMessages({ api, get, accountHeader, showNotifications(account, result) {
    unread = new Set((result.messages || []).map(item => item.sender));
    for (const row of document.querySelectorAll('[data-chat-id]')) {
      row.classList.toggle('unread', unread.has(Number(row.dataset.chatId)));
    }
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
    return badge;
  }
  function drawChats() {
    const term = search.value.trim().toLowerCase().replace(/^@/, '');
    let count = 0;
    for (const kind of ['groups', 'friends']) {
      const rows = (state?.[kind] || []).filter(item => (item.name || item.username).toLowerCase().includes(term));
      count += rows.length;
      const list = get(kind + '-list');
      get(kind + '-title').hidden = !rows.length;
      list.replaceChildren(...rows.map(item => {
        const row = create('li', '');
        const button = create('button', '');
        button.dataset.chatId = item.id;
        button.append(avatar(item), create('span', item.name || '@' + item.username));
        button.type = 'button';
        button.setAttribute('aria-pressed', String(item.id === selectedFriend?.id));
        button.classList.toggle('unread', unread.has(item.id));
        button.onclick = () => {
          selectFriend(item);
          list.querySelector('[aria-pressed="true"]')?.focus();
        };
        row.append(button);
        return row;
      }));
    }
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
    get('group-people').hidden = !friend;
    get('group-people').textContent = group ? '@' + friend.members.split(', ').join(', @') : 'Direct message';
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
  get('delete-group').onclick = () => {
    const group = selectedFriend;
    if (!group?.isCreator || !confirm('Delete “' + group.name + '” and all messages for everyone? This cannot be undone.')) return;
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
      const label = create('label', '@' + friend.username);
      const input = document.createElement('input');
      Object.assign(input, { type: 'checkbox', name: 'member', value: friend.id });
      label.prepend(input);
      return label;
    }));
    groupDialog.showModal();
  };
  groupForm.onsubmit = event => {
    event.preventDefault();
    const data = new FormData(groupForm);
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
  get('leave-group').onclick = () => {
    if (!selectedFriend || !confirm('Leave ' + selectedFriend.name + '? You will lose access to this chat.')) return;
    void perform(get('leave-group'), panelStatus, async current => {
      await call('leave-group', { friend: selectedFriend.id });
      if (current === epoch) await refresh();
    });
  };

  function listRows(rows, actions = {}) {
    return rows.map(friend => {
      const row = create('li', '');
      row.append(create('strong', '@' + friend.username));
      const buttons = create('div', '');
      buttons.className = 'friend-buttons';
      for (const [action, label] of Object.entries(actions)) {
        const button = create('button', label);
        button.type = 'button';
        button.className = 'button ' + (action === 'accept' ? 'primary' : action === 'decline' ? 'friend-request-decline' : 'outline');
        button.setAttribute('aria-label', label + ' request for @' + friend.username);
        button.onclick = () => perform(button, panelStatus, async () => {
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
    if (active === 'chat' && linkedFriend) chatFriend = undefined;
    selectFriend(linkedFriend || chats.find(friend => friend.id === selectedFriend?.id) || chats[0]);
    const incoming = get('friend-incoming');
    const outgoing = get('friend-outgoing');
    incoming.hidden = !state?.incoming.length;
    outgoing.hidden = !state?.outgoing.length;
    incoming.lastElementChild.replaceChildren(...listRows(state?.incoming || [], { accept: 'Accept', decline: 'Decline' }));
    outgoing.lastElementChild.replaceChildren(...listRows(state?.outgoing || [], { cancel: 'Cancel' }));
    panelStatus.textContent = !email ? (invite ? 'Sign in or create an account to accept your friend invite.' : 'Sign in to add friends.')
      : !state ? 'Loading friends…'
      : chats.length ? '' : 'No friends yet. Use Add friend to get started.';
    panelStatus.classList.toggle('friends-empty', Boolean(email && state && !state.friends.length));

    const invitation = state?.invite;
    get('friend-invitation').hidden = !invitation;
    join.hidden = !invitation?.username || invitation.own;
    join.textContent = state?.username ? 'Accept invite' : 'Choose a username to accept';
    get('friend-invitation-text').textContent = invitation?.unavailable ? 'This invite link has expired or is invalid.'
      : invitation?.own ? 'This is your invite link.'
      : invitation?.username ? '@' + invitation.username + ' invited you to connect.' : '';

    if (!usernameEdited) {
      profileForm.elements.username.value = state?.username || '';
    }
    get('friend-dialog-actions').hidden = !state?.username;
    get('friend-new-resolution').hidden = manageSharing.hidden = !state?.friends.length;
    shareStatus.textContent = !email ? 'Sign in to launch a challenge with friends.'
      : !state ? 'Loading friends…' : state.friends.length ? '' : 'No friends yet. Use Add friend to get started.';
  }

  async function refresh() {
    if (!email) return;
    const id = ++refreshId;
    try {
      const headers = accountHeader();
      if (invite) headers['X-Resolve-Friend-Invite'] = invite;
      const response = await api('friends', undefined, headers);
      if (id !== refreshId) return;
      state = response;
      draw();
    } catch (error) {
      if (id !== refreshId) return;
      if (error.status === 401) {
        state = undefined;
        draw();
      }
      panelStatus.textContent = error.message;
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
      groupDialog.close();
      search.value = '';
      email = account;
      messages.setAccount(account);
      epoch++;
      refreshId++;
      state = undefined;
      shareRefreshId++;
      shared = undefined;

      inviteDialog.close();
      shareDialog.close();
      link.value = '';
      get('friend-link-actions').hidden = true;
      requestForm.reset();
      profileForm.reset();
      usernameEdited = false;
    }
    const changedView = selected !== active;
    if (changedView && active === 'friend-resolutions') {
      shareRefreshId++;
      shareDialog.close();
    }
    active = selected;
    chatPanel.hidden = selected !== 'chat';
    resolutionsPanel.hidden = selected !== 'friend-resolutions' || !email;
    if (changedView || changedAccount) draw();
    if (selected && (changedView || changedAccount)) void refresh();
  }

  function openFriendPage() {
    get('friend-login').hidden = Boolean(email);
    get('friend-tools').hidden = !email;
    if (!email) return;
    usernameEdited = false;
    dialogStatus.textContent = '';
    draw();
    void refresh();
  }

  get('friends-sign-in').onclick = openSignIn;
  get('friend-new-resolution').onclick = () => {
    if (state?.friends.length) openFriendResolution(state.friends);
  };
  removeFriend.onclick = async () => {
    const friend = selectedFriend;
    if (!friend || !window.confirm('Remove @' + friend.username + '?')) return;
    const keep = await chooseResolutionCopy(true);
    if (keep === undefined) return;
    void perform(removeFriend, panelStatus, async current => {
      await beforeRemoveFriend();
      if (current !== epoch) return;
      await call('remove', { id: friend.id, keep });
      if (current !== epoch) return;
      if (state) {
        state.friends = state.friends.filter(item => item.id !== friend.id);
        draw();
      }
      await refresh();
      if (current === epoch) onSharingChanged();
      if (current === epoch) panelStatus.textContent = '@' + friend.username + ' was removed.';
    });
  };
  async function loadSharingChoices() {
    const id = ++shareRefreshId;
    const choices = get('friend-share-choices');
    const status = get('friend-share-error');
    const submit = shareForm.querySelector('[type="submit"]');
    submit.disabled = true;
    shared = undefined;
    choices.replaceChildren(choices.firstElementChild);
    status.textContent = 'Loading resolutions…';
    try {
      const friend = Number(shareRecipient.value);
      const result = await api('friends/resolutions?' + new URLSearchParams({ friend }), undefined, accountHeader());
      if (id !== shareRefreshId) return;
      shared = result;
      const current = new Set(shared.shared);
      const pending = new Set(shared.pending);
      const labels = shared.own.map(goal => {
        const label = create('label', '');
        const check = document.createElement('input');
        check.type = 'checkbox';
        check.value = goal.id;
        check.checked = current.has(goal.id);
        check.disabled = check.checked && !pending.has(goal.id);
        label.append(check, create('span', goal.title));
        if (check.checked) label.append(create('small', check.disabled ? 'Joined' : 'Invited'));
        return label;
      });
      choices.append(...labels);
      status.textContent = labels.length ? '' : 'You have no resolutions to share.';
      submit.disabled = !labels.length;
    } catch (error) {
      if (id === shareRefreshId) status.textContent = error.message;
    }
  }
  shareRecipient.onchange = loadSharingChoices;
  manageSharing.onclick = () => {
    shareRecipient.replaceChildren(...(state?.friends || []).map(friend => {
      const option = create('option', '@' + friend.username);
      option.value = friend.id;
      return option;
    }));
    if (!shareRecipient.value) return;
    shareDialog.showModal();
    void loadSharingChoices();
  };
  shareForm.onsubmit = event => {
    event.preventDefault();
    const friend = Number(shareRecipient.value);
    if (!shared || !friend) return;
    const goals = [...get('friend-share-choices').querySelectorAll('input:checked')].map(input => input.value);
    const button = shareForm.querySelector('[type="submit"]');
    const id = shareRefreshId;
    shareRecipient.disabled = true;
    void perform(button, get('friend-share-error'), async current => {
      try {
        await call('share', { friend, goals });
        if (current !== epoch || id !== shareRefreshId) return;
        shareDialog.close();
        onSharingChanged();
      } finally {
        shareRecipient.disabled = false;
      }
    });
  };
  profileForm.elements.username.oninput = () => { usernameEdited = true; };
  profileForm.onsubmit = event => {
    event.preventDefault();
    const name = profileForm.elements.username.value;
    void perform(profileForm.querySelector('button'), dialogStatus, async current => {
      const result = await call('username', { username: name });
      if (current !== epoch) return;
      profileForm.elements.username.value = result.username;
      usernameEdited = false;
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
      if (state.invite.unavailable) get('status').textContent = 'This invite link has expired or is invalid.';
      clearInvite();
      state.invite = undefined;
      draw();
      return;
    }
    inviteForm.reset();
    inviteForm.elements.username.disabled = Boolean(state.username);
    get('join-invite-username').hidden = Boolean(state.username);
    get('join-invite-help').hidden = Boolean(state.username);
    get('join-invite-description').textContent = '@' + state.invite.username + ' invited you to connect.';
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
      link.value = inviteMessage + '\n\n' + url.href;
      get('friend-link-actions').hidden = false;
    });
  };
  const share = get('friend-share');
  share.hidden = typeof navigator.share !== 'function';
  share.onclick = async () => {
    try { await navigator.share({ text: link.value }); }
    catch (error) { if (error.name !== 'AbortError') dialogStatus.textContent = 'Use Copy invite to share the message.'; }
  };
  get('friend-copy').onclick = async () => {
    try {
      await navigator.clipboard.writeText(link.value);
      dialogStatus.textContent = 'Invite copied.';
    } catch {
      link.select();
      dialogStatus.textContent = 'Copy the selected message to share the invite.';
    }
  };
  document.addEventListener('visibilitychange', () => { if (active && !document.hidden) void refresh(); });
  setInterval(() => { if (active && !document.hidden) void refresh(); }, 30_000);
  function openChat(friendId) {
    search.value = '';
    chatFriend = friendId;
    get('chat-tab').click();
    if (chatFriend && state) { draw(); if (chatFriend) void refresh(); }
  }

  return { show, openChat, openFriendPage, promptInvite, hasInvite: () => Boolean(invite) };
}
