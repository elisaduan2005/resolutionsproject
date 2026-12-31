import { ask, loading, notify } from './ui.js';
import { medals } from './medals.js';
import { dateKey, parseDate } from './schedule.js';

export function portrait(username, hasPhoto = true) {
  const badge = document.createElement('span');
  badge.className = 'portrait';
  badge.setAttribute('aria-hidden', 'true');
  badge.textContent = username?.[0]?.toUpperCase() || '✿';
  if (username && hasPhoto) {
    const image = new Image();
    image.alt = '';
    image.loading = 'lazy';
    image.onerror = () => image.remove();
    image.src = '/api/friends/avatar?username=' + encodeURIComponent(username);
    badge.append(image);
  }
  return badge;
}

export function handleLink(username) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'handle-link';
  button.dataset.profile = username;
  button.textContent = '@' + username;
  return button;
}

// Only use on text composed from account handles, never on user-authored messages.
export function linkHandles(node) {
  const parts = node.textContent.split(/@([a-z0-9_]{3,24})/g);
  node.replaceChildren(...parts.map((part, i) => i % 2 ? handleLink(part) : part));
  return node;
}

async function cropPicture(file) {
  if (!['image/jpeg','image/png','image/webp'].includes(file.type) || file.size > 12_000_000)
    throw new Error('Choose a JPEG, PNG or WebP under 12 MB.');
  const image = await createImageBitmap(file);
  try {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 320;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = 'white';
    ctx.fillRect(0, 0, 320, 320);
    const side = Math.min(image.width, image.height);
    ctx.drawImage(image, (image.width-side)/2, (image.height-side)/2, side, side, 0, 0, 320, 320);
    return canvas.toDataURL('image/jpeg', .85).split(',')[1];
  } finally { image.close(); }
}

export function profilePicture(hasAvatar) {
  const profile = document.getElementById('my-profile');
  profile.classList.toggle('needs-picture', !hasAvatar);
  for (const target of document.querySelectorAll('.account-picture')) {
    target.querySelector('img')?.remove();
    if (hasAvatar) {
      const photo = new Image();
      photo.alt = '';
      photo.src = '/api/friends/avatar';
      photo.onerror = () => photo.remove();
      target.append(photo);
    }
  }
}

