import { setupFlowers } from './flowers.js';
import { dateKey, resolutionStatus, weekFor } from './schedule.js';

const $ = selector => document.querySelector(selector);
const site = location.protocol === 'chrome-extension:' ? 'https://resolutionsproject.onrender.com' : location.origin;
for (const link of document.querySelectorAll('.brand, #open')) link.href = site + '/';
const shortcuts = [
  ['Account','myaccount'], ['Maps','maps'], ['Play','play'],
  ['YouTube','www.youtube.com'], ['Search','www','googleg'], ['Gmail','mail'],
  ['Drive','drive'], ['Calendar','calendar'], ['Translate','translate'],
  ['Docs','docs'], ['Sheets','sheets'], ['Meet','meet'], ['Photos','photos']
];
let favorites = shortcuts.slice(0,9).map(([name]) => name);
try {
  const saved = JSON.parse(localStorage.getItem('resolveFavorites'));
  if (Array.isArray(saved) && saved.length && saved.every(name => shortcuts.some(([label]) => label === name))) favorites = [...new Set(saved)];
} catch {}
let editingApps = false;
const editApps = $('#edit-apps');
const pencil = editApps.firstElementChild;
function renderApps() {
  $('#favorites').replaceChildren();
  $('#more-apps').replaceChildren();
  $('#fav-title').textContent = editingApps ? 'Choose favorites' : 'Your favorites';
  editApps.replaceChildren(editingApps ? 'Done' : pencil);
  editApps.title = editingApps ? 'Done' : 'Edit favorites';
  editApps.setAttribute('aria-label',editApps.title);
  for (const [label, host, icon] of shortcuts) {
    const item = document.createElement(editingApps ? 'button' : 'a');
    const favorite = favorites.includes(label);
    if (editingApps) {
      item.setAttribute('aria-pressed', String(favorite));
      item.onclick = () => {
        if (favorites.includes(label)) {
          if (favorites.length === 1) return;
          favorites = favorites.filter(name => name !== label);
        } else favorites.push(label);
        item.setAttribute('aria-pressed', String(favorites.includes(label)));
        try { localStorage.setItem('resolveFavorites', JSON.stringify(favorites)); } catch {}
      };
    } else item.href = 'https://' + (host.includes('.') ? host : host + '.google.com') + '/';
    if (label === 'Account') {
      const face = document.createElement('span');
      face.className = 'account-face';
      for (const child of $('#google-account').children) face.append(child.cloneNode(true));
      item.append(face);
    } else {
      const image = new Image();
      image.alt = '';
      image.src = 'google/' + (icon || label.toLowerCase()) + '.png';
      item.append(image);
    }
    item.append(label);
    $(editingApps || favorite ? '#favorites' : '#more-apps').append(item);
  }
  $('#more-group').hidden = !$('#more-apps').childElementCount;
}
editApps.onclick = () => { editingApps = !editingApps; renderApps(); };
$('#google-apps').ontoggle = event => {
  if (event.newState === 'closed' && editingApps) { editingApps = false; renderApps(); }
};
renderApps();
const portrait = $('#google-account img');
portrait.onerror = () => { portrait.hidden = true; };
portrait.onload = () => { portrait.hidden = false; renderApps(); };
let portraitOwner;
function showAccount(email, hasAvatar) {
  const url = email && hasAvatar ? site + '/api/friends/avatar' : '';
  if (portraitOwner === email && (!url ? !portrait.hasAttribute("src") : portrait.src === url)) return;
  portraitOwner = email;
  portrait.hidden = true;
  if (url) portrait.src = url;
  else portrait.removeAttribute('src');
  renderApps();
}

const flower = setupFlowers(document.createElement('fieldset'), $('#flower'));
flower('Forget-me-not');

const pictures = {alpine:'Alpine dawn', coast:'Golden coast', lake:'Blossom moon',
  beach:'Island breeze',flowers:'Spring petals',city:'Manhattan',paris:'Paris sunset',forest:'Redwood mist',
  village:'Santorini',tulips:'Tulip sunrise',cabin:'Snowy retreat',meadow:'Coastal meadow'};
