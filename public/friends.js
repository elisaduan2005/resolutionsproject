import { addDays, dateKey, parseDate, progressText, weekFor } from './schedule.js';
import { createFriendMessages } from './friend-messages.js';

const inviteMessage = 'Add me on Resolve! 🎉\n\nHey guys! Ready to set your resolutions? Want to keep yourself and your friends accountable and achieve your goals together? Want to sync your goals with Google Calendar for easy access and tracking?\n\nJoin Resolve and make this your year!';

export function createFriendsUI({ api, get, accountHeader, openSignIn, openFriendResolution, leaveSharedResolution, chatFriend, showNotifications }) {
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
  const removeFriend = get('friend-remove');
  const manageSharing = get('friend-share-resolutions');
  const shareStatus = get('friend-resolutions-status');
  const chatPanel = get('chat');
  const resolutionsPanel = get('friend-resolutions');
  const friendsPanel = get('friends');
  let email = '';
  let active = '';
  let state;
  let epoch = 0;
  let refreshId = 0;
  let usernameEdited = false;
  let selectedFriend;
  let sharedFriend;
  let shared;
  let shareRefreshId = 0;
  const messages = createFriendMessages({ api, get, accountHeader, showNotifications });

  const create = (tag, text) => Object.assign(document.createElement(tag), { textContent: text });
  const call = (action, body) => api('friends/' + action, body, accountHeader());
  const resolutionDates = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' });

  function resolutionRows(goals) {
    return goals.length ? goals.map(({ goal, pending, owner }) => {
      const row = create('li', '');
      const dates = [goal.start, goal.end].filter(value => /^\d{4}-\d{2}-\d{2}$/.test(value || ''))
        .map(parseDate).filter(date => !Number.isNaN(date.getTime()));
      const schedule = dates.length === 2 && dates[0] <= dates[1]
        ? resolutionDates.formatRange(dates[0], dates[1]) : dates.map(date => resolutionDates.format(date)).join(' – ');
      const detail = create('span', [goal.category, schedule, pending ? 'Awaiting acceptance' : ''].filter(Boolean).join(' · '));
      detail.className = 'friend-resolution-detail';
      const summary = create('div', '');
      summary.append(create('strong', goal.title), document.createElement('br'), detail);
      const button = create('button', 'Leave shared resolution');
      button.type = 'button';
      button.className = 'button outline';
      button.setAttribute('aria-label', 'Leave shared resolution ' + goal.title);
      button.onclick = () => {
        if (!window.confirm('Leave “' + goal.title + '”? Other participants can keep the resolution.')) return;
        const friend = selectedFriend.id;
        void perform(button, shareStatus, async current => {
          await leaveSharedResolution(goal.id, owner);
          if (current !== epoch || friend !== selectedFriend?.id) return;
          await refreshSharing();
        });
      };
      row.append(summary, button);
      return row;
    }) : [create('li', 'No shared resolutions yet.')];
  }

  function drawProgress() {
    const section = get('friend-progress');
    const cards = get('friend-progress-cards');
    section.hidden = !shared?.progress;
    if (section.hidden) {
      cards.replaceChildren();
      return;
    }
    const monday = parseDate(shared.week);
    get('friend-progress-week').textContent = resolutionDates.formatRange(monday, addDays(monday, 6)) + ' · Accepted shared resolutions';
    cards.replaceChildren(...[
      ['You', shared.progress.own],
      ['@' + selectedFriend.username, shared.progress.friend],
    ].map(([name, progress]) => {
      const { planned, done } = progress;
      const fraction = planned ? done / planned : 0;
      const card = create('div', '');
      const flower = create('div', '');
      flower.className = 'friend-flower';
      flower.setAttribute('aria-hidden', 'true');
      const petals = 12;
      for (let index = 0; index < petals; index++) {
        const petal = create('span', '');
        petal.style.setProperty('--turn', index / petals + 'turn');
        petal.classList.toggle('filled', index < Math.round(fraction * petals));
        flower.append(petal);
      }
      const label = planned ? Math.round(fraction * 100) + '%' : 'No check-ins scheduled';
      card.append(create('h4', name), flower, create('strong', label), create('p', progressText(progress)));
      return card;
    }));
  }

  function drawSharing() {
    get('friend-resolutions-heading').textContent = selectedFriend ? '@' + selectedFriend.username : 'Shared resolutions';
    get('friend-new-resolution').hidden = !selectedFriend;
    drawProgress();
    manageSharing.hidden = !shared?.own.length;
    get('friend-shared-resolutions').hidden = !shared;
    shareStatus.textContent = shared ? '' : selectedFriend ? 'Loading shared resolutions…' : 'Choose a friend to see shared resolutions.';
    const list = get('friend-shared-list');
    if (!shared) {
      list.replaceChildren();
      return;
    }
    get('friend-shared-heading').textContent = 'Shared between you and @' + selectedFriend.username;
    const selections = new Set(shared.shared);
    const pending = new Set(shared.pending);
    const goals = [
      ...shared.own.filter(goal => selections.has(goal.id)).map(goal => ({ goal, pending: pending.has(goal.id) })),
      ...shared.received.map(goal => ({ goal, owner: selectedFriend.id })),
    ];
    list.replaceChildren(...resolutionRows(goals));
  }

  async function refreshSharing() {
    if (active !== 'friend-resolutions' || !selectedFriend) return;
    const id = ++shareRefreshId;
    try {
      const week = dateKey(weekFor(new Date()));
      const params = new URLSearchParams({ friend: selectedFriend.id, week });
      const response = await api('friends/resolutions?' + params, undefined, accountHeader());
      if (id !== shareRefreshId) return;
      if (JSON.stringify({ ...response, week }) === JSON.stringify(shared)) return;
      shared = { ...response, week };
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
    messages.show(friend, active === 'chat');
    get('friend-messages-heading').textContent = friend ? 'Chat with @' + friend.username : 'Chat';
    get('friend-chat-empty').hidden = Boolean(friend) || !email;
    removeFriend.hidden = !friend;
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
    if (active === 'friend-resolutions') drawSharing();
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
    const preferredFriend = active === 'chat' ? chatFriend : active === 'friend-resolutions' ? sharedFriend : undefined;
    const linkedFriend = state?.friends.find(friend => friend.id === preferredFriend);
    if (active === 'chat' && state) chatFriend = undefined;
    if (active === 'friend-resolutions' && state) sharedFriend = undefined;
    selectFriend(linkedFriend || state?.friends.find(friend => friend.id === selectedFriend?.id) || state?.friends[0]);
    const incoming = get('friend-incoming');
    const outgoing = get('friend-outgoing');
    incoming.hidden = !state?.incoming.length;
    outgoing.hidden = !state?.outgoing.length;
    incoming.lastElementChild.replaceChildren(...listRows(state?.incoming || [], { accept: 'Accept', decline: 'Decline' }));
    outgoing.lastElementChild.replaceChildren(...listRows(state?.outgoing || [], { cancel: 'Cancel' }));
    panelStatus.textContent = !email ? (invite ? 'Sign in or create an account to accept your friend invite.' : 'Sign in to add friends.')
      : !state ? 'Loading friends…'
      : state.friends.length ? '' : 'No friends yet. Use Add friend to get started.';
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
      messages.setAccount(account);
      epoch++;
      refreshId++;
      state = undefined;
      sharedFriend = undefined;
      dialog.close();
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
    resolutionsPanel.hidden = selected !== 'friend-resolutions';
    if (changedView && selected) {
      const panel = selected === 'chat' ? chatPanel : resolutionsPanel;
      if (friendsPanel.parentElement !== panel) panel.append(friendsPanel);
      get('friend-chat-content').hidden = selected !== 'chat';
      get('friend-resolution-content').hidden = selected !== 'friend-resolutions';
    }
    if (changedView || changedAccount) draw();
    if (selected && (changedView || changedAccount)) void refresh();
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
  removeFriend.onclick = () => {
    const friend = selectedFriend;
    if (!friend || !window.confirm('Remove @' + friend.username + '? You’ll both keep personal copies of resolutions you accepted.')) return;
    void perform(removeFriend, panelStatus, async current => {
      await call('remove', { id: friend.id });
      if (current !== epoch) return;
      if (state) {
        state.friends = state.friends.filter(item => item.id !== friend.id);
        draw();
      }
      await refresh();
      if (current === epoch) panelStatus.textContent = '@' + friend.username + ' was removed.';
    });
  };
  manageSharing.onclick = () => {
    if (!shared || !selectedFriend) return;
    const choices = get('friend-share-choices');
    const current = new Set(shared.shared);
    const pending = new Set(shared.pending);
    const labels = shared.own.map(goal => {
      const label = create('label', '');
      const check = document.createElement('input');
      check.type = 'checkbox';
      check.name = 'goal';
      check.value = goal.id;
      check.checked = current.has(goal.id);
      check.disabled = check.checked && !pending.has(goal.id);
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
    const goals = [...get('friend-share-choices').querySelectorAll('input:checked')].map(input => input.value);
    const button = shareForm.querySelector('[type="submit"]');
    void perform(button, get('friend-share-error'), async current => {
      const result = await call('share', { friend, goals });
      if (current !== epoch || friend !== selectedFriend?.id) return;
      shareRefreshId++;
      shared = result;
      drawSharing();
      shareDialog.close();
      void refreshSharing();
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
  setInterval(() => { if (active && !document.hidden) void refreshSharing(); }, 5_000);
  function showNewResolution(friendId) {
    sharedFriend = friendId;
    if (state && active === 'friend-resolutions') draw();
    void refreshSharing();
  }

  function openChat(friendId) {
    chatFriend = friendId;
    get('chat-tab').click();
    if (chatFriend && state) draw();
  }

  return { show, showNewResolution, openChat, promptInvite, hasInvite: () => Boolean(invite) };
}