export function setupProfiles({ get, api, chooseUsername, accountHeader, element, icon, medalTile, pendingSaves, syncCompletion, confirmRemoval }) {
  const viewer = get('picture-viewer');
  function expandPhoto(image) {
    const large = viewer.querySelector('img');
    large.src = image.currentSrc || image.src;
    large.alt = image.alt || 'Profile picture';
    viewer.showModal();
  }
  viewer.onkeydown = event => {
    if (event.key === 'Escape') {
      event.preventDefault();
      viewer.close();
    }
  };
  viewer.onclick = event => {
    if (event.target === viewer) viewer.close();
  };
  viewer.onclose = () => viewer.querySelector('img').removeAttribute('src');
  document.addEventListener('click', event => {
    const image = event.target.closest('.portrait img, .chat-avatar img, .progress-ring img, .account-picture img');
    if (!image || image.closest('#my-profile')) return;
    event.preventDefault();
    event.stopPropagation();
    expandPhoto(image);
  }, true);

  const content = get('member-content');
  const status = get('member-status');
  document.addEventListener('click', event => {
    const menu = content.querySelector('.picture-options[open]');
    if (menu && !menu.contains(event.target)) menu.open = false;
  });
  let revision = 0;
  const button = (label, action, style = 'button outline') => {
    const node = element('button', style, label);
    node.type = 'button';
    node.onclick = action;
    return node;
  };
  document.addEventListener('click', event => {
    const link = event.target.closest('[data-profile]');
    if (!link) return;
    event.preventDefault();
    const path = link.dataset.profile ? '#profile/@' + link.dataset.profile : '#profile';
    // Keep any open form and its unsaved inputs intact.
    if (link.closest('dialog')) window.open(path, '_blank', 'noopener');
    else location.hash = path;
  });

  return function showMember(handle) {
    revision++;
    content.replaceChildren();
    if (handle === null) return;
    get('member-title').textContent = handle ? 'Profile' : 'My profile';
    get('member-title').focus({ preventScroll: true });
    void load(handle);
  };

  async function load(handle) {
    const version = ++revision;
    const profileHash = location.hash;
    const headers = accountHeader();
    const params = new URLSearchParams({ username: handle, today: dateKey(new Date()) });
    content.replaceChildren();
    loading(status, 'Loading profile');
    try {
      await pendingSaves();
      if (version !== revision) return;
      const user = await api('friends/member?' + params, undefined, headers);
      if (version !== revision) return;
      status.textContent = '';
      const { username, own, friends, friendCount, viewerName } = user;
      get('member-title').textContent = own ? 'My profile' : 'Profile';
      async function save(action, data) {
        if (version !== revision) return;
        status.textContent = 'Saving…';
        content.inert = true;
        try {
          const result = await api('friends/' + action, data, headers);
          if (action === 'delete-completion') syncCompletion(headers, result);
          if (action === 'request' && version === revision) {
            notify(result.accepted ? 'You’re now friends with @' + username + '.' : 'Friend request sent to @' + username + '.');
          }
          if (version !== revision) return;
          if (action === 'delete-completion') {
            notify('Resolution deleted.', result.undo && (async () => {
              await pendingSaves();
              const restored = await api('friends/restore-resolution', { undo:result.undo }, headers);
              syncCompletion(headers, restored);
              if (!get('member-page').hidden && location.hash === profileHash) await load(handle);
            }));
          } else if (action === 'avatar') notify(data.avatar ? 'Picture saved.' : 'Picture removed.');
          await load(handle);
        } catch (error) {
          if (version === revision) status.textContent = error.message;
        } finally { if (version === revision) content.inert = false; }
      }
      content.inert = false;
      const badge = element(user.hasAvatar ? 'button' : 'div', 'member-avatar', username?.[0].toUpperCase() || '✿');
      if (user.hasAvatar) {
        const img = new Image();
        img.alt = username ? '@' + username : 'Profile picture';
        badge.type = 'button';
        badge.setAttribute('aria-label', 'Expand profile picture');
        badge.setAttribute('aria-haspopup', 'dialog');
        badge.onclick = () => expandPhoto(img);
        img.src = '/api/friends/avatar?username=' + encodeURIComponent(username || '');
        badge.replaceChildren(img);
      }
      const since = new Date(user.since * 1000);
      const date = since.toLocaleDateString(undefined, { month:'short', day:'numeric', year:'numeric' });
      const days = Math.max(0, Math.floor((Date.now()-since.getTime()) / 86400000));
      const duration = days === 1 ? '1 day' : days + ' days';
      const joined = user.legacy
        ? 'Member since at least ' + date + (days ? ' · ' + duration + ' or more' : '')
        : 'Joined ' + date + ' · ' + (days ? duration : 'First day');
      const identity = element('section', 'member-identity card');
      const goals = element('section', 'member-resolutions card');
      const lists = element('div', 'member-lists');
      lists.append(goals);
      content.append(identity, lists);
      const photo = element('div', 'profile-photo');
      photo.append(badge);
      identity.append(photo, element('h2', '', username ? '@' + username : 'Welcome to Resolve'),
        element('p', 'member-note', joined));
      const actions = element('div','member-actions');
      if (own) {
        profilePicture(user.hasAvatar);
        const input = element('input');
        input.type = 'file';
        input.hidden = true;
        input.accept = 'image/png,image/jpeg,image/webp';
        input.onchange = async () => {
          const file = input.files[0];
          if (!file) return;
          try { await save('avatar', { avatar: await cropPicture(file) }); }
          catch (error) { if (version === revision) status.textContent = error instanceof DOMException ? 'Cannot open this picture.' : error.message; }
        };
        const camera = element('details', 'picture-options');
        const trigger = element('summary');
        trigger.title = user.hasAvatar ? 'Change picture' : 'Add picture';
        trigger.setAttribute('aria-label', trigger.title);
        trigger.innerHTML = '<svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round"><path d="M4 7h3l2-3h6l2 3h3a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2Z"/><circle cx="12" cy="13" r="4"/></svg>';
        const choose = () => {
          camera.open = false;
          input.value = '';
          input.click();
        };
        camera.append(trigger);
        if (user.hasAvatar) {
          const menu = element('div', 'picture-menu');
          menu.append(button('Change picture', choose, 'picture-change'),
            button('Remove picture', async () => {
              camera.open = false;
              if (await ask('Your initial will appear in place of your photo.', 'Remove picture')) {
                await save('avatar', { avatar:null });
              }
            }, 'picture-remove'));
          camera.append(menu);
          camera.onkeydown = event => {
            if (event.key === 'Escape') {
              camera.open = false;
              trigger.focus();
            }
          };
          camera.onfocusout = event => {
            if (event.relatedTarget && !camera.contains(event.relatedTarget)) camera.open = false;
          };
        } else {
          trigger.onclick = event => { event.preventDefault(); choose(); };
        }
        photo.append(input, camera);
      } else if (user.friendId) {
        const remove = button('Remove friend', () => confirmRemoval(
          { id:user.friendId, username }, remove, status, async message => {
            notify(message);
            if (version === revision) await load(handle);
          }
        ), 'button outline profile-remove');
        actions.append(remove);
      } else if (!user.canView) {
        const label = user.request === 'received' ? 'Accept request' : user.request === 'sent' ? 'Request sent' : 'Send friend request';
        const add = button(label, async () => {
          if (!viewerName && !await chooseUsername({ refreshPage:false })) return;
          await save('request', { username });
        }, 'button primary send-request');
        add.disabled = user.request === 'sent';
        actions.append(add);
      }
      if (own && !viewerName) actions.append(button('Choose username', chooseUsername));
      if (actions.childElementCount) identity.append(actions);
      const count = element('strong', '', String(friendCount));
      const friendHeader = element('div', 'friend-heading');
      const people = element('div', 'member-people');
      const showFriends = user.canView && friends.length > 0;
      const stat = element(showFriends ? 'button' : 'div', 'member-stat');
      stat.append('Friends', count);
      friendHeader.append(stat);
      if (own) friendHeader.append(button('+ Add friend', () => { location.hash = 'add-friend'; }, 'profile-add'));
      if (showFriends) {
        stat.type = 'button';
        stat.setAttribute('aria-expanded', 'true');
        stat.setAttribute('aria-controls', 'profile-friends');
        people.id = 'profile-friends';
        for (const name of friends) {
          const link = handleLink(name);
          link.prepend(portrait(name));
          people.append(link);
        }
        stat.onclick = () => {
          people.hidden = !people.hidden;
          stat.setAttribute('aria-expanded', String(!people.hidden));
        };
      }
      identity.append(friendHeader, people);
      if (own) {
        const requests = element('section');
        requests.id = 'friend-pending';
        const pending = user.pending ?? [];
        const count = element('h2', '', pending.length + (pending.length === 1 ? ' pending request' : ' pending requests'));
        count.id = 'request-count';
        count.setAttribute('aria-live', 'polite');
        requests.append(count);
        for (const sent of [false, true]) {
          const rows = pending.filter(item => item.sent === sent);
          if (!rows.length) continue;
          const group = element('div');
          group.id = sent ? 'requests-sent' : 'requests-received';
          group.append(element('h3', '', sent ? 'Sent' : 'Received'));
          for (const {id, username} of rows) {
            const row = element('div', 'profile-request');
            row.append(handleLink(username));
            if (sent) row.append(button('Cancel', () => save('cancel', {id})));
            else row.append(
              button('Accept', () => save('accept', {id}), 'button primary'),
              button('Decline', () => save('decline', {id}), 'button outline friend-request-decline')
            );
            group.append(row);
          }
          requests.append(group);
        }
        if (pending.length) identity.append(requests);
      }
      if (own) identity.append(element('p','member-note','Friends can see your friend list, earned medals and shared resolutions.'));
      function heading(text, count) {
        const title = element('h2','',text);
        title.append(element('span','resolution-count',String(count)));
        return title;
      }
      if (user.canView) {
        const earned = medals.filter(medal => user.medals?.includes(medal.id));
        const awards = element('section', 'member-resolutions card');
        awards.append(heading('Earned medals', earned.length));
        const list = element('ul', 'member-medals');
        for (const medal of earned) list.append(medalTile(medal, true));
        awards.append(earned.length ? list : element('p', 'member-note', 'No medals earned yet.'));
        lists.append(awards);
      }
      goals.append(heading('Current resolutions',user.goals.length));
      if (!user.goals.length) goals.append(element('p','member-note', user.canView ?
        (own ? 'No active resolutions yet.' : 'No active resolutions shared.') : 'Resolutions are visible to friends only.'));
      for (const goal of user.goals) {
        const row = element('div','member-goal');
        row.append(icon(goal.category), element('strong','',goal.title),element('small','',goal.category));
        goals.append(row);
      }
      if (own) {
        const archive = element('section', 'member-resolutions card');
        archive.append(heading('Completed resolutions',user.completed.length));
        const dates = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' });
        if (!user.completed.length) archive.append(element('p', 'member-note', 'Resolutions appear here after their end date.'));
        for (const goal of user.completed) {
          const row = element('div', 'member-goal');
          const title = element('div');
          title.append(element('strong', '', goal.title), element('div', 'member-end', 'Ended ' + dates.format(parseDate(goal.end))));
          row.append(icon(goal.category), title);
          if (goal.category) row.append(element('small', '', goal.category));
          const remove = button('Delete', async () => {
            if (await ask('“' + goal.title + '” and its check-ins will be removed from your profile, Progress and any synced Resolve calendar. Shared challenges will end for you. Other participants keep their progress.', 'Delete resolution'))
              return save('delete-completion', { key: goal.key, today: params.get('today') });
          }, 'delete-completion');
          remove.setAttribute('aria-label', 'Delete ' + goal.title + ' and its check-ins');
          remove.title = 'Delete resolution';
          remove.innerHTML = '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7m4-7v7"/></svg><span>Delete</span>';
          row.append(remove);
          archive.append(row);
        }
        if (user.completed.length > 3) {
          const extra = [...archive.querySelectorAll('.member-goal')].slice(3);
          const more = button('', () => toggle(extra[0].hidden), 'archive-toggle');
          function toggle(expanded) {
            for (const row of extra) row.hidden = !expanded;
            more.setAttribute('aria-expanded', String(expanded));
            more.textContent = expanded ? 'Show less' : 'Show all ' + user.completed.length;
          }
          toggle(false);
          archive.append(more);
        }
        const fold = element('details', 'archive-fold');
        fold.open = true;
        const summary = element('summary');
        summary.append(archive.firstElementChild);
        fold.append(summary, ...archive.childNodes);
        archive.append(fold);
        lists.append(archive);
      }
    } catch (error) { if (version === revision) status.textContent = error.message; }
  }
}
