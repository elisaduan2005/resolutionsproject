import { addDays, checkInCount, dateKey, endDate, occurrenceKey, parseDate, progressText, setCheckInCount, trackerStats, weekFor } from './schedule.js';
import { createFriendsUI } from './friends.js';
import { compressPhoto } from './friend-messages.js';
import { medals as medalCatalog } from './medals.js';

const get = id => document.getElementById(id);
const goalForm = get('goal-form');
const accountForm = get('account-form');
const categories = {
  Personal: ['#9670e7', '#eee5ff'],
  Health: ['#2caf85', '#ddf8ee'],
  Social: ['#e081af', '#ffe9f4'],
  Academic: ['#5688e9', '#e6eeff'],
  Monetary: ['#d89e37', '#fff1d5'],
  Work: ['#528e9d', '#e1f2f5'],
};
const icons = {
  'All resolutions': 'M4 4h6v6H4z M14 4h6v6h-6z M4 14h6v6H4z M14 14h6v6h-6z',
  Personal: 'M6 10C4 7 4 2 7 2c2 0 3 5 3 7h4c0-2 1-7 3-7 3 0 3 5 1 8 2 1 3 3 3 5 0 4-3 6-9 6s-9-2-9-6c0-2 1-4 3-5z M8 14h.1 M16 14h.1 M11 17h2',
  Health: 'M5 12 4 4l5 4 3-1 3 1 5-4-1 8c2 5-1 8-7 8s-9-3-7-8z M8 13h.1 M16 13h.1 M11 16l1 1 1-1 M2 15l4 1 M22 15l-4 1',
  Social: 'M4 14c1-5 5-8 10-6 1-2 3-3 6-3-1 2-1 4 0 6 0 5-4 8-9 8-4 0-7-2-7-5z M4 14H2 M8 13h.1 M12 13c1 2 3 2 4 0',
  Academic: 'M5 8 4 4l4 2a10 10 0 0 1 8 0l4-2-1 4v7a7 7 0 0 1-14 0z M11 11a2 2 0 1 1-4 0 2 2 0 0 1 4 0z M17 11a2 2 0 1 1-4 0 2 2 0 0 1 4 0z M11 15l1 2 1-2',
  Work: 'M5 8 3 3l5 3 4-1 4 1 5-3-2 5c2 3 2 6-1 8l-6 4-6-4c-3-2-3-5-1-8z M8 11h.1 M16 11h.1 M10 15l2 2 2-2',
  Monetary: 'M5 9a3 3 0 1 1 3-3c2-1 6-1 8 0a3 3 0 1 1 3 3c2 2 2 6 0 8-3 4-11 4-14 0-2-2-2-6 0-8z M8 12h.1 M16 12h.1 M14 16a2 1.5 0 1 1-4 0 2 1.5 0 0 1 4 0z',
};
const repeatLabels = { flex: 'Once per week', daily: 'Every day', alternate: 'Every two days' };
const longWeekday = new Intl.DateTimeFormat(undefined, { weekday: 'long' });
const viewNames = { week: 'Weekly', month: 'Monthly', year: 'Yearly' };
const monthFormat = new Intl.DateTimeFormat(undefined, { month: 'long', year: 'numeric' });
const durations = { week: 'Week', month: 'Month', quarter: 'Quarter', half: 'Half a year', year: 'Year', custom: 'Custom' };
const today = new Date();
const todayKey = dateKey(today);
const thisMonday = addDays(today, -((today.getDay() + 6) % 7));
const rangeFormat = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' });
const weekdayFormat = new Intl.DateTimeFormat(undefined, { weekday: 'short' });
const weekFormat = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
const guestKey = 'resolve-guest-v1';

function sampleTracker() {
  const samples = [
    ['Read 20 pages', 'Personal', 'month', 0],
    ['Go for a long walk', 'Health', 'quarter', 0],
    ['Call a friend', 'Social', 'month'],
    ['Review class notes', 'Academic', 'half'],
    ['Put $25 into savings', 'Monetary', 'year'],
  ];
  const goals = samples.map(([title, category, duration], index) => ({
    id: 'sample-' + index, title, category, duration, start: dateKey(thisMonday),
  }));
  const checks = Object.fromEntries(goals.flatMap((goal, index) =>
    samples[index][3] === undefined ? [] : [[goal.id, { [dateKey(thisMonday)]: dateKey(addDays(thisMonday, samples[index][3])) }]]
  ));
  return { goals, checks };
}

function guestTracker() {
  try { return JSON.parse(localStorage.getItem(guestKey)) || sampleTracker(); }
  catch { return sampleTracker(); }
}