const scenes = Object.keys(pictures);
const hourSlot = () => Math.floor(Date.now() / 3600000);
let displayedHour = hourSlot();
const dialog = $('#background');
function sidebar(hidden) {
  $('#panel').hidden = hidden;
  document.body.classList.toggle('quiet',hidden);
  const toggle = $('#toggle');
  toggle.ariaExpanded = String(!hidden);
  toggle.title = toggle.ariaLabel = hidden ? 'Show sidebar' : 'Hide sidebar';
  localStorage.resolveQuiet = String(hidden);
}
sidebar(localStorage.resolveQuiet === 'true');
$('#toggle').onclick = () => sidebar(!$('#panel').hidden);
const wall = $('#wall');
let sequence = 0;
async function paint(source) {
  const version = ++sequence;
  let photo;
  if (source.startsWith('data:image/jpeg;base64,')) {
    const bytes = Uint8Array.from(atob(source.split(',')[1]), char => char.charCodeAt(0));
    photo = await createImageBitmap(new Blob([bytes], {type:'image/jpeg'}));
  } else {
    photo = new Image();
    photo.src = source;
    await photo.decode();
  }
  if (version !== sequence) return;
  const scale = Math.min(1, 2400 / Math.max(photo.width, photo.height));
  wall.width = photo.width * scale;
  wall.height = photo.height * scale;
  wall.getContext('2d').drawImage(photo, 0, 0, wall.width, wall.height);
  wall.hidden = false;
}
function select(key) {
  if (key === 'personal' && localStorage.resolvePhoto) paint(localStorage.resolvePhoto);
  else {
    const current = key === 'rotate' ? scenes[hourSlot() % scenes.length] : key;
    paint((Object.hasOwn(pictures,current) ? current : 'alpine') + '.jpg');
  }
  if (key !== 'personal') localStorage.removeItem('resolvePhoto');
  localStorage.resolveScene = key;
  for (const button of $('#choices').children) button.ariaPressed = String(button.value === key);
}
for (const [key,title] of Object.entries({rotate:'Change hourly',...pictures})) {
  const button = document.createElement('button');
  button.value = key;
  if (key !== 'rotate') {
    const image = new Image();
    image.alt = '';
    image.loading = 'lazy';
    image.src = key + '.jpg';
    button.append(image);
  }
  button.append(title);
  button.onclick = () => { select(key); dialog.close(); };
  $('#choices').append(button);
}
// Earlier versions saved alpine automatically even on a first visit.
const savedScene = localStorage.resolveScene === 'aurora' ? 'meadow' : localStorage.resolveScene;
select(!savedScene || (!localStorage.resolveHourly && savedScene === 'alpine') ? 'rotate' : savedScene);
localStorage.resolveHourly = '1';
$('#choose').onclick = () => dialog.showModal();
$('#close').onclick = () => dialog.close();
const picker = $('input[type=file]');
$('#upload').onclick = () => picker.click();
picker.onchange = async () => {
  const file = picker.files[0];
  if (!file) return;
  picker.value = '';
  try {
    if (!['image/png','image/jpeg','image/webp'].includes(file.type) || file.size > 15000000) throw Error();
    const bitmap = await createImageBitmap(file);
    const canvas = document.createElement('canvas');
    const scale = Math.min(1,1920 / Math.max(bitmap.width, bitmap.height));
    canvas.width = bitmap.width * scale;
    canvas.height = bitmap.height * scale;
    canvas.getContext('2d').drawImage(bitmap,0,0,canvas.width,canvas.height);
    bitmap.close();
    localStorage.resolvePhoto = canvas.toDataURL('image/jpeg',.83);
    select('personal');
    dialog.close();
  } catch {
    $('#note').textContent = 'Try a smaller JPG, PNG or WebP under 15 MB.';
  }
};

async function api(path, email, data) {
  const headers = email ? {'X-Resolve-Account':encodeURIComponent(email)} : {};
  if (data) headers['Content-Type'] = 'application/json';
  const result = await fetch(site + '/api/' + path, {
    credentials:'include', headers, redirect:'error', signal:AbortSignal.timeout(15000),
    method:data ? 'POST' : 'GET', body:JSON.stringify(data)
  });
  if (!result.ok) throw Error();
  return result.json();
}

