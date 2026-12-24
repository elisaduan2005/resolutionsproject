import { loading, notify } from './ui.js';
import { dateKey, parseDate } from './schedule.js';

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

export function setupProfiles({ get, api, accountHeader, element, icon, pendingSaves }) {
  const content = get('member-content');
  const status = get('member-status');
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
          await api('friends/' + action, data, headers);
          if (version !== revision) return;
          if (action === 'hide-completion') {
            notify('Removed from profile.', async () => {
              await api('friends/restore-completion', { key:data.key }, headers);
              if (!get('member-page').hidden && location.hash === profileHash) await load(handle);
            });
          } else if (action === 'avatar') notify(data.avatar ? 'Picture saved.' : 'Picture removed.');
          await load(handle);
        } catch (error) {
          if (version === revision) status.textContent = error.message;
        } finally { if (version === revision) content.inert = false; }
      }
      content.inert = false;
      const badge = element('div', 'member-avatar', username?.[0].toUpperCase() || '✿');
      if (user.hasAvatar) {
        const img = new Image();
        img.alt = 'Profile picture';
        img.src = '/api/friends/avatar?username=' + encodeURIComponent(username || '');
        badge.replaceChildren(img);
      }
      const since = new Date(user.since * 1000);
      const date = since.toLocaleDateString(undefined, { month:'short', day:'numeric', year:'numeric' });
      const days = Math.max(0, Math.floor((Date.now()-since.getTime()) / 86400000));
      const duration = days === 1 ? '1 day' : days + ' days';
      const joined = user.legacy ? 'Member since at least ' + date :
        'Joined ' + date + ' · ' + (days ? duration : 'First day');
      const identity = element('section', 'member-identity card');
      const goals = element('section', 'member-resolutions card');
      const lists = element('div', 'member-lists');
      lists.append(goals);
      content.append(identity, lists);
      identity.append(badge, element('h2', '', username ? '@' + username : 'Welcome to Resolve'),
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
        actions.append(input, button(user.hasAvatar ? 'Change picture' : 'Add picture', () => input.click()));
        if (user.hasAvatar) actions.append(button('Remove', () => save('avatar', { avatar:null })));
      } else if (viewerName && !user.canView) {
        const label = user.request === 'received' ? 'Accept request' : user.request === 'sent' ? 'Request sent' : 'Add friend';
        const add = button(label, () => save('request', { username }), 'button primary');
        add.disabled = user.request === 'sent';
        actions.append(add);
      }
      if (!viewerName) actions.append(button('Choose username', () => { location.hash = 'settings'; }));
      if (actions.childElementCount) identity.append(actions);
      const count = element('strong', '', String(friendCount));
      const label = friendCount === 1 ? 'friend' : 'friends';
      const people = element('div', 'member-people');
      const stat = element(own ? 'button' : 'div', 'member-stat');
      stat.append(count, document.createTextNode(label));
      if (own) {
        stat.type = 'button';
        stat.setAttribute('aria-expanded', 'false');
        stat.setAttribute('aria-controls', 'profile-friends');
        people.id = 'profile-friends';
        people.hidden = true;
        people.append(...friends.map(handleLink));
        people.append(button('+ Add friend', () => { location.hash = 'add-friend'; }, 'profile-add'));
        stat.onclick = () => {
          people.hidden = !people.hidden;
          stat.setAttribute('aria-expanded', String(!people.hidden));
        };
      }
      identity.append(stat, people);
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
        identity.append(requests);
      }
      if (own) identity.append(element('p','member-note','Only you can see your friend list. Friends can see resolutions you share.'));
      function heading(text, count) {
        const title = element('h2','',text);
        title.append(element('span','resolution-count',String(count)));
        return title;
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
          const remove = button('Delete', () => {
            if (confirm('Delete “' + goal.title + '” from your profile? Your check-ins will stay in Progress.'))
              return save('hide-completion', { key: goal.key, today: params.get('today') });
          }, 'delete-completion');
          remove.setAttribute('aria-label', 'Delete ' + goal.title + ' from profile');
          const options = element('details', 'completion-options');
          const summary = element('summary', '', '•••');
          summary.setAttribute('aria-label', 'Options for ' + goal.title);
          options.append(summary, remove);
          row.append(options);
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