let tracker = guestTracker();
let email = '';
let offset = 0;
let view = 'week';
const calendarReturn = new URLSearchParams(location.search);
let plannerTab = calendarReturn.has('calendar') || calendarReturn.has('calendarError') || calendarReturn.has('calendarSyncError') ? 'calendar' : 'check-in';
let chatLink = location.hash.match(/^#chat(?:=([1-9]\d*))?$/);
if (chatLink || location.hash === '#friends') plannerTab = 'chat';
try {
  const savedLink = sessionStorage.getItem('resolve-open-friend-tab');
  if (savedLink) {
    sessionStorage.removeItem('resolve-open-friend-tab');
    chatLink ||= savedLink.match(/^#chat(?:=([1-9]\d*))?$/);
    plannerTab = savedLink === '#friend-resolutions' && !chatLink ? 'friend-resolutions' : 'chat';
  }
} catch {}
let selectedMonth = new Date(today.getFullYear(), today.getMonth(), 1, 12);
let googleEnabled = false;
let category = 'All resolutions';
const phoneLayout = matchMedia('(max-width: 700px)');
phoneLayout.addEventListener('change', () => render());
let editingId = '';
let newFriendGoalId = '';
let accountMode = 'login';
let saveQueue = Promise.resolve();
let authPending = false;
const emptyWeeklyShares = { outgoing: [], received: [], pending: [] };
let weeklyShares = emptyWeeklyShares;
let weeklySharesReady = false;
let weeklyShareRequest;
let weeklyShareAnswering = false;
let challengeCheckQueue = Promise.resolve();
let queuedChallengeChecks = 0;
let challengeOffset = 0;

async function api(path, data, headers = {}) {
  const options = data === undefined ? { headers } : {
    method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify(data),
  };
  const response = await fetch('/api/' + path, { ...options, redirect: 'error' });
  const result = await response.json();
  if (!response.ok) throw Object.assign(new Error(result.error), { status: response.status, code: result.code });
  return result;
}

function save() {
  if (!email) {
    try { localStorage.setItem(guestKey, JSON.stringify(tracker)); get('status').textContent = ''; }
    catch { get('status').textContent = 'Browser storage is unavailable.'; }
    return;
  }
  const snapshot = structuredClone(tracker);
  const account = accountHeader();
  saveQueue = saveQueue.then(async () => {
    try { await api('tracker', snapshot, account); get('status').textContent = ''; scheduleMedalRefresh(); }
    catch (error) { get('status').textContent = error.message; }
  });
}

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function icon(name) {
  const badge = element('span', 'category-icon');
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  const path = document.createElementNS(svg.namespaceURI, 'path');
  path.setAttribute('d', icons[name]);
  svg.append(path);
  badge.append(svg);
  badge.setAttribute('aria-hidden', 'true');
  if (categories[name]) badge.style.setProperty('--tint', categories[name][1]);
  return badge;
}

function monthStart(date, delta = 0) {
  return new Date(date.getFullYear(), date.getMonth() + delta, 1, 12);
}

function weekOffset(date) {
  return Math.round((weekFor(date) - thisMonday) / (7 * 86_400_000));
}

function repeatLabel(goal) {
  const repeat = goal.repeat || 'flex';
  if (repeat === 'weekly') return 'Every ' + longWeekday.format(addDays(new Date(2026, 0, 4, 12), Number(goal.weekday)));
  if (repeat === 'custom') {
    const count = Number(goal.interval);
    return 'Every ' + count + ' ' + (count === 1 ? goal.unit.slice(0, -1) : goal.unit);
  }
  return repeatLabels[repeat];
}

function personalResolutions() {
  const shared = new Set(weeklyShares.outgoing.map(share => share.goal));
  return tracker.goals.filter(goal => goal && !goal.challenge && !shared.has(goal.id));
}

function stats(start, end) {
  return trackerStats({ ...tracker, goals: personalResolutions() }, start, end);
}

function renderOverview(start) {
  const months = view === 'year';
  const end = months ? new Date(start.getFullYear(), 11, 31, 12) : addDays(monthStart(start, 1), -1);
  const cards = [];
  for (let cursor = months ? start : weekFor(start); cursor <= end; cursor = months ? monthStart(cursor, 1) : addDays(cursor, 7)) {
    const first = cursor < start ? start : cursor;
    const periodEnd = months ? addDays(monthStart(cursor, 1), -1) : addDays(cursor, 6);
    const last = periodEnd > end ? end : periodEnd;
    const progress = stats(first, last);
    const { planned, done } = progress;
    const button = element('button', 'period-card');
    button.type = 'button';
    const label = months ? new Intl.DateTimeFormat(undefined, { month: 'long' }).format(cursor)
      : rangeFormat.format(first) + ' – ' + rangeFormat.format(last);
    const bar = element('progress');
    bar.max = planned || 1;
    bar.value = done;
    bar.setAttribute('aria-label', label + ' progress');
    button.append(element('strong', '', label), bar, element('small', '', progressText(progress)));
    const period = cursor;
    button.onclick = () => {
      if (months) { selectedMonth = period; view = 'month'; }
      else { offset = weekOffset(period); view = 'week'; }
      render();
    };
    cards.push(button);
  }
  get('overview').replaceChildren(...cards);
}

function render() {
  queueMicrotask(updateVisibleCheckInPhotos);
  const monday = addDays(thisMonday, offset * 7);
  const days = Array.from({ length: 7 }, (_, index) => addDays(monday, index));
  const dates = days.map(dateKey);
  const weekly = view === 'week';
  const yearStart = new Date(selectedMonth.getFullYear(), 0, 1, 12);
  const start = weekly ? monday : view === 'month' ? selectedMonth : yearStart;
  const end = weekly ? days[6] : addDays(monthStart(start, view === 'month' ? 1 : 12), -1);
  get('week-label').textContent = weekly ? rangeFormat.format(monday) + ' – ' + weekFormat.format(days[6])
    : view === 'month' ? monthFormat.format(start) : start.getFullYear();
  get('check-in').hidden = plannerTab !== 'check-in';
  get('view-switch').hidden = plannerTab !== 'check-in';
  const friendsView = plannerTab === 'chat' || plannerTab === 'friend-resolutions';
  const activityView = plannerTab === 'activity';
  get('planner-controls').hidden = get('planner-toolbar').hidden = friendsView || activityView;
  get('planner-dashboard').classList.toggle('friends-view', friendsView || activityView);
  get('planner-heading').hidden = weekly;
  plannerTabs.forEach(tab => {
    const selected = tab.getAttribute('aria-controls') === plannerTab;
    tab.setAttribute('aria-selected', String(selected));
    tab.tabIndex = selected ? 0 : -1;
  });
  showCalendarWeek(plannerTab === 'calendar' ? monday : null);
  friendsUI.show(friendsView ? plannerTab : '', email);
  if (plannerTab === 'friend-resolutions') {
    renderResolutionInvitations();
    renderChallenges();
  }
  showActivity(activityView);
  get('planner-heading').textContent = weekly ? 'Weekly check-in' : viewNames[view] + ' overview';
  get('progress-heading').textContent = viewNames[view] + ' progress';
  get('account').textContent = email ? 'My account' : 'Sign in';
  get('current').textContent = weekly ? 'Today' : view === 'month' ? 'This month' : 'This year';
  get('previous').setAttribute('aria-label', 'Previous ' + view);
  get('next').setAttribute('aria-label', 'Next ' + view);
  document.querySelectorAll('[data-view]').forEach(button => button.setAttribute('aria-pressed', button.dataset.view === view));
  const jumpDate = get('jump-date');
  if (weekly && (jumpDate.value < dates[0] || jumpDate.value > dates[6])) {
    jumpDate.value = offset ? dates[0] : todayKey;
  }
  get('grid').parentElement.hidden = !weekly;
  get('overview').hidden = weekly;
  get('planner-note').hidden = !weekly;
  get('filters').closest('.categories').hidden = !weekly || plannerTab !== 'check-in';
  const progress = stats(start, end);
  const { planned, done: completed } = progress;
  const percentage = planned ? Math.round(100 * completed / planned) : 0;
  get('percent').textContent = percentage + '%';
  const flower = get('flower');
  const growth = percentage / 100;
  flower.style.setProperty('--tilt', (planned ? -35 * (1 - growth) : 0) + 'deg');
  flower.style.setProperty('--bloom', planned ? 0.38 + 0.62 * growth : 0.38);
  flower.style.setProperty('--petal-color', (planned ? percentage : 20) + '%');
  get('progress-copy').textContent = progressText(progress);
  if (plannerTab !== 'check-in') return;
  if (!weekly) { renderOverview(start); return; }
  const rows = personalResolutions().map(goal => ({ goal }));
  const filters = ['All resolutions', ...Object.keys(categories)];
  get('filters').replaceChildren(...filters.map(name => {
    const button = element('button', 'filter');
    button.type = 'button';
    button.setAttribute('aria-pressed', category === name);
    button.append(icon(name), document.createTextNode(name), element('span', 'count', rows.filter(({ goal }) => name === 'All resolutions' || goal.category === name).length));
    button.onclick = () => { category = name; render(); };
    return button;
  }));

  const grid = get('grid');
  grid.replaceChildren();
  const head = grid.createTHead();
  head.setAttribute('role', 'rowgroup');
  const header = head.insertRow();
  header.setAttribute('role', 'row');
  const first = element('th', '', 'Resolution');
  first.scope = 'col';
  first.setAttribute('role', 'columnheader');
  header.append(first);
  days.forEach((date, index) => {
    const th = element('th', dates[index] === todayKey ? 'today' : '', weekdayFormat.format(date));
    th.scope = 'col';
    th.setAttribute('role', 'columnheader');
    th.append(element('span', 'day-number', date.getDate()));
    header.append(th);
  });

  const body = grid.createTBody();
  body.setAttribute('role', 'rowgroup');
  const visible = rows.filter(({ goal }) => phoneLayout.matches || category === 'All resolutions' || goal.category === category);
  if (!visible.length) {
    const emptyRow = body.insertRow();
    emptyRow.setAttribute('role', 'row');
    const cell = emptyRow.insertCell();
    cell.setAttribute('role', 'cell');
    cell.colSpan = 8;
    cell.className = 'empty';
    cell.textContent = 'No resolutions in this view.';
  }
  for (const { goal } of visible) {
    const row = body.insertRow();
    row.setAttribute('role', 'row');
    const heading = element('th');
    heading.scope = 'row';
    heading.setAttribute('role', 'rowheader');
    const [tone, tint] = categories[goal.category] || categories.Personal;
    heading.style.setProperty('--tone', tone);
    heading.style.setProperty('--tint', tint);
    const title = element('button', 'goal-link', goal.title);
    title.type = 'button';
    title.setAttribute('aria-label', 'Edit ' + goal.title);
    title.onclick = () => openGoal(goal);
    const tag = element('span', 'tag');
    if (categories[goal.category]) tag.append(icon(goal.category), document.createTextNode(goal.category));
    const summary = element('div', 'resolution-summary');
    const details = element('div', 'resolution-details');
    details.append(title);
    if (tag.childNodes.length) details.append(tag);
    details.append(element('span', 'duration', durations[goal.duration]), element('span', 'schedule', repeatLabel(goal)));
    details.append(visibilityToggle(goal));
    summary.append(details);
    const end = endDate(goal);
    const countdown = resolutionCountdown(end, 'Resolution');
    if (countdown) summary.append(countdown);
    heading.append(summary);
    row.append(heading);
    dates.forEach((date, index) => {
      const cell = row.insertCell();
      cell.setAttribute('role', 'cell');
      cell.classList.toggle('today-cell', date === todayKey);
      const dayLabel = element('span', 'mobile-day', weekdayFormat.format(days[index]));
      dayLabel.setAttribute('aria-hidden', 'true');
      dayLabel.append(element('strong', '', days[index].getDate()));
      cell.append(dayLabel);
      const key = occurrenceKey(goal, days[index], end);
      const mondayKey = dates[0];
      const count = checkInCount(tracker.checks[goal.id], date, mondayKey);
      cell.classList.toggle('marked', count > 0);
      cell.classList.toggle('unscheduled', !key);
      const checkbox = element('input', 'check-in-box');
      checkbox.type = 'checkbox';
      checkbox.checked = count > 0;
      checkbox.setAttribute('aria-label', `${goal.title}, ${weekFormat.format(days[index])}`);
      checkbox.onchange = () => {
        tracker.checks[goal.id] ??= {};
        setCheckInCount(tracker.checks[goal.id], date, mondayKey, Number(checkbox.checked));
        save();
        const rowIndex = row.sectionRowIndex;
        render();
        grid.tBodies[0]?.rows[rowIndex]?.cells[index + 1]?.querySelector('input')?.focus();
      };
      const target = element('label', 'check-in-target');
      target.append(checkbox);
      cell.append(target);
      if (email && checkbox.checked) cell.append(checkInPhotoControl(goal, days[index], dates[0]));
    });
  }
}

const checkInPhotoWeeks = new Map();
let selectedCheckInPhoto;
let savingCheckInPhoto = false;

function checkInPhotoControl(goal, date, week, owner) {
  const button = element('button', 'button outline check-in-photo-button', '+');
  button.type = 'button';
  const description = goal.title + ', ' + weekFormat.format(date);
  button.setAttribute('aria-label', 'Add photo for ' + description);
  const day = dateKey(date);
  Object.assign(button.dataset, { photoWeek: week, photoGoal: goal.id, photoDay: day, photoOwner: owner ?? '', photoDescription: description });
  button.onclick = () => {
    const dialog = get('check-in-photo-dialog');
    if (!dialog || dialog.open || savingCheckInPhoto) return;
    selectedCheckInPhoto = { owner, goal: goal.id, day };
    get('check-in-photo-form').reset();
    get('check-in-photo-heading').textContent = description;
    syncCheckInPhotoDialog(checkInPhotoWeeks.get(week)?.result);
    get('check-in-photo-status').textContent = '';
    dialog.showModal();
    void updateVisibleCheckInPhotos();
  };
  return button;
}

function syncCheckInPhotoDialog(result) {
  const { owner, goal, day } = selectedCheckInPhoto;
  const existing = result?.photos.find(photo => photo.author === result.account &&
    photo.owner === (owner ?? result.account) && photo.goal === goal && photo.day === day);
  get('check-in-photo-preview').replaceChildren(...(existing ? [checkInPhotoLink(existing, false)] : []));
  get('check-in-photo-remove').hidden = !existing;
}

function checkInPhotoGallery(goal, week, owner, author) {
  const gallery = element('div', 'check-in-photo-gallery');
  gallery.hidden = true;
  Object.assign(gallery.dataset, { photoWeek: week, photoGoal: goal, photoOwner: owner ?? '', photoAuthor: author ?? '' });
  return gallery;
}

function checkInPhotoLink(photo, thumbnail = true) {
  const day = weekFormat.format(parseDate(photo.day));
  const description = photo.username ? '@' + photo.username + ' · ' + day : day;
  const link = element('a', 'check-in-photo-link');
  link.href = '/api/friends/check-in-photo?id=' + encodeURIComponent(photo.id);
  link.target = '_blank';
  link.rel = 'noopener';
  if (thumbnail) {
    const image = element('img');
    image.src = link.href;
    image.alt = 'Check-in photo, ' + description;
    image.loading = 'lazy';
    link.append(image, element('span', '', description));
  } else link.textContent = 'View photo';
  return link;
}

function drawCheckInPhotos(node, result) {
  const { photoGoal, photoOwner, photoAuthor, photoDay } = node.dataset;
  const owner = photoOwner ? Number(photoOwner) : result.account;
  const photos = result.photos.filter(photo => photo.owner === owner && photo.goal === photoGoal);
  if (photoDay) {
    const existing = photos.some(photo => photo.author === result.account && photo.day === photoDay);
    node.textContent = existing ? 'Photo' : '+';
    const description = node.dataset.photoDescription;
    node.setAttribute('aria-label', (existing ? 'Manage photo for ' : 'Add photo for ') + description);
    return;
  }
  const visible = photoAuthor ? photos.filter(photo => photo.author === Number(photoAuthor)) : photos;
  const ids = visible.map(photo => photo.id).join(',');
  if (node.dataset.photoIds === ids) return;
  node.dataset.photoIds = ids;
  node.replaceChildren(...visible.map(photo => {
    const tile = element('div', 'check-in-photo-tile');
    tile.append(checkInPhotoLink(photo));
    if (!photoAuthor && photo.author === result.account) {
      const remove = element('button', 'button outline check-in-photo-delete', 'Delete photo');
      remove.type = 'button';
      remove.setAttribute('aria-label', 'Delete photo for ' + weekFormat.format(parseDate(photo.day)));
      remove.onclick = async () => {
        if (!email || !confirm('Delete this photo? Your check-in will stay checked.')) return;
        const account = email;
        const status = get('challenge-status');
        remove.disabled = true;
        try {
          await writeCheckInPhoto(photo, null, accountHeader());
          if (email === account) {
            tile.remove();
            node.hidden = !node.childElementCount;
            status.textContent = 'Photo deleted.';
          }
        } catch (error) {
          if (email === account) status.textContent = error.message;
        } finally {
          remove.disabled = false;
        }
      };
      tile.append(remove);
    }
    return tile;
  }));
  node.hidden = !visible.length;
}

async function updateVisibleCheckInPhotos(force = false) {
  if (!email || document.hidden || !['check-in', 'friend-resolutions', 'activity'].includes(plannerTab)) return;
  const panel = get(plannerTab);
  const nodes = [...panel.querySelectorAll('[data-photo-week]')];
  const weeks = new Set(nodes.map(node => node.dataset.photoWeek));
  const headers = accountHeader();
  await Promise.all([...weeks].map(async week => {
    let entry = checkInPhotoWeeks.get(week);
    if (!entry) {
      entry = {};
      checkInPhotoWeeks.set(week, entry);
    }
    if (entry.result) {
      for (const node of nodes) if (node.dataset.photoWeek === week) drawCheckInPhotos(node, entry.result);
    }
    if (entry.request) return;
    if (!force && Date.now() - (entry.fetchedAt ?? 0) < 30_000) return;
    entry.request = api('friends/check-in-photos?' + new URLSearchParams({ week }), undefined, headers);
    try {
      const result = await entry.request;
      if (checkInPhotoWeeks.get(week) !== entry) return;
      entry.result = result;
      if (!savingCheckInPhoto && get('check-in-photo-dialog')?.open && selectedCheckInPhoto?.day &&
          week === dateKey(weekFor(parseDate(selectedCheckInPhoto.day)))) {
        syncCheckInPhotoDialog(result);
      }
      for (const node of panel.querySelectorAll('[data-photo-week]')) {
        if (node.dataset.photoWeek === week) drawCheckInPhotos(node, result);
      }
    } catch {
      // A photo request cannot interrupt the check-in or activity screen.
    } finally {
      entry.request = undefined;
      entry.fetchedAt = Date.now();
    }
  }));
}

async function writeCheckInPhoto({ owner, goal, day }, photo, headers) {
  await api('friends/check-in-photo', { owner, goal, day, photo }, headers);
  if (photo) scheduleMedalRefresh();
  checkInPhotoWeeks.delete(dateKey(weekFor(parseDate(day))));
  void updateVisibleCheckInPhotos(true);
}

async function saveCheckInPhoto(remove) {
  if (!email || savingCheckInPhoto || !selectedCheckInPhoto) return;
  const dialog = get('check-in-photo-dialog');
  const fileInput = get('check-in-photo-file');
  const file = fileInput.files[0];
  const status = get('check-in-photo-status');
  if (!remove && !file) {
    status.textContent = 'Choose a photo.';
    fileInput.focus();
    return;
  }
  const account = email;
  const headers = accountHeader();
  const selection = selectedCheckInPhoto;
  const controls = [fileInput, get('check-in-photo-save'), get('check-in-photo-remove')];
  savingCheckInPhoto = true;
  for (const control of controls) control.disabled = true;
  status.textContent = remove ? 'Removing photo…' : 'Saving photo…';
  try {
    const photo = remove ? null : await compressPhoto(file);
    if (!remove) await saveQueue;
    if (email !== account) return;
    await writeCheckInPhoto(selection, photo, headers);
    if (email !== account) return;
    if (remove) {
      syncCheckInPhotoDialog();
      status.textContent = 'Photo removed. Your check-in is still checked.';
    } else dialog.close();
  } catch (error) {
    status.textContent = error instanceof DOMException ? 'This photo could not be opened.' : error.message;
  } finally {
    savingCheckInPhoto = false;
    for (const control of controls) control.disabled = false;
  }
}

get('check-in-photo-form')?.addEventListener('submit', event => {
  event.preventDefault();
  if (event.submitter?.value === 'cancel') {
    if (!savingCheckInPhoto) get('check-in-photo-dialog').close();
  } else void saveCheckInPhoto(false);
});
get('check-in-photo-remove')?.addEventListener('click', () => void saveCheckInPhoto(true));
get('check-in-photo-dialog')?.addEventListener('cancel', event => {
  if (savingCheckInPhoto) event.preventDefault();
});
setInterval(updateVisibleCheckInPhotos, 30_000);

function visibilityToggle(goal) {
  const visibility = element('input');
  visibility.type = 'checkbox';
  visibility.setAttribute('role', 'switch');
  visibility.setAttribute('aria-label', 'Private: ' + goal.title);
  visibility.checked = goal.friendsVisible === false;
  visibility.onchange = () => {
    goal.friendsVisible = !visibility.checked;
    save();
  };
  const label = element('label', 'goal-visibility');
  label.append(visibility, document.createTextNode('Private'));
  return label;
}

function challengeFlower(label, group = false) {
  const card = element('div', 'challenge-flower-card');
  const blossom = element('div', group ? 'challenge-blossom group-blossom' : 'challenge-blossom');
  blossom.setAttribute('aria-hidden', 'true');
  const petals = Array.from({ length: group ? 10 : 6 }, () => element('span'));
  petals.forEach((petal, index) => petal.style.setProperty('--turn', index / petals.length + 'turn'));
  blossom.append(...petals);
  const copy = element('p');
  card.append(blossom, element('strong', '', label), copy);
  return {
    card,
    update(progress) {
      const fraction = progress.planned ? progress.done / progress.planned : 0;
      petals.forEach((petal, index) => petal.classList.toggle('bloomed', index < Math.round(fraction * petals.length)));
      copy.textContent = progressText(progress);
    },
  };
}

function countdownText(end, label, today) {
  const days = (Date.parse(end) - Date.parse(today)) / 86_400_000;
  const prefix = label === 'Challenge' ? 'Challenge ' : '';
  const ends = prefix ? 'ends' : 'Ends';
  if (days < 0) return prefix ? 'Challenge ended' : 'Ended';
  if (days === 0) return prefix + ends + ' today!';
  return prefix + ends + ' in ' + days + (days === 1 ? ' day!' : ' days!');
}

function resolutionCountdown(end, label) {
  if (!end || !Number.isFinite(Date.parse(end))) return;
  const className = label === 'Resolution' ? 'resolution-countdown' : 'challenge-countdown';
  const node = element('p', className, countdownText(end, label, dateKey(new Date())));
  node.dataset.countdownEnd = end;
  node.dataset.countdownLabel = label;
  return node;
}

function updateResolutionCountdowns() {
  const today = dateKey(new Date());
  for (const node of document.querySelectorAll('[data-countdown-end]')) {
    node.textContent = countdownText(node.dataset.countdownEnd, node.dataset.countdownLabel, today);
  }
}

setInterval(updateResolutionCountdowns, 60_000);
document.addEventListener('visibilitychange', updateResolutionCountdowns);

function renderChallenges() {
  queueMicrotask(updateVisibleCheckInPhotos);
  const section = get('challenge-check-ins');
  section.hidden = !email;
  if (!email) return;
  const monday = addDays(weekFor(new Date()), challengeOffset * 7);
  const week = dateKey(monday);
  const sunday = addDays(monday, 6);
  get('challenge-week').textContent = weekFormat.formatRange(monday, sunday);
  const own = new Map();
  for (const share of weeklyShares.outgoing) {
    if (!own.has(share.goal)) own.set(share.goal, []);
    own.get(share.goal).push(share);
  }
  const challenges = [
    ...tracker.goals.filter(goal => goal?.challenge || own.has(goal?.id)).map(goal => ({
      goal, checks: tracker.checks[goal.id],
      detail: own.get(goal.id)?.map(share => '@' + share.username + (share.accepted ? '' : ' (invited)')).join(', ') || 'No participants yet.',
      peers: own.get(goal.id)?.filter(share => share.accepted) || [],
      groupSize: 1 + (own.get(goal.id)?.length ?? 0),
    })),
    ...weeklyShares.received.map(({ goal, owner, username, checks, hostChecks, peers = [], groupSize = peers.length + 2 }) => ({
      goal, owner, checks, detail: 'Hosted by @' + username, peers: [{ username, checks: hostChecks }, ...peers], groupSize,
    })),
  ];
  const cards = challenges.map(({ goal, owner, checks, detail, peers, groupSize }) => {
    const card = element('article', 'challenge-card');
    const header = element('div', 'friend-resolutions-header');
    const name = element('h4', '', goal.title);
    const actions = element('div', 'friend-buttons');
    if (owner === undefined) {
      const edit = element('button', 'button outline', 'Edit');
      edit.type = 'button';
      edit.onclick = () => openGoal(goal);
      actions.append(edit);
    }
    const leave = element('button', 'button outline', 'Leave challenge');
    leave.type = 'button';
    leave.setAttribute('aria-label', 'Leave ' + goal.title);
    leave.onclick = async () => {
      if (!confirm('Leave “' + goal.title + '”?')) return;
      const keep = await chooseResolutionCopy();
      if (keep === undefined) return;
      leave.disabled = true;
      try { await leaveSharedResolution(goal.id, owner, keep); }
      catch (error) { get('challenge-status').textContent = error.message; }
      finally { leave.disabled = false; }
    };
    actions.append(leave);
    header.append(name, actions);
    const personalFlower = challengeFlower('Your progress');
    const groupFlower = challengeFlower('Group progress', true);
    const flowers = element('div', 'challenge-flowers');
    flowers.append(personalFlower.card, groupFlower.card);
    const progressFor = current => trackerStats({ goals: [goal], checks: { [goal.id]: current } }, monday, sunday);
    const peerProgress = peers.map(peer => progressFor(peer.checks));
    const updateTotal = current => {
      const personal = progressFor(current);
      personalFlower.update(personal);
      const group = { ...personal, planned: personal.planned * groupSize };
      for (const progress of peerProgress) {
        group.done += progress.done;
        group.logged += progress.logged;
      }
      groupFlower.update(group);
    };
    updateTotal(checks);
    const end = endDate(goal);
    card.append(header, element('p', '', detail));
    const countdown = resolutionCountdown(end, 'Challenge');
    if (countdown) card.append(countdown);
    const grid = element('table', 'challenge-grid');
    grid.setAttribute('aria-label', goal.title + ' weekly check-ins');
    const headings = grid.createTHead().insertRow();
    const days = grid.createTBody().insertRow();
    for (let index = 0; index < 7; index++) {
      const date = addDays(monday, index);
      const day = dateKey(date);
      const heading = element('th', day === todayKey ? 'today' : '', weekdayFormat.format(date));
      heading.scope = 'col';
      heading.append(element('span', 'day-number', date.getDate()));
      headings.append(heading);
      const cell = days.insertCell();
      const label = element('label', 'check-in-target');
      const input = element('input', 'check-in-box');
      input.type = 'checkbox';
      input.checked = checkInCount(checks, day, week) > 0;
      cell.classList.toggle('marked', input.checked);
      cell.classList.toggle('unscheduled', !occurrenceKey(goal, date, end));
      input.setAttribute('aria-label', goal.title + ', ' + weekFormat.format(date));
      const photoControl = email ? checkInPhotoControl(goal, date, week, owner) : null;
      if (photoControl) photoControl.hidden = !input.checked;
      const meeting = peers.length ? element('button', 'button outline group-meeting-button', 'Group meeting') : null;
      if (meeting) {
        meeting.type = 'button';
        meeting.hidden = !input.checked || earnedMedalIds.has('group-check');
        meeting.onclick = async () => {
          meeting.disabled = true;
          try {
            await saveQueue;
            await refreshChallengeMedals({ meeting: { owner, goal: goal.id, day } });
          } catch (error) {
            get('challenge-status').textContent = error.message;
          } finally {
            meeting.disabled = false;
          }
        };
      }
      input.onchange = async () => {
        if (owner === undefined) {
          cell.classList.toggle('marked', input.checked);
          tracker.checks[goal.id] ??= {};
          setCheckInCount(tracker.checks[goal.id], day, week, Number(input.checked));
          updateTotal(tracker.checks[goal.id]);
          save();
          if (photoControl) photoControl.hidden = !input.checked;
          if (meeting) meeting.hidden = !input.checked || earnedMedalIds.has('group-check');
          void saveQueue.then(() => updateVisibleCheckInPhotos(true));
          return;
        }
        const status = get('challenge-status');
        if (weeklyShareAnswering && !queuedChallengeChecks) {
          input.checked = !input.checked;
          status.textContent = 'Wait for the current challenge update to finish.';
          return;
        }
        if (!queuedChallengeChecks) {
          weeklyShareRequest = Symbol();
          weeklyShareAnswering = true;
          status.textContent = '';
        }
        const request = weeklyShareRequest;
        const headers = accountHeader();
        const checked = input.checked;
        queuedChallengeChecks++;
        input.disabled = true;
        challengeCheckQueue = challengeCheckQueue.then(async () => {
          if (weeklyShareRequest !== request) return;
          try {
            const result = await api('friends/challenge-check', { owner, goal: goal.id, day, checked }, headers);
            if (weeklyShareRequest !== request) return;
            applyWeeklyShares(result);
            if (photoControl) photoControl.hidden = !checked;
            void updateVisibleCheckInPhotos(true);
            cell.classList.toggle('marked', checked);
            updateTotal(result.received.find(item => item.owner === owner && item.goal.id === goal.id)?.checks);
            if (meeting) meeting.hidden = !checked || earnedMedalIds.has('group-check');
            scheduleMedalRefresh();
          } catch (error) {
            if (weeklyShareRequest !== request) return;
            input.checked = !checked;
            status.textContent = error.message;
          } finally {
            if (weeklyShareRequest === request) {
              input.disabled = false;
              queuedChallengeChecks--;
              if (!queuedChallengeChecks) {
                weeklyShareRequest = undefined;
                weeklyShareAnswering = false;
              }
              if (!input.isConnected && plannerTab === 'friend-resolutions') renderChallenges();
            }
          }
        });
      };
      label.append(input);
      cell.append(label);
      if (photoControl) cell.append(photoControl);
      if (meeting) cell.append(meeting);
    }
    const scroll = element('div', 'challenge-grid-wrap');
    scroll.append(grid);
    const checkIn = element('div', 'challenge-check-in-layout');
    checkIn.append(scroll, flowers);
    card.append(checkIn);
    peers.forEach((peer, index) => card.append(element('p', '', '@' + peer.username + ' · ' + progressText(peerProgress[index]))));
    card.append(checkInPhotoGallery(goal.id, week, owner));
    return card;
  });
  get('challenge-list').replaceChildren(...(cards.length ? cards : [element('p', '', 'No shared challenges yet.')]));
}

get('challenge-previous').onclick = () => { challengeOffset--; renderChallenges(); };
get('challenge-today').onclick = () => { challengeOffset = 0; renderChallenges(); };
get('challenge-next').onclick = () => { challengeOffset++; renderChallenges(); };

function renderResolutionInvitations() {
  const section = get('resolution-invitations');
  section.hidden = !weeklyShares.pending.length;
  get('resolution-invite-list').replaceChildren(...weeklyShares.pending.map(invite => {
    const row = element('li');
    const label = element('div');
    label.append(element('strong', '', invite.title), element('small', '', '@' + invite.username + ' invited you to join.'));
    const actions = element('div', 'friend-buttons');
    for (const accept of [true, false]) {
      const button = element('button', accept ? 'button primary' : 'button outline', accept ? 'Join challenge' : 'Decline');
      button.type = 'button';
      button.setAttribute('aria-label', (accept ? 'Join ' : 'Decline ') + invite.title + ' from @' + invite.username);
      button.onclick = async () => {
        if (weeklyShareAnswering) return;
        weeklyShareAnswering = true;
        const request = Symbol();
        weeklyShareRequest = request;
        for (const action of section.querySelectorAll('button')) action.disabled = true;
        const status = get('resolution-invite-status');
        status.textContent = '';
        try {
          const result = await api('friends/answer-resolution', { owner: invite.owner, goal: invite.id, accept }, accountHeader());
          if (weeklyShareRequest !== request) return;
          applyWeeklyShares(result);
          if (accept) scheduleMedalRefresh();
          render();
        } catch (error) {
          if (weeklyShareRequest === request) status.textContent = error.message;
        } finally {
          if (weeklyShareRequest === request) {
            weeklyShareRequest = undefined;
            weeklyShareAnswering = false;
            for (const action of section.querySelectorAll('button')) action.disabled = false;
          }
        }
      };
      actions.append(button);
    }
    row.append(label, actions);
    return row;
  }));
}

function applyWeeklyShares(result) {
  weeklyShares = result;
  weeklySharesReady = true;
  for (const id of result.removed || []) removeGoalFromTracker(id);
  const current = new Map(tracker.goals.map(goal => [goal?.id, goal]));
  for (const goal of result.retained || []) {
    const existing = current.get(goal.id);
    if (existing) {
      if (goal.challenge === false) existing.challenge = false;
      continue;
    }
    tracker.goals.push(goal);
    const checks = result.retainedChecks?.[goal.id];
    if (checks) tracker.checks[goal.id] = checks;
  }
  updateGoalRemovalLabel();
}

async function refreshWeeklyShares(force = false) {
  if (!email || weeklyShareRequest || document.hidden ||
      (!force && !['check-in', 'friend-resolutions'].includes(plannerTab))) return;
  const request = Symbol();
  weeklyShareRequest = request;
  try {
    const result = await api('friends/weekly-shares', undefined, accountHeader());
    if (weeklyShareRequest !== request || (weeklySharesReady && JSON.stringify(result) === JSON.stringify(weeklyShares))) return;
    applyWeeklyShares(result);
    if (['check-in', 'friend-resolutions'].includes(plannerTab)) render();
  } catch (error) {
    if (weeklyShareRequest === request && error.status === 401) {
      weeklyShares = emptyWeeklyShares;
      if (['check-in', 'friend-resolutions'].includes(plannerTab)) render();
    }
    if (weeklyShareRequest === request && !weeklySharesReady) get('status').textContent = error.message;
  } finally {
    if (weeklyShareRequest === request) weeklyShareRequest = undefined;
  }
}

for (const name of Object.keys(categories)) {
  const label = element('label');
  const choice = element('input');
  choice.type = 'radio';
  choice.name = 'category';
  choice.value = name;
  choice.defaultChecked = name === 'Personal';
  const face = element('span');
  face.append(icon(name), document.createTextNode(name));
  label.append(choice, face);
  get('category-choices').append(label);
}
function syncEnd() {
  const custom = goalForm.elements.duration.value === 'custom';
  get('end-field').hidden = !custom;
  goalForm.elements.end.required = custom;
  goalForm.elements.end.min = goalForm.elements.start.value;
}
function syncRepeat() {
  const repeat = goalForm.elements.repeat.value;
  const custom = repeat === 'custom';
  get('weekday-field').hidden = repeat !== 'weekly';
  get('interval-fields').hidden = !custom;
  goalForm.elements.interval.disabled = !custom;
}

function openGoal(goal, friends = [], selectedFriend) {
  goalForm.reset();
  goalForm.elements.title.setCustomValidity('');
  editingId = goal?.id || '';
  newFriendGoalId = friends.length ? crypto.randomUUID() : '';
  get('goal-heading').textContent = goal ? 'Edit resolution' : newFriendGoalId ? 'Launch a challenge' : 'New resolution';
  get('goal-submit').textContent = newFriendGoalId ? 'Send invitations' : 'Save resolution';
  get('goal-error').textContent = '';
  const choices = get('goal-friend-choices');
  choices.hidden = choices.disabled = !newFriendGoalId;
  choices.replaceChildren(choices.firstElementChild, ...friends.map(friend => {
    const label = element('label');
    const checkbox = element('input');
    checkbox.type = 'checkbox';
    checkbox.name = 'friend';
    checkbox.value = friend.id;
    checkbox.checked = friend.id === selectedFriend;
    label.append(checkbox, element('span', '', '@' + friend.username));
    return label;
  }));
  goalForm.elements.title.value = goal?.title || '';
  goalForm.elements.category.value = goal?.category || (categories[category] ? category : 'Personal');
  const defaultStart = view !== 'week' ? dateKey(selectedMonth) : get('jump-date').value || todayKey;
  goalForm.elements.start.value = goal?.start || defaultStart;
  goalForm.elements.duration.value = goal?.duration || 'week';
  goalForm.elements.end.value = goal?.end || '';
  goalForm.elements.repeat.value = goal?.repeat || 'flex';
  goalForm.elements.weekday.value = goal?.weekday ?? parseDate(goalForm.elements.start.value).getDay();
  goalForm.elements.interval.value = goal?.interval || 1;
  goalForm.elements.unit.value = goal?.unit || 'weeks';
  syncRepeat();
  get('delete').hidden = !goal;
  updateGoalRemovalLabel();
  syncEnd();
  get('goal-dialog').showModal();
}
get('add').onclick = () => openGoal();
get('goal-dialog').addEventListener('cancel', event => {
  if (get('goal-submit').disabled) event.preventDefault();
});
goalForm.addEventListener('change', event => {
  if (event.target.name === 'duration') syncEnd();
  if (event.target.name === 'repeat') syncRepeat();
});
goalForm.elements.start.onchange = () => {
  syncEnd();
  if (goalForm.elements.repeat.value !== 'weekly' && goalForm.elements.start.value) {
    goalForm.elements.weekday.value = parseDate(goalForm.elements.start.value).getDay();
  }
};
goalForm.elements.title.oninput = () => goalForm.elements.title.setCustomValidity('');
goalForm.onsubmit = async event => {
  event.preventDefault();
  const submit = get('goal-submit');
  if (submit.disabled) return;
  const form = new FormData(goalForm);
  const recipients = form.getAll('friend').map(Number);
  form.delete('friend');
  const fields = Object.fromEntries(form);
  const title = fields.title.trim();
  if (!title) {
    goalForm.elements.title.setCustomValidity('Enter a resolution.');
    goalForm.reportValidity();
    return;
  }
  const goal = { ...fields, title, id: editingId || newFriendGoalId || crypto.randomUUID(), friendsVisible: true };
  if (goal.duration !== 'custom') delete goal.end;
  if (goal.repeat !== 'weekly') delete goal.weekday;
  if (goal.repeat !== 'custom') {
    delete goal.interval;
    delete goal.unit;
  }
  if (newFriendGoalId) {
    const errorStatus = get('goal-error');
    if (!recipients.length) {
      errorStatus.textContent = 'Invite at least one friend to join your challenge.';
      return;
    }
    const close = goalForm.querySelector('.close');
    close.disabled = submit.disabled = true;
    errorStatus.textContent = '';
    try {
      const account = email;
      const headers = accountHeader();
      await saveQueue;
      const result = await api('friends/new-resolution', { goal, recipients }, headers);
      if (account !== email) return;
      tracker = result.tracker;
      get('goal-dialog').close();
      render();
      void refreshWeeklyShares();
    } catch (error) {
      errorStatus.textContent = error.message;
    } finally {
      close.disabled = submit.disabled = false;
    }
    return;
  }
  if (editingId) tracker.goals = tracker.goals.map(item => item.id === editingId ? { ...goal, friendsVisible: item.friendsVisible, challenge: item.challenge } : item);
  else tracker.goals.push(goal);
  save();
  get('goal-dialog').close();
  render();
};
function updateGoalRemovalLabel() {
  get('delete').textContent = tracker.goals.some(goal => goal?.id === editingId && goal.challenge) ||
    weeklyShares.outgoing.some(share => share.goal === editingId)
    ? 'Leave shared resolution' : 'Delete';
}

function removeGoalFromTracker(id) {
  tracker.goals = tracker.goals.filter(goal => goal?.id !== id);
  delete tracker.checks[id];
}

function chooseResolutionCopy(removingFriend = false) {
  const dialog = get('keep-resolution-dialog');
  get('keep-resolution-title').textContent = removingFriend
    ? 'Keep your affected shared resolutions?' : 'Keep this resolution?';
  get('keep-resolution-description').textContent = removingFriend
    ? 'Choose Yes to move the shared challenges you lose access to and their check-ins to your Weekly check-in. Choose No to leave them behind.'
    : 'Choose Yes to move the resolution and your check-ins to Weekly check-in. Choose No to leave them behind.';
  dialog.returnValue = '';
  return new Promise(resolve => {
    dialog.addEventListener('close', () => {
      resolve({ yes: true, no: false }[dialog.returnValue]);
    }, { once: true });
    dialog.showModal();
  });
}

async function leaveSharedResolution(id, owner, keep) {
  if (weeklyShareAnswering) throw new Error('Wait for the current challenge update to finish.');
  const account = email;
  const headers = accountHeader();
  const request = Symbol();
  weeklyShareRequest = request;
  weeklyShareAnswering = true;
  try {
    await saveQueue;
    if (account !== email || weeklyShareRequest !== request) return;
    const result = await api('friends/leave-resolution', { goal: id, owner, keep }, headers);
    if (weeklyShareRequest !== request) return;
    applyWeeklyShares(result);
    render();
    get('challenge-status').textContent = keep ? 'Resolution moved to Weekly check-in.' : 'You left the resolution.';
  } finally {
    if (weeklyShareRequest === request) {
      weeklyShareRequest = undefined;
      weeklyShareAnswering = false;
    }
  }
}

get('delete').onclick = async () => {
  const id = editingId;
  const shared = tracker.goals.some(goal => goal?.id === id && goal.challenge) ||
    weeklyShares.outgoing.some(share => share.goal === id);
  if (!confirm(shared ? 'Leave this challenge?' : 'Delete this resolution and its check-ins?')) return;
  const keep = shared ? await chooseResolutionCopy() : undefined;
  if (shared && keep === undefined) return;
  const account = email;
  const headers = accountHeader();
  const remove = get('delete');
  const submit = get('goal-submit');
  const close = goalForm.querySelector('.close');
  remove.disabled = submit.disabled = close.disabled = true;
  get('goal-error').textContent = '';
  try {
    if (shared) {
      await leaveSharedResolution(id, undefined, keep);
    } else {
      if (account) {
        await saveQueue;
        if (account !== email) return;
        await api('friends/delete-resolution', { goal: id }, headers);
        if (account !== email) return;
      }
      removeGoalFromTracker(id);
      if (!account) save();
      render();
    }
    if (account === email) get('goal-dialog').close();
  } catch (error) {
    if (account === email) {
      get('goal-error').textContent = error.message;
      void refreshWeeklyShares();
    }
  } finally {
    remove.disabled = submit.disabled = close.disabled = false;
  }
};

function navigate(direction) {
  if (view === 'week') offset += direction;
  else selectedMonth = monthStart(selectedMonth, direction * (view === 'year' ? 12 : 1));
  render();
}
get('jump-date').onchange = event => {
  if (!event.target.value) return;
  offset = weekOffset(parseDate(event.target.value));
  view = 'week';
  render();
};
get('previous').onclick = () => navigate(-1);
get('next').onclick = () => navigate(1);
get('current').onclick = () => { offset = 0; selectedMonth = monthStart(today); render(); };
document.querySelectorAll('[data-view]').forEach(button => {
  button.onclick = () => {
    const next = button.dataset.view;
    if (next === view) return;
    if (view === 'week') selectedMonth = monthStart(addDays(thisMonday, offset * 7 + 3));
    if (next === 'week') offset = weekOffset(dateKey(selectedMonth) === dateKey(monthStart(today)) ? today : selectedMonth);
    view = next;
    render();
  };
});
document.querySelectorAll('dialog .close').forEach(button => {
  button.onclick = () => button.closest('dialog').close();
});

let medalQueue = Promise.resolve();
let medalRefreshTimer;
let earnedMedalIds = new Set();

function medalTile(medal, earned, detail = '') {
  const tile = element('li', 'profile-medal' + (earned ? ' earned' : ''));
  const badge = element('span', 'medal-badge', medal.icon);
  badge.setAttribute('aria-hidden', 'true');
  badge.style.setProperty('--medal-color', medal.color);
  tile.append(badge, element('strong', '', medal.title), element('span', '', earned ? 'Earned' : 'Locked'));
  tile.append(element('small', '', detail || medal.description));
  return tile;
}

function drawMedalCollection(collection = []) {
  const earned = new Map(collection.map(medal => [medal.id, medal]));
  earnedMedalIds = new Set(earned.keys());
  get('account-medals-list').replaceChildren(...medalCatalog.map(medal =>
    medalTile(medal, earned.has(medal.id), earned.get(medal.id)?.detail)));
  if (earned.has('group-check')) {
    for (const button of document.querySelectorAll('.group-meeting-button')) button.hidden = true;
  }
}

function celebrateMedals(ids) {
  const dialog = get('medal-celebration');
  const list = get('medal-celebration-list');
  if (!dialog.open) list.replaceChildren();
  list.append(...medalCatalog.filter(medal => ids.includes(medal.id)).map(medal => medalTile(medal, true)));
  get('medal-celebration-heading').textContent = list.children.length === 1 ? 'Medal unlocked!' : 'Medals unlocked!';
  const confetti = get('medal-confetti');
  const colors = medalCatalog.map(medal => medal.color);
  confetti.replaceChildren(...Array.from({ length: 32 }, (_, index) => {
    const piece = element('span');
    piece.style.setProperty('--confetti-color', colors[index % colors.length]);
    piece.style.setProperty('--confetti-x', (index * 37 % 100) + '%');
    piece.style.setProperty('--confetti-delay', (index % 8) * 45 + 'ms');
    return piece;
  }));
  if (!dialog.open) dialog.showModal();
}

function refreshChallengeMedals(event = {}) {
  if (!email) return Promise.resolve();
  const account = email;
  const headers = accountHeader();
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  const request = medalQueue.then(async () => {
    if (email !== account) return;
    const { collection } = await api('friends/challenge-medals', { timeZone, ...event }, headers);
    if (email !== account) return;
    drawMedalCollection(collection);
    get('account-medals-status').textContent = earnedMedalIds.size + ' of ' + medalCatalog.length + ' earned';
    const ids = collection.filter(medal => !medal.celebrated).map(medal => medal.id);
    if (!ids.length) return;
    const { newlyCelebrated } = await api('friends/ack-medals', { ids }, headers);
    if (email === account && newlyCelebrated.length) celebrateMedals(newlyCelebrated);
  });
  medalQueue = request.catch(() => {});
  return request;
}

function scheduleMedalRefresh() {
  clearTimeout(medalRefreshTimer);
  medalRefreshTimer = setTimeout(() => {
    if (!document.hidden) void refreshChallengeMedals().catch(() => {});
  }, 1200);
}

document.addEventListener('visibilitychange', () => {
  if (!document.hidden && email) scheduleMedalRefresh();
});

function setupAccount(mode) {
  accountMode = mode;
  get('account-error').textContent = '';
  const signedIn = Boolean(email);
  const creating = mode === 'register';
  const heading = signedIn ? 'My account' : creating ? 'Create account' : 'Sign in';
  get('account-heading').textContent = heading;
  get('account-email').hidden = !signedIn;
  get('account-email').textContent = email;
  get('account-medals').hidden = !signedIn;
  get('account-invite-note').hidden = signedIn || !friendsUI.hasInvite();
  get('credentials').hidden = signedIn;
  get('google-signup').hidden = signedIn;
  get('google-note').hidden = googleEnabled;
  const googleButton = get('google-signup').querySelector('a');
  googleButton.setAttribute('aria-disabled', String(!googleEnabled));
  if (googleEnabled) googleButton.href = '/auth/google';
  else googleButton.removeAttribute('href');
  accountForm.elements.email.disabled = signedIn;
  accountForm.elements.password.disabled = signedIn;
  accountForm.elements.password.autocomplete = creating ? 'new-password' : 'current-password';
  get('switch-mode').hidden = signedIn;
  get('delete-account').hidden = !signedIn;
  get('switch-mode').textContent = creating ? 'Sign in instead' : 'Create account';
  get('account-submit').textContent = signedIn ? 'Sign out' : heading;
}
function openAccount(mode = 'login') {
  if (authPending) return;
  accountForm.reset();
  setupAccount(mode);
  get('account-dialog').showModal();
  if (email) void refreshChallengeMedals().catch(error => { get('account-medals-status').textContent = error.message; });
}
get('account').onclick = () => openAccount();
get('switch-mode').onclick = () => setupAccount(accountMode === 'login' ? 'register' : 'login');
get('google-signup').querySelector('a').onclick = () => {
  if (!googleEnabled || (plannerTab !== 'chat' && plannerTab !== 'friend-resolutions')) return;
  const link = plannerTab === 'chat' ? chatLink?.[0] || '#chat' : '#friend-resolutions';
  try { sessionStorage.setItem('resolve-open-friend-tab', link); } catch {}
};
function applySession(session) {
  checkInPhotoWeeks.clear();
  clearTimeout(medalRefreshTimer);
  medalQueue = Promise.resolve();
  drawMedalCollection();
  get('account-medals-status').textContent = '';
  if (get('medal-celebration').open) get('medal-celebration').close();
  challengeCheckQueue = Promise.resolve();
  queuedChallengeChecks = 0;
  email = session.email || '';
  tracker = session.tracker || guestTracker();
  weeklyShares = emptyWeeklyShares;
  weeklySharesReady = false;
  weeklyShareRequest = undefined;
  weeklyShareAnswering = false;
  get('resolution-invite-status').textContent = '';
  applyTheme(email ? session.theme : guestTheme);
  resetCalendar();
  offset = 0;
  challengeOffset = 0;
  category = 'All resolutions';
  render();
  void refreshWeeklyShares();
  if (email) scheduleMedalRefresh();
}
get('delete-account').onclick = async () => {
  if (authPending || !email) return;
  if (!confirm(`Delete the Resolve account for ${email}?`)) return;
  if (!confirm('Permanently delete your account, resolutions, and messages? This cannot be undone.')) return;

  const button = get('delete-account');
  const submit = get('account-submit');
  const headers = accountHeader();
  authPending = button.disabled = submit.disabled = true;
  get('account-error').textContent = '';
  try {
    await saveQueue;
    applySession(await api('account/delete', { confirm: true }, headers));
    accountForm.reset();
    get('account-dialog').close();
  } catch (error) {
    get('account-error').textContent = error.message;
  } finally {
    authPending = button.disabled = submit.disabled = false;
  }
};
accountForm.onsubmit = async event => {
  event.preventDefault();
  if (authPending) return;
  authPending = true;
  const submit = get('account-submit');
  const switchMode = get('switch-mode');
  submit.disabled = switchMode.disabled = true;
  get('account-error').textContent = '';
  try {
    const credentials = Object.fromEntries(new FormData(accountForm));
    await saveQueue;
    applySession(await (email ? api('logout', {}) : api(accountMode, credentials)));
    accountForm.reset();
    get('account-dialog').close();
    if (email) void friendsUI.promptInvite();
  } catch (error) {
    get('account-error').textContent = error.message;
  } finally {
    authPending = false;
    submit.disabled = switchMode.disabled = false;
  }
};

const calendarPanel = get('calendar');
const friendsUI = createFriendsUI({
  api, get, accountHeader, showNotifications,
  onSharingChanged: () => void refreshWeeklyShares(true),
  chatFriend: Number(chatLink?.[1]),
  chooseResolutionCopy,
  beforeRemoveFriend: () => saveQueue,
  openFriendResolution(friends, selected) { openGoal(undefined, friends, selected); },
  openSignIn() {
    if (plannerTab !== 'chat' && plannerTab !== 'friend-resolutions') get('chat-tab').click();
    get('account').click();
  },
});
const notificationList = get('friend-notification-list');
const notificationTargets = [
  { type: 'messages', button: get('chat-tab'), title: 'New friend message', action: 'Open chat' },
  { type: 'resolutions', button: get('friend-resolutions-tab'), title: 'New challenge invitation', action: 'View invitation' },
  { type: 'requests', button: get('chat-tab'), title: 'New friend request', action: 'View requests' },
];
const notificationTabs = new Map([
  [get('chat-tab'), 'Chat'],
  [get('friend-resolutions-tab'), 'Shared resolutions'],
]);
let notificationAccount = '';
let seenNotifications = new Set();
let notificationAudio;

function unlockNotificationAudio() {
  const Audio = window.AudioContext || window.webkitAudioContext;
  if (!Audio) return;
  try {
    notificationAudio ||= new Audio();
    if (notificationAudio.state !== 'running') void notificationAudio.resume().catch(() => {});
  } catch {}
}
document.addEventListener('pointerdown', unlockNotificationAudio);
document.addEventListener('keydown', unlockNotificationAudio);

function playNotificationChime() {
  if (notificationAudio?.state !== 'running') return;
  const start = notificationAudio.currentTime;
  for (const [index, pitch] of [660, 880].entries()) {
    const tone = notificationAudio.createOscillator();
    const gain = notificationAudio.createGain();
    const time = start + index * 0.10;
    tone.type = 'sine';
    tone.frequency.value = pitch;
    gain.gain.setValueAtTime(0.001, time);
    gain.gain.exponentialRampToValueAtTime(0.09, time + 0.018);
    gain.gain.exponentialRampToValueAtTime(0.001, time + 0.23);
    tone.connect(gain).connect(notificationAudio.destination);
    tone.start(time);
    tone.stop(time + 0.24);
  }
}

function openFriendNotification(type, sender) {
  if (type === 'messages') {
    friendsUI.openChat(sender);
    get('chat-tab').focus();
  } else if (type === 'resolutions') {
    get('friend-resolutions-tab').click();
    get('friend-resolutions-tab').focus();
  } else {
    get('chat-tab').click();
    get('chat-tab').focus();
  }
}

function showNotifications(account, result) {
  const storageKey = 'resolve-seen-notifications:' + account;
  if (notificationAccount !== account) {
    notificationAccount = account;
    notificationList.replaceChildren();
    get('friend-notification-status').textContent = '';
    seenNotifications = new Set();
    try { seenNotifications = new Set(JSON.parse(sessionStorage.getItem(storageKey) || '[]')); } catch {}
  }
  const next = [];
  for (const target of notificationTargets) {
    for (const event of result[target.type] || []) {
      const key = [target.type, event.sender ?? event.owner, event.id].join(':');
      next.push({ ...target, ...event, key, title: target.title, resolution: event.title });
    }
  }
  for (const [button, label] of notificationTabs) {
    const alerts = notificationTargets.filter(target => target.button === button && result[target.type]?.length);
    button.classList.toggle('has-friend-notification', Boolean(alerts.length));
    button.setAttribute('aria-label', [label, ...alerts.map(alert => alert.title)].join(', '));
  }
  if (!account || !result.messages) return;
  const outstanding = new Set(next.map(event => event.key));
  for (const toast of [...notificationList.children]) {
    if (!outstanding.has(toast.dataset.notification)) toast.remove();
  }
  const fresh = next.filter(event => !seenNotifications.has(event.key));
  seenNotifications = outstanding;
  try { sessionStorage.setItem(storageKey, JSON.stringify([...seenNotifications])); } catch {}
  if (!fresh.length) return;
  const announcements = [];
  for (const event of fresh) {
    const detail = '@' + event.username + (event.resolution ? ' invited you to “' + event.resolution + '”.' : '');
    const toast = element('div', 'friend-notification');
    toast.dataset.notification = event.key;
    const text = element('div');
    text.append(element('strong', '', event.title), element('p', '', detail));
    const action = element('button', 'friend-notification-action', event.action);
    action.type = 'button';
    action.onclick = () => {
      toast.remove();
      openFriendNotification(event.type, event.sender ?? event.owner);
    };
    const close = element('button', 'friend-notification-close', '×');
    close.type = 'button';
    close.setAttribute('aria-label', 'Dismiss ' + event.title.toLowerCase());
    close.onclick = () => toast.remove();
    toast.append(text, action, close);
    notificationList.append(toast);
    announcements.push(event.title + ' from ' + detail);
  }
  get('friend-notification-status').textContent = announcements.join(' ');
  playNotificationChime();
}
if (friendsUI.hasInvite()) plannerTab = 'check-in';
const plannerTabs = [...document.querySelectorAll('.planner-tabs [role="tab"]')];
plannerTabs.forEach((tab, index) => {
  tab.onclick = () => {
    plannerTab = tab.getAttribute('aria-controls');
    if (plannerTab === 'calendar' && view !== 'week') {
      offset = weekOffset(dateKey(selectedMonth) === dateKey(monthStart(today)) ? today : selectedMonth);
      view = 'week';
    }
    render();
    void refreshWeeklyShares();
  };
  tab.onkeydown = event => {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    const last = plannerTabs.length - 1;
    const adjacent = (index + (event.key === 'ArrowLeft' ? -1 : 1) + plannerTabs.length) % plannerTabs.length;
    const next = plannerTabs[event.key === 'Home' ? 0 : event.key === 'End' ? last : adjacent];
    next.click();
    next.focus();
  };
});
let activityAccount;
let activityRequest;
let renderedActivity;
let leaderboardWeek;
let selectedActivityWeek;
let earliestActivityWeek;
let kudosWrites = new Set();

function showActivity(visible) {
  get('activity').hidden = !visible;
  const account = visible ? email : undefined;
  if (account === activityAccount) return;
  activityAccount = account;
  activityRequest = undefined;
  renderedActivity = undefined;
  leaderboardWeek = undefined;
  kudosWrites = new Set();
  get('activity-list').replaceChildren();
  selectedActivityWeek = undefined;
  earliestActivityWeek = undefined;
  get('activity-week-controls').hidden = !account;
  get('activity-previous').disabled = get('activity-current').disabled = get('activity-next').disabled = true;
  get('activity-leaderboard').hidden = true;
  get('activity-week').textContent = '';
  get('activity-kudos-status').textContent = '';
  get('activity-status').textContent = account ? 'Loading activity…' : 'Sign in to see your friends’ activity.';
  if (account) void refreshActivity();
}

function drawLeaderboard(activity, ownLogged) {
  const scores = activity.map(({ username, goals }) => ({
    username,
    logged: goals.reduce((sum, goal) => sum + goal.logged, 0),
  }));
  scores.push({ username: 'You', logged: ownLogged, own: true });
  const ranked = scores.filter(entry => entry.logged > 0)
    .sort((a, b) => b.logged - a.logged || a.username.localeCompare(b.username));
  const visible = ranked.map((entry, index) => ({ ...entry, place: index + 1 }))
    .filter(entry => entry.place <= 3 || entry.own);
  get('activity-leaderboard').hidden = false;
  get('activity-no-ranks').hidden = Boolean(ranked.length);
  get('activity-ranks').replaceChildren(...visible.map(({ username, logged, own, place }) => {
    const row = element('li');
    row.value = place;
    const rank = element('span', '', ['🥇', '🥈', '🥉'][place - 1] ?? '#' + place);
    rank.setAttribute('aria-label', 'Place ' + place);
    const score = element('strong', '', logged);
    score.setAttribute('aria-label', progressText({ logged }));
    row.append(rank, element('span', '', own ? 'You' : '@' + username), score);
    return row;
  }));
}

function kudosButton(friend, goal, week) {
  const button = element('button', 'activity-kudos');
  button.type = 'button';
  button.setAttribute('aria-label', 'Kudos for ' + goal.title);
  function update({ liked, kudos }) {
    button.setAttribute('aria-pressed', String(liked));
    button.textContent = (liked ? '♥' : '♡') + ' Kudos' + (kudos ? ' · ' + kudos : '');
  }
  update(goal);
  button.onclick = async () => {
    const writes = kudosWrites;
    writes.add(button);
    activityRequest = undefined;
    button.disabled = true;
    const status = get('activity-kudos-status');
    status.textContent = '';
    try {
      const liked = button.getAttribute('aria-pressed') !== 'true';
      const result = await api('friends/kudos', { friend, goal: goal.id, host: goal.host, week, liked }, accountHeader());
      if (writes !== kudosWrites) return;
      update(result);
      if (liked) scheduleMedalRefresh();
      renderedActivity = undefined;
      if (button.isConnected) status.textContent = liked ? 'Kudos sent for ' + goal.title + '.' : 'Kudos removed for ' + goal.title + '.';
    } catch (error) {
      if (writes === kudosWrites && button.isConnected) status.textContent = error.message;
    } finally {
      writes.delete(button);
      button.disabled = false;
      if (writes === kudosWrites && (selectedActivityWeek ?? currentActivityWeek()) !== week) void refreshActivity();
    }
  };
  return button;
}

function receivedKudos(goal) {
  const count = '♥ ' + goal.kudos + ' Kudos';
  if (!goal.kudosSenders?.length) return element('span', '', count);
  const details = element('details', 'received-kudos');
  const summary = element('summary', 'activity-kudos', count);
  summary.setAttribute('aria-label', 'People who gave kudos for ' + goal.title);
  const names = goal.kudosSenders.map(username => '@' + username).join(', ');
  summary.title = names;
  details.append(summary, element('p', 'received-kudos-names', names));
  return details;
}

function activitySections(activity, received, week, historical = false) {
  queueMicrotask(updateVisibleCheckInPhotos);
  const sections = activity.map(({ id, username, goals }) => {
    if (historical) goals = goals.filter(goal => goal.planned || goal.logged || goal.kudos);
    const section = element('section', 'activity-card');
    section.append(element('h3', '', '@' + username));
    const list = element('ul', 'friends-list');
    for (const goal of goals) {
      const row = element('li', 'activity-resolution');
      const actions = element('div', 'activity-resolution-actions');
      actions.append(element('span', '', progressText(goal)), kudosButton(id, goal, week));
      row.append(element('strong', '', goal.title), actions);
      if (goal.planned) {
        const bar = element('progress');
        bar.max = goal.planned;
        bar.value = goal.done;
        bar.setAttribute('aria-label', goal.title + ' weekly progress');
        row.append(bar);
      }
      row.append(checkInPhotoGallery(goal.id, week, goal.host ?? id, id));
      list.append(row);
    }
    section.append(goals.length ? list : element('p', '', historical ? 'No activity this week.' : 'No visible resolutions.'));
    return section;
  });
  if (received?.length) {
    const section = element('section', 'activity-card activity-received');
    const list = element('ul', 'friends-list');
    for (const goal of received) {
      const row = element('li');
      row.append(element('strong', '', goal.title), receivedKudos(goal));
      list.append(row);
    }
    section.append(element('h3', '', 'Kudos you received'), list);
    sections.unshift(section);
  }
  return sections;
}

function currentActivityWeek() {
  return dateKey(weekFor(new Date()));
}

function updateActivityWeekControls(week, current) {
  get('activity-previous').disabled = !earliestActivityWeek || week <= earliestActivityWeek;
  get('activity-current').disabled = get('activity-next').disabled = week >= current;
}

function navigateActivityWeek(direction) {
  if (!activityAccount) return;
  const current = currentActivityWeek();
  const viewed = selectedActivityWeek ?? current;
  const next = direction ? dateKey(addDays(parseDate(viewed), direction * 7)) : current;
  if (next > current || (earliestActivityWeek && next < earliestActivityWeek) || next === viewed) return;
  selectedActivityWeek = next === current ? undefined : next;
  activityRequest = undefined;
  renderedActivity = undefined;
  void refreshActivity();
}

get('activity-previous').onclick = () => navigateActivityWeek(-1);
get('activity-current').onclick = () => navigateActivityWeek(0);
get('activity-next').onclick = () => navigateActivityWeek(1);

async function refreshActivity() {
  if (!activityAccount || document.hidden || activityRequest || kudosWrites.size) return;
  const current = currentActivityWeek();
  const week = selectedActivityWeek ?? current;
  const monday = parseDate(week);
  updateActivityWeekControls(week, current);
  if (leaderboardWeek !== week) {
    get('activity-list').replaceChildren();
    get('activity-week').textContent = weekFormat.formatRange(monday, addDays(monday, 6));
    get('activity-status').textContent = 'Loading activity…';
    get('activity-kudos-status').textContent = '';
    leaderboardWeek = week;
    get('activity-leaderboard').hidden = true;
    get('activity-ranks').replaceChildren();
    get('activity-leaderboard-week').textContent = weekFormat.formatRange(monday, addDays(monday, 6));
  }
  const query = new URLSearchParams({ week });
  const request = api('friends/activity?' + query, undefined, accountHeader());
  activityRequest = request;
  try {
    const { activity, received, earliest, ownLogged = 0 } = await request;
    if (activityRequest !== request || (selectedActivityWeek ?? currentActivityWeek()) !== week) return;
    earliestActivityWeek = earliest;
    updateActivityWeekControls(week, currentActivityWeek());
    const snapshot = JSON.stringify([week, activity, received, earliest, ownLogged]);
    if (snapshot === renderedActivity) return;
    renderedActivity = snapshot;
    get('activity-week').textContent = rangeFormat.format(monday) + ' – ' + weekFormat.format(addDays(monday, 6));
    get('activity-status').textContent = activity.length ? '' : 'No friends yet. Use Add friend to get started.';
    drawLeaderboard(activity, ownLogged);
    get('activity-list').replaceChildren(...activitySections(activity, received, week, week !== current));
  } catch (error) {
    if (activityRequest !== request) return;
    renderedActivity = undefined;
    get('activity-list').replaceChildren();
    get('activity-leaderboard').hidden = true;
    get('activity-status').textContent = error.message;
  } finally {
    if (activityRequest === request) activityRequest = undefined;
  }
}
setInterval(refreshActivity, 30_000);
document.addEventListener('visibilitychange', refreshActivity);
window.addEventListener('focus', refreshActivity);

const calendarStatus = get('calendar-status');
const calendarGrid = get('calendar-grid');
const calendarScroll = get('calendar-scroll');
const calendarDay = new Intl.DateTimeFormat(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
const calendarTime = new Intl.DateTimeFormat(undefined, { timeStyle: 'short' });
let calendarWeek;
let calendarMonday;
let calendarRequest;
let calendarPaused = false;
let calendarError = calendarReturn.has('calendarError')
  ? 'Google Calendar could not connect. Try connecting again.' : '';
const syncSection = get('calendar-sync');
const syncToggle = get('calendar-sync-toggle');
const syncStatus = get('calendar-sync-status');
let syncRequest;
let syncState;
let syncConsentError = calendarReturn.has('calendarSyncError');

function accountHeader() {
  return { 'X-Resolve-Account': encodeURIComponent(email) };
}

async function beginCalendarConsent(path, headers) {
  const response = await fetch(path, { headers, redirect: 'error' });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error);
  const target = new URL(result.url);
  if (target.origin !== 'https://accounts.google.com' || target.pathname !== '/o/oauth2/v2/auth' ||
      target.username || target.password || target.hash) throw new Error('Google authorization is unavailable.');
  return target.href;
}

function showSyncState(state) {
  syncState = state;
  syncToggle.checked = state.enabled;
  syncToggle.disabled = false;
  syncStatus.textContent = state.error || (syncConsentError ? 'Google did not grant sync access. Turn sync on to try again.'
    : state.pending ? 'Syncing scheduled check-ins…'
    : state.enabled && !state.connected ? 'Sync is on. Turn it off and back on to connect your Google events here.'
    : state.enabled ? 'Scheduled check-ins sync to your Resolve calendar.'
    : state.authorized ? 'Sync is off. Events already in Google Calendar stay there.'
    : 'Shows your Google events here and sends scheduled check-ins to a separate Resolve calendar.');
}

async function refreshSync() {
  if (syncSection.hidden || plannerTab !== 'calendar' || syncRequest || document.hidden) return;
  const request = Symbol();
  syncRequest = request;
  try {
    const result = await api('calendar/sync', undefined, accountHeader());
    if (syncRequest === request) showSyncState(result);
  } catch (error) {
    if (syncRequest === request) syncStatus.textContent = error.message;
  } finally {
    if (syncRequest === request) syncRequest = undefined;
  }
}

syncToggle.onchange = async () => {
  const request = Symbol();
  const headers = accountHeader();
  syncRequest = request;
  syncConsentError = false;
  syncToggle.disabled = true;
  try {
    const result = await api('calendar/sync', { enabled: syncToggle.checked }, headers);
    if (syncRequest !== request) return;
    if (!result.needsConsent) { showSyncState(result); return; }
    syncStatus.textContent = 'Opening Google to approve calendar sync…';
    const url = await beginCalendarConsent('/auth/google/calendar/sync', headers);
    if (syncRequest === request) location.assign(url);
  } catch (error) {
    if (syncRequest !== request) return;
    showSyncState(syncState);
    syncStatus.textContent = error.message;
  } finally {
    if (syncRequest === request) syncRequest = undefined;
  }
};

function calendarBlock(event, start, end) {
  const title = event.summary || 'Untitled event';
  const block = element('div', 'calendar-event');
  if (start) {
    const time = element('time', '', calendarTime.format(start));
    time.dateTime = start.toISOString();
    block.append(time);
  }
  block.append(element('strong', '', title));
  block.title = start ? `${title} · ${calendarTime.format(start)}–${calendarTime.format(end)}` : title;
  return block;
}

function timedCalendarDay(column, date, events) {
  const morning = new Date(date);
  morning.setHours(0, 0, 0, 0);
  const tomorrow = addDays(date, 1);
  tomorrow.setHours(0, 0, 0, 0);
  const minute = time => time.getHours() * 60 + time.getMinutes();
  const entries = events.flatMap(event => {
    const start = new Date(event.start?.dateTime);
    if (Number.isNaN(start.getTime())) return [];
    const suppliedEnd = new Date(event.end?.dateTime);
    const end = suppliedEnd > start ? suppliedEnd : new Date(start.getTime() + 30 * 60_000);
    if (start >= tomorrow || end <= morning) return [];
    const top = start < morning ? 0 : minute(start);
    const bottom = end >= tomorrow ? 1440 : minute(end);
    return [{ event, start, end, top, bottom: Math.max(top + 20, bottom) }];
  }).sort((a, b) => a.top - b.top || b.bottom - a.bottom);

  let lanes = [];
  let group = [];
  function placeGroup() {
    const width = 100 / lanes.length;
    for (const entry of group) {
      const block = calendarBlock(entry.event, entry.start, entry.end);
      block.style.top = (entry.top / 14.4) + '%';
      block.style.height = ((Math.min(entry.bottom, 1440) - entry.top) / 14.4) + '%';
      block.style.left = `calc(${entry.lane * width}% + 2px)`;
      block.style.width = `calc(${width}% - 4px)`;
      column.append(block);
    }
  }
  for (const entry of entries) {
    if (group.length && lanes.every(end => end <= entry.top)) {
      placeGroup();
      lanes = [];
      group = [];
    }
    const free = lanes.findIndex(end => end <= entry.top);
    entry.lane = free === -1 ? lanes.length : free;
    lanes[entry.lane] = entry.bottom;
    group.push(entry);
  }
  if (group.length) placeGroup();
}

function drawCalendar(events) {
  const days = Array.from({ length: 7 }, (_, index) => addDays(calendarMonday, index));
  const headings = days.map(day => element('div', dateKey(day) === todayKey ? 'calendar-date today' : 'calendar-date', calendarDay.format(day)));
  const allDay = days.map(day => {
    const cell = element('div', 'calendar-all-day');
    const key = dateKey(day);
    for (const event of events) {
      const start = event.start?.date;
      const end = event.end?.date;
      if (start && start <= key && (end ? key < end : key === start)) cell.append(calendarBlock(event));
    }
    return cell;
  });
  const hours = element('div', 'calendar-hours');
  for (let hour = 0; hour < 24; hour++) {
    const label = new Date(2026, 0, 1, hour);
    hours.append(element('div', 'calendar-hour', calendarTime.format(label)));
  }
  const columns = days.map((day, index) => {
    const column = element('section', dateKey(day) === todayKey ? 'calendar-day today' : 'calendar-day');
    column.setAttribute('aria-label', headings[index].textContent);
    timedCalendarDay(column, day, events);
    return column;
  });
  calendarGrid.replaceChildren(element('div', 'calendar-gutter'), ...headings,
    element('div', 'calendar-all-day-label', 'All day'), ...allDay, hours, ...columns);
}

function showCalendar({ connected, events = [], more, expired }) {
  const reveal = connected && calendarScroll.hidden;
  calendarScroll.hidden = !connected;
  if (connected) {
    drawCalendar(events);
    if (reveal) calendarScroll.scrollTop = 8 * calendarGrid.querySelector('.calendar-hour').offsetHeight;
  } else calendarGrid.replaceChildren();
  if (connected) calendarError = '';
  if (expired) {
    calendarError = 'Calendar access expired.';
    void refreshSync();
  }
  calendarStatus.textContent = calendarError || (connected
    ? more ? 'Showing the first 50 events.' : events.length ? '' : 'No events this week.'
    : '');
}

async function refreshCalendar() {
  if (!calendarWeek || calendarPanel.hidden || calendarRequest || calendarPaused || document.hidden) return;
  const request = Symbol();
  calendarRequest = request;
  try {
    const result = await api('calendar?' + calendarWeek, undefined, accountHeader());
    if (calendarRequest === request) showCalendar(result);
  } catch (error) {
    if (calendarRequest !== request) return;
    if (error.status === 401) {
      calendarPaused = true;
      showCalendar({ connected: false });
    }
    calendarStatus.textContent = error.message;
  } finally {
    if (calendarRequest === request) calendarRequest = undefined;
  }
}

function resetCalendar() {
  calendarWeek = undefined;
  calendarRequest = undefined;
  calendarPaused = false;
  showCalendar({ connected: false });
  syncRequest = undefined;
  syncState = undefined;
  syncToggle.checked = false;
  syncToggle.disabled = true;
  syncStatus.textContent = '';
}

function showCalendarWeek(monday) {
  calendarPanel.hidden = !monday;
  syncSection.hidden = !monday || !email || !googleEnabled;
  if (!monday || !email || !googleEnabled) {
    calendarWeek = undefined;
    calendarRequest = undefined;
    if (monday) {
      calendarStatus.textContent = email ? 'Google Calendar is unavailable on this server.' : 'Sign in to connect Google Calendar.';
    }
    return;
  }
  const start = new Date(monday);
  start.setHours(0, 0, 0, 0);
  const end = addDays(monday, 7);
  end.setHours(0, 0, 0, 0);
  const week = new URLSearchParams({ start: start.toISOString(), end: end.toISOString() }).toString();
  if (calendarWeek === week) return;
  calendarWeek = week;
  calendarMonday = monday;
  calendarRequest = undefined;
  calendarGrid.replaceChildren();
  calendarScroll.hidden = true;
  calendarStatus.textContent = calendarError || 'Loading calendar…';
  refreshCalendar();
  refreshSync();
}

setInterval(refreshCalendar, 60_000);
setInterval(refreshWeeklyShares, 30_000);
document.addEventListener('visibilitychange', refreshWeeklyShares);
document.addEventListener('visibilitychange', refreshCalendar);
setInterval(refreshSync, 60_000);
setInterval(() => { if (syncState?.pending) refreshSync(); }, 5_000);
document.addEventListener('visibilitychange', refreshSync);

const themeOptions = [...get('themes').querySelectorAll('input')];
const themeKey = 'resolve-theme';
let guestTheme = document.documentElement.dataset.theme;
try {
  const savedTheme = localStorage.getItem(themeKey);
  if (themeOptions.some(option => option.value === savedTheme)) guestTheme = savedTheme;
} catch {}
function applyTheme(theme) {
  const option = themeOptions.find(option => option.value === theme) || themeOptions[0];
  option.checked = true;
  document.documentElement.dataset.theme = option.value;
  const page = getComputedStyle(document.documentElement).getPropertyValue('--page').trim();
  document.querySelector('meta[name="theme-color"]').content = page;
}
const themePicker = get('themes');
themePicker.onchange = event => {
  const theme = event.target.value;
  const previousTheme = document.documentElement.dataset.theme;
  applyTheme(theme);
  if (!email) {
    guestTheme = theme;
    try { localStorage.setItem(themeKey, theme); } catch {}
    return;
  }
  const accountEmail = email;
  themePicker.disabled = true;
  saveQueue = saveQueue.then(async () => {
    try {
      await api('theme', { email: accountEmail, theme });
      get('status').textContent = '';
    } catch (error) {
      applyTheme(previousTheme);
      get('status').textContent = error.message;
    } finally {
      themePicker.disabled = false;
    }
  });
};

applyTheme(guestTheme);
render();
themePicker.disabled = true;
get('account').disabled = true;
get('add-friend').disabled = true;
api('session').then(session => {
  googleEnabled = Boolean(session.googleEnabled);
  if (session.email) applySession(session);
  else applyTheme(guestTheme);
})
  .catch(error => { applyTheme(guestTheme); get('status').textContent = error.message; })
  .finally(() => {
    themePicker.disabled = false;
    get('account').disabled = false;
    get('add-friend').disabled = false;
    const googleError = new URLSearchParams(location.search).get('googleError');
    if (googleError) {
      openAccount(friendsUI.hasInvite() ? 'register' : 'login');
      get('account-error').textContent = googleError === 'existing'
        ? 'This email already has a password account. Sign in with your email and password.'
        : 'Google sign-in could not be completed. Try again or use your email and password.';
      history.replaceState(null, '', '/');
    } else if (friendsUI.hasInvite()) {
      if (email) void friendsUI.promptInvite();
      else openAccount('register');
    }
    if (calendarReturn.has('calendar') || calendarReturn.has('calendarError') || calendarReturn.has('calendarSyncError')) {
      history.replaceState(null, '', '/');
    }
  });
