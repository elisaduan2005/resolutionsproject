import { parseDate } from './schedule.js';
import { createFriendMessages } from './friend-messages.js';

const inviteMessage = 'Add me on Resolve! 🎉\n\nHey guys! Ready to set your resolutions? Want to keep yourself and your friends accountable and achieve your goals together? Want to sync your goals with Google Calendar for easy access and tracking?\n\nJoin Resolve and make this your year!';

export function createFriendsUI({ api, get, accountHeader, openSignIn, openFriendResolution }) {
  const storageKey = 'resolve-friend-invite';
  const fragment = new URLSearchParams(location.hash.slice(1)).get('friend');
  let invite = /^[a-f0-9]{48}$/.test(fragment || '') ? fragment : '';
  try {
    if (invite) sessionStorage.setItem(storageKey, invite);
    else invite = sessionStorage.getItem(storageKey) || '';
  } catch {}
  if (fragment !== null) history.replaceState(null, '', location.pathname + location.search);

  const dialog = get('friend-dialog');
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
  const manageSharing = get('friend-share-resolutions');
  const shareStatus = get('friend-resolutions-status');
  let email = '';
  let active = false;
  let state;
  let epoch = 0;
  let refreshId = 0;
  let usernameEdited = false;
  let selectedFriend;
  let shared;
  let shareRefreshId = 0;
  const messages = createFriendMessages({ api, get, accountHeader });

  const create = (tag, text) => Object.assign(document.createElement(tag), { textContent: text });
  const call = (action, body) => api('friends/' + action, body, accountHeader());
  const resolutionDates = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' });

  function resolutionRows(goals, empty, pending = new Set()) {
    return goals.length ? goals.map(goal => {
      const row = create('li', '');
      const dates = [goal.start, goal.end].filter(value => /^\d{4}-\d{2}-\d{2}$/.test(value || ''))
        .map(parseDate).filter(date => !Number.isNaN(date.getTime()));
      const schedule = dates.length === 2 && dates[0] <= dates[1]
        ? resolutionDates.formatRange(dates[0], dates[1]) : dates.map(date => resolutionDates.format(date)).join(' – ');
      const detail = create('span', [goal.category, schedule, pending.has(goal.id) ? 'Awaiting acceptance' : '']
        .filter(Boolean).join(' · '));
      detail.className = 'friend-resolution-detail';
      row.append(create('strong', goal.title), detail);
      return row;
    }) : [create('li', empty)];
  }

  function drawSharing() {
    get('friend-resolutions-heading').textContent = selectedFriend ? '@' + selectedFriend.username : 'Friend resolutions';
    get('friend-new-resolution').hidden = !selectedFriend;
    manageSharing.hidden = !shared?.own.length;
    get('friend-resolutions-lists').hidden = !shared;
    shareStatus.textContent = shared ? '' : selectedFriend ? 'Loading shared resolutions…' : 'Choose a friend to see shared resolutions.';
    if (!shared) {
      get('friend-received').replaceChildren();
      get('friend-given').replaceChildren();
      return;
    }
    const name = '@' + selectedFriend.username;
    get('friend-received-heading').textContent = 'Shared by ' + name;
    get('friend-given-heading').textContent = 'You shared with ' + name;
    get('friend-received').replaceChildren(...resolutionRows(shared.received, 'No resolutions shared with you yet.'));
    const selections = new Set(shared.shared);
    get('friend-given').replaceChildren(...resolutionRows(
      shared.own.filter(goal => selections.has(goal.id)), 'You haven’t shared any resolutions with this friend.', new Set(shared.pending)
    ));
  }

  async function refreshSharing() {
    if (!active || !selectedFriend) return;
    const id = ++shareRefreshId;
    try {
      const response = await api('friends/resolutions?' + new URLSearchParams({ friend: selectedFriend.id }), undefined, accountHeader());
      if (id !== shareRefreshId) return;
      shared = response;
      drawSharing();
    } catch (error) {
      if (id !== shareRefreshId) return;
      shared = undefined;
      drawSharing();
      shareStatus.textContent = error.message;
    }
  }

  function selectFriend(friend) {
    const changed = friend?.id !== selectedFriend?.id;
    selectedFriend = friend;
    messages.show(friend, active);
    if (changed) {
      shareRefreshId++;
      shared = undefined;
      shareDialog.close();
    }
    const list = get('friends-list');
    list.replaceChildren(...(state?.friends || []).map(item => {
      const row = create('li', '');
      const button = create('button', '@' + item.username);
      button.type = 'button';
      button.setAttribute('aria-pressed', String(item.id === selectedFriend?.id));
      button.onclick = () => {
        selectFriend(item);
        list.querySelector('[aria-pressed="true"]')?.focus();
        void refreshSharing();
      };
      row.append(button);
      return row;
    }));
    drawSharing();
  }

  function listRows(rows, actions = {}) {
    return rows.map(friend => {
      const row = create('li', '');
      row.append(create('strong', '@' + friend.username));
      const buttons = create('div', '');
      buttons.className = 'friend-buttons';
      for (const [action, label] of Object.entries(actions)) {
        const button = create('button', label);
        button.type = 'button';
        button.className = 'button outline';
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
    selectFriend(state?.friends.find(friend => friend.id === selectedFriend?.id) || state?.friends[0]);
    const incoming = get('friend-incoming');
    const outgoing = get('friend-outgoing');
    incoming.hidden = !state?.incoming.length;
    outgoing.hidden = !state?.outgoing.length;
    incoming.lastElementChild.replaceChildren(...listRows(state?.incoming || [], { accept: 'Accept', decline: 'Decline' }));
    outgoing.lastElementChild.replaceChildren(...listRows(state?.outgoing || [], { cancel: 'Cancel' }));
    panelStatus.textContent = !email ? (invite ? 'Sign in or create an account to accept your friend invite.' : 'Sign in to add friends.')
      : !state ? 'Loading friends…'
      : state.friends.length ? '' : 'No friends yet. Use Add friend to get started.';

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
      void refreshSharing();
    } catch (error) {
      if (id !== refreshId) return;
      if (error.status === 401) {
        state = undefined;
        draw();
      }
      panelStatus.textContent = error.message;
      if (dialog.open) dialogStatus.textContent = error.message;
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
      email = account;
      epoch++;
      refreshId++;
      state = undefined;
      dialog.close();
      inviteDialog.close();
      shareDialog.close();
      link.value = '';
      get('friend-link-actions').hidden = true;
      requestForm.reset();
      profileForm.reset();
      usernameEdited = false;
    }
    const opening = selected && (!active || changedAccount);
    const closing = active && !selected;
    active = selected;
    get('friends').hidden = !selected;
    if (opening || changedAccount || closing) draw();
    if (opening) void refresh();
  }

  function open() {
    if (!email) { openSignIn(); return; }
    usernameEdited = false;
    dialogStatus.textContent = '';
    draw();
    dialog.showModal();
    void refresh();
  }

  get('add-friend').onclick = () => open();
  get('friends-sign-in').onclick = openSignIn;
  get('friend-new-resolution').onclick = () => {
    if (selectedFriend) openFriendResolution(state.friends, selectedFriend.id);
  };
  manageSharing.onclick = () => {
    if (!shared || !selectedFriend) return;
    const choices = get('friend-share-choices');
    const current = new Set(shared.shared);
    const labels = shared.own.map(goal => {
      const label = create('label', '');
      const check = document.createElement('input');
      check.type = 'checkbox';
      check.name = 'goal';
      check.value = goal.id;
      check.checked = current.has(goal.id);
      label.append(check, create('span', goal.title));
      return label;
    });
    choices.replaceChildren(choices.firstElementChild, ...labels);
    get('friend-share-description').textContent = 'Choose what @' + selectedFriend.username + ' can see.';
    get('friend-share-error').textContent = '';
    shareDialog.showModal();
  };
  shareForm.onsubmit = event => {
    event.preventDefault();
    const friend = selectedFriend?.id;
    if (!friend) return;
    const goals = new FormData(shareForm).getAll('goal');
    const button = shareForm.querySelector('[type="submit"]');
    void perform(button, get('friend-share-error'), async current => {
      const result = await call('share', { friend, goals });
      if (current !== epoch || friend !== selectedFriend?.id) return;
      shareRefreshId++;
      shared = result;
      drawSharing();
      shareDialog.close();
      shareStatus.textContent = 'Sharing updated.';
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
      if (current === epoch) (active ? panelStatus : get('status')).textContent = result.alreadyFriends ? 'You’re already friends.' : 'Friend added.';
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
  function showNewResolution(friendId) {
    const friend = state?.friends.find(item => item.id === friendId);
    if (friend) selectFriend(friend);
    void refreshSharing();
  }

  return { show, showNewResolution, promptInvite, hasInvite: () => Boolean(invite) };
}