const applause = $('#applause');
$('#dismiss').onclick = () => applause.close();
function showKudos(person,email,day) {
  $('#friendTitle').textContent = 'Kudos for @' + person.username;
  $('#completed').replaceChildren();
  const status = applause.querySelector('[role=status]');
  status.textContent = 'Give kudos once per goal each week.';
  for (const goal of person.goals.filter(item => item.state === 'done')) {
    const button = document.createElement('button');
    button.className = 'button outline';
    const update = liked => {
      button.disabled = liked;
      button.textContent = (liked ? '♥ Sent · ' : '♡ Give kudos · ') + goal.title;
    };
    update(goal.liked);
    button.onclick = async () => {
      button.disabled = true;
      try {
        await api('friends/kudos',email,{friend:person.id,goal:goal.id,host:goal.host,
          week:dateKey(weekFor(new Date(day+'T12:00:00'))),day,liked:true});
        goal.liked = true;
        update(true);
        if (button.isConnected) status.textContent = 'Kudos sent!';
        refresh();
      } catch {
        update(false);
        if (button.isConnected) status.textContent = 'Could not send kudos. Please try again.';
      }
    };
    $('#completed').append(button);
  }
  applause.showModal();
}
function celebrate() {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  for (let i=0; i<72; i++) {
    const piece = document.createElement('i');
    piece.className = 'petal';
    document.body.append(piece);
    const x = Math.random()*100;
    piece.animate([
      {transform:'translate('+x+'vw,-4vh)'},
      {transform:'translate('+(x+Math.random()*20-10)+'vw,104vh) rotate(680deg)'}
    ],{duration:1500+Math.random()*1100,delay:Math.random()*500}).onfinish = () => piece.remove();
  }
}
function leaders({activity,self,received}, tasks,email,day) {
  const count = received?.reduce((sum,goal) => sum + goal.kudos,0);
  $('#received').textContent = count ? '♥  '+count+' kudos received this week' : '';
  const visible = tasks.filter(item => item.goal.friendsVisible !== false);
  const entries = [{...self,me:true,goals:visible}, ...activity].map(person => {
    const due = person.goals.filter(goal => goal.state !== 'off');
    return {...person,score:due.length ? due.filter(goal => goal.state === 'done').length / due.length : -1};
  }).sort((a,b) => b.score - a.score);
  let rank;
  const rows = [];
  entries.forEach(({score,username,hasAvatar,me},index) => {
    if (!index || entries[index-1].score !== score) rank = index + 1;
    if (index >= 3 && !me) return;
    const row = document.createElement('li');
    if (me) row.className = 'self';
    const name = me ? 'You' : username;
    const initial = document.createElement('span');
    initial.textContent = name[0].toUpperCase();
    const avatar = new Image();
    if (hasAvatar) {
      avatar.alt = '';
      avatar.onerror = () => avatar.replaceWith(initial);
      avatar.src = site + '/api/friends/avatar?username=' + encodeURIComponent(username);
    }
    const percent = document.createElement('b');
    percent.textContent = score < 0 ? '–' : Math.round(score * 100) + '%';
    row.append(score < 0 ? '–' : String(rank),hasAvatar ? avatar : initial,name,percent);
    if (!me && score > 0) {
      const heart = document.createElement('button');
      heart.className = 'heart';
      heart.textContent = entries[index].goals.some(g => g.state === 'done' && !g.liked) ? '♡' : '♥';
      heart.title = heart.ariaLabel = 'Kudos for @'+username;
      heart.onclick = () => showKudos(entries[index],email,day);
      row.append(heart);
    }
    rows.push(row);
  });
  $('ol').replaceChildren(...rows);
  $('#ranking').hidden = false;
}

