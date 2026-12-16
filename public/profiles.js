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

export function setupProfiles({ get, api, accountHeader, element, pendingSaves }) {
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
    const headers = accountHeader();
    const params = new URLSearchParams({ username: handle, today: dateKey(new Date()) });
    content.replaceChildren();
    status.textContent = 'Loading profile…';
    try {
      await pendingSaves();
      if (version !== revision) return;
      const user = await api('friends/member?' + params, undefined, headers);
      if (version !== revision) return;
      status.textContent = '';
      const { username, own, followers, following, viewerName } = user;
      get('member-title').textContent = own ? 'My profile' : 'Profile';
      async function save(action, data) {
        if (version !== revision) return;
        status.textContent = 'Saving…';
        content.inert = true;
        try {
          await api('friends/' + action, data, headers);
          if (version === revision) await load(handle);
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
        get('my-profile').classList.toggle('needs-picture', !user.hasAvatar);
        if (!user.hasAvatar) identity.append(element('p', 'picture-reminder', 'Add a profile picture so friends can recognize you.'));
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
      } else if (viewerName) {
        const followed = followers.includes(viewerName);
        actions.append(button(followed ? 'Unfollow' : 'Follow', () => save('follow', { username, follow: !followed }), 'button primary'));
      }
      if (!viewerName) actions.append(button('Choose username', () => { location.hash = 'settings'; }));
      identity.append(actions);
      if (own) identity.append(element('p','member-note','Signed-in members can see your picture and connections. Only friends can see resolutions you share.'));
      const stats = element('div','member-stats');
      const people = element('div','member-people');
      for (const [label, names] of [['Followers',followers],['Following',following]]) {
        const stat = button(label, () => {
          const expand = stat.getAttribute('aria-expanded') !== 'true';
          for (const item of stats.children) item.setAttribute('aria-expanded','false');
          stat.setAttribute('aria-expanded',String(expand));
          people.replaceChildren();
          if (expand) people.append(...(names.length ? names.map(handleLink) : ['No one yet']));
        }, 'member-stat');
        stat.setAttribute('aria-expanded','false');
        stat.prepend(element('strong','',String(names.length)));
        stats.append(stat);
      }
      identity.append(stats, people);
      goals.append(element('h2','','Current resolutions'));
      if (!user.goals.length) goals.append(element('p','member-note', user.canView ?
        (own ? 'No active resolutions yet.' : 'No active resolutions shared.') : 'Resolutions are visible to friends only.'));
      for (const goal of user.goals) {
        const row = element('div','member-goal');
        row.append(element('strong','',goal.title),element('small','',goal.category));
        goals.append(row);
      }
      if (own) {
        const archive = element('section', 'member-resolutions card');
        archive.append(element('h2', '', 'Completed resolutions'));
        const dates = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' });
        if (!user.completed.length) archive.append(element('p', 'member-note', 'Resolutions appear here after their end date.'));
        for (const goal of user.completed) {
          const row = element('div', 'member-goal');
          const title = element('div');
          title.append(element('strong', '', goal.title), element('div', 'member-end', 'Ended ' + dates.format(parseDate(goal.end))));
          row.append(title);
          if (goal.category) row.append(element('small', '', goal.category));
          archive.append(row);
        }
        lists.append(archive);
      }
    } catch (error) { if (version === revision) status.textContent = error.message; }
  }
}