let busy = false;
let snapshot;
const alert = $('[role=alert]');
function clear(message) {
  snapshot = undefined;
  $('#tasks').replaceChildren();
  $('ol').replaceChildren();
  $('#ranking').hidden = $('progress').hidden = true;
  $('#summary').textContent = message;
  flower('Forget-me-not');
}
async function refresh(change) {
  if (busy || (!change && document.hidden)) return;
  busy = true;
  const now = new Date();
  const day = dateKey(now);
  try {
    if (change) {
      for (const input of document.querySelectorAll("#tasks input")) input.disabled = true;
      if (day !== change.day) throw Error();
      await api('friends/' + (change.owner ? 'challenge-check' : 'daily-check'),change.email,
        {goal:change.goal,owner:change.owner,day,checked:change.checked});
    }
    const {email,hasAvatar,tracker,theme,appearance,flower:name} = await api('session');
    showAccount(email, hasAvatar);
    alert.textContent = '';
    $('#open').href = site + (email ? '/' : location.protocol === 'chrome-extension:' ? '/?setup=chrome' : '/?signin=1');
    $('#open').textContent = email ? 'Open Resolve ↗' : 'Sign in or create account ↗';
    if (!email) return clear('Sign in to see your goals and friends.');
    document.documentElement.dataset.theme = theme === 'white' ? 'pink' : theme;
    document.documentElement.classList.toggle('dark',appearance === 'dark' ||
      (appearance === 'auto' && (now.getHours() >= 20 || now.getHours() < 7)));
    flower(name);
    const query = new URLSearchParams({day,today:day,week:dateKey(weekFor(now))});
    const [{received},board] = await Promise.all([
      api('friends/weekly-shares',email),api('friends/activity?' + query,email).catch(() => null)
    ]);
    const tasks = [...tracker.goals.filter(Boolean).map(goal => ({goal,checks:tracker.checks[goal.id]})), ...received]
      .map(({goal,checks,owner}) => ({goal,owner,state:resolutionStatus(now,goal,checks,day)}))
      .filter(item => item.state !== 'off');
    const key = JSON.stringify([day,email,tasks,board]);
    if (!change && key === snapshot) return;
    const done = tasks.filter(item => item.state === 'done').length;
    $('#summary').textContent = tasks.length ? done + ' of ' + tasks.length + ' complete' : 'No goals due today.';
    $('progress').hidden = !tasks.length;
    $('progress').max = tasks.length || 1;
    $('progress').value = done;
    const focus = [...$('#tasks').children].indexOf(document.activeElement?.parentNode);
    $('#tasks').replaceChildren(...tasks.map(({goal,owner,state}) => {
      const label = document.createElement('label');
      const input = document.createElement('input');
      input.type = 'checkbox';
      input.checked = state === 'done';
      input.onchange = () => {
        if (busy) { input.checked = !input.checked; return; }
        refresh({email,goal:goal.id,owner,day,checked:input.checked});
      };
      label.append(input,goal.title);
      return label;
    }));
    $('#tasks').children[focus]?.firstChild.focus({preventScroll:true});
    if (board) leaders(board,tasks,email,day);
    else {
      $('#ranking').hidden = true;
      alert.textContent = 'Leaderboard temporarily unavailable.';
    }
    if (change?.checked && change.email === email && tasks.length && done === tasks.length) celebrate();
    snapshot = key;
  } catch {
    clear(change ? 'Could not confirm your check-in.' : 'Unable to load today’s goals.');
    const retry = document.createElement('button');
    retry.className = 'button outline';
    retry.textContent = 'Refresh';
    retry.onclick = () => refresh();
    alert.replaceChildren(retry);
  } finally { busy = false; }
}
let current;
function tick() {
  const date = new Date();
  $('time').textContent = date.toLocaleTimeString('en-US',{hour:'numeric',minute:'2-digit',hour12:true}).replace(/[^0-9:]/g,'');
  $('#date').textContent = date.toLocaleDateString('en-US',{weekday:'long',month:'short',day:'numeric'});
  if (displayedHour !== hourSlot()) {
    displayedHour = hourSlot();
    if (localStorage.resolveScene === 'rotate') select('rotate');
  }
  if (current !== dateKey(date)) {
    current = dateKey(date);
    refresh();
  }
}
document.addEventListener('visibilitychange', () => { if (!document.hidden) { tick(); refresh(); } });
tick();
setInterval(tick,1000);
setInterval(() => refresh(),30000);
