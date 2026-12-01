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
const dateKey = date => [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0')].join('-');
const parseDate = key => new Date(key + 'T12:00:00');
function addDays(date, count) {
  const next = new Date(date);
  next.setDate(next.getDate() + count);
  return next;
}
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
let selectedMonth = new Date(today.getFullYear(), today.getMonth(), 1, 12);
let googleEnabled = false;
let category = 'All resolutions';
let editingId = '';
let accountMode = 'login';
let saveQueue = Promise.resolve();
let authPending = false;

async function api(path, data) {
  const response = await fetch('/api/' + path, data === undefined ? {} : {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data),
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error);
  return result;
}

function save() {
  if (!email) {
    try { localStorage.setItem(guestKey, JSON.stringify(tracker)); get('status').textContent = ''; }
    catch { get('status').textContent = 'Browser storage is unavailable.'; }
    return;
  }
  const snapshot = structuredClone(tracker);
  saveQueue = saveQueue.then(async () => {
    try { await api('tracker', snapshot); get('status').textContent = ''; }
    catch (error) { get('status').textContent = error.message; }
  });
}

function endDate(goal) {
  if (goal.duration === 'custom') return goal.end;
  const start = parseDate(goal.start);
  if (goal.duration === 'week') return dateKey(addDays(start, 6));
  const months = { month: 1, quarter: 3, half: 6, year: 12 }[goal.duration];
  const next = new Date(start.getFullYear(), start.getMonth() + months, 1, 12);
  const lastDay = new Date(next.getFullYear(), next.getMonth() + 1, 0).getDate();
  next.setDate(Math.min(start.getDate(), lastDay));
  return dateKey(addDays(next, -1));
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

function weekFor(date) {
  return addDays(date, -((date.getDay() + 6) % 7));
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

function occurrenceKey(goal, date, end) {
  const key = dateKey(date);
  if (key < goal.start || key > end) return null;
  const repeat = goal.repeat || 'flex';
  if (repeat === 'flex') return dateKey(weekFor(date));
  if (repeat === 'weekly' && date.getDay() !== Number(goal.weekday)) return null;
  const step = repeat === 'alternate' ? 2 : repeat === 'custom' ? Number(goal.interval) * (goal.unit === 'weeks' ? 7 : 1) : 1;
  const daysSinceStart = (Date.parse(key) - Date.parse(goal.start)) / 86_400_000;
  return daysSinceStart % step === 0 ? 'day:' + key : null;
}

function stats(start, end) {
  const first = dateKey(start);
  const last = dateKey(end);
  const active = tracker.goals.filter(goal => goal.start <= last && endDate(goal) >= first);
  let planned = 0;
  let done = 0;
  for (const goal of active) {
    const goalEnd = endDate(goal);
    const checks = tracker.checks[goal.id] || {};
    for (let date = weekFor(start); date <= end; date = addDays(date, 1)) {
      const key = occurrenceKey(goal, date, goalEnd);
      if (!key) continue;
      const day = dateKey(date);
      const flexible = !goal.repeat || goal.repeat === 'flex';
      const check = checks[key];
      if (flexible) {
        const defaultDay = key < goal.start ? goal.start : key;
        if (day !== defaultDay) continue;
        const checked = check >= defaultDay && check <= goalEnd && check <= dateKey(addDays(weekFor(date), 6));
        const countedDay = checked ? check : defaultDay;
        if (countedDay < first || countedDay > last) continue;
        planned++;
        if (checked) done++;
      } else if (day >= first) {
        planned++;
        if (check === day) done++;
      }
    }
  }
  return { active, planned, done };
}

function renderOverview(start) {
  const months = view === 'year';
  const end = months ? new Date(start.getFullYear(), 11, 31, 12) : addDays(monthStart(start, 1), -1);
  const cards = [];
  for (let cursor = months ? start : weekFor(start); cursor <= end; cursor = months ? monthStart(cursor, 1) : addDays(cursor, 7)) {
    const first = cursor < start ? start : cursor;
    const periodEnd = months ? addDays(monthStart(cursor, 1), -1) : addDays(cursor, 6);
    const last = periodEnd > end ? end : periodEnd;
    const { planned, done } = stats(first, last);
    const button = element('button', 'period-card');
    button.type = 'button';
    const label = months ? new Intl.DateTimeFormat(undefined, { month: 'long' }).format(cursor)
      : rangeFormat.format(first) + ' – ' + rangeFormat.format(last);
    const bar = element('progress');
    bar.max = planned || 1;
    bar.value = done;
    bar.setAttribute('aria-label', label + ' progress');
    button.append(element('strong', '', label), bar, element('small', '', planned ? done + ' / ' + planned + ' complete' : 'No check-ins'));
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
  const monday = addDays(thisMonday, offset * 7);
  const days = Array.from({ length: 7 }, (_, index) => addDays(monday, index));
  const dates = days.map(dateKey);
  const weekly = view === 'week';
  const yearStart = new Date(selectedMonth.getFullYear(), 0, 1, 12);
  const start = weekly ? monday : view === 'month' ? selectedMonth : yearStart;
  const end = weekly ? days[6] : addDays(monthStart(start, view === 'month' ? 1 : 12), -1);
  get('week-label').textContent = weekly ? rangeFormat.format(monday) + ' – ' + weekFormat.format(days[6])
    : view === 'month' ? monthFormat.format(start) : start.getFullYear();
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
  get('filters').closest('.categories').hidden = !weekly;
  const { active, planned, done: completed } = stats(start, end);
  const percentage = planned ? Math.round(100 * completed / planned) : 0;
  get('percent').textContent = percentage + '%';
  const flower = get('flower');
  const growth = percentage / 100;
  flower.style.setProperty('--tilt', (planned ? -35 * (1 - growth) : 0) + 'deg');
  flower.style.setProperty('--bloom', planned ? 0.38 + 0.62 * growth : 0.38);
  flower.style.setProperty('--petal-color', (planned ? percentage : 20) + '%');
  get('progress-copy').textContent = planned ? `${completed} of ${planned} check-ins complete` : 'No check-ins in this period';
  if (!weekly) { renderOverview(start); return; }
  const filters = ['All resolutions', ...Object.keys(categories)];
  get('filters').replaceChildren(...filters.map(name => {
    const button = element('button', 'filter');
    button.type = 'button';
    button.setAttribute('aria-pressed', category === name);
    button.append(icon(name), document.createTextNode(name), element('span', 'count', active.filter(goal => name === 'All resolutions' || goal.category === name).length));
    button.onclick = () => { category = name; render(); };
    return button;
  }));

  const grid = get('grid');
  grid.replaceChildren();
  const header = grid.createTHead().insertRow();
  const first = element('th', '', 'Resolution');
  first.scope = 'col';
  header.append(first);
  days.forEach((date, index) => {
    const th = element('th', dates[index] === todayKey ? 'today' : '', weekdayFormat.format(date));
    th.scope = 'col';
    th.append(element('span', 'day-number', date.getDate()));
    header.append(th);
  });

  const body = grid.createTBody();
  const visible = active.filter(goal => category === 'All resolutions' || goal.category === category);
  if (!visible.length) {
    const cell = body.insertRow().insertCell();
    cell.colSpan = 8;
    cell.className = 'empty';
    cell.textContent = 'No resolutions in this view.';
  }
  for (const goal of visible) {
    const row = body.insertRow();
    const heading = element('th');
    heading.scope = 'row';
    const [tone, tint] = categories[goal.category];
    heading.style.setProperty('--tone', tone);
    heading.style.setProperty('--tint', tint);
    const edit = element('button', 'goal-link', goal.title);
    edit.type = 'button';
    edit.setAttribute('aria-label', 'Edit ' + goal.title);
    edit.onclick = () => openGoal(goal);
    const tag = element('span', 'tag');
    tag.append(icon(goal.category), document.createTextNode(goal.category));
    heading.append(edit, tag, element('span', 'duration', durations[goal.duration]), element('span', 'schedule', repeatLabel(goal)));
    row.append(heading);
    const end = endDate(goal);
    dates.forEach((date, index) => {
      const cell = row.insertCell();
      const key = occurrenceKey(goal, days[index], end);
      if (!key) {
        cell.className = 'inactive';
        cell.textContent = '—';
        return;
      }
      const checkbox = element('input');
      checkbox.type = 'checkbox';
      checkbox.checked = tracker.checks[goal.id]?.[key] === date;
      cell.classList.toggle('marked', checkbox.checked);
      checkbox.setAttribute('aria-label', `${goal.title}, ${weekFormat.format(days[index])}`);
      checkbox.onchange = () => {
        tracker.checks[goal.id] ??= {};
        if (checkbox.checked) tracker.checks[goal.id][key] = date;
        else delete tracker.checks[goal.id][key];
        save();
        render();
        document.querySelectorAll('#grid input').forEach(input => {
          if (input.getAttribute('aria-label') === checkbox.getAttribute('aria-label')) input.focus();
        });
      };
      cell.append(checkbox);
    });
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

function openGoal(goal) {
  goalForm.reset();
  goalForm.elements.title.setCustomValidity('');
  editingId = goal?.id || '';
  get('goal-heading').textContent = goal ? 'Edit resolution' : 'New resolution';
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
  syncEnd();
  get('goal-dialog').showModal();
}
get('add').onclick = () => openGoal();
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
goalForm.onsubmit = event => {
  event.preventDefault();
  const fields = Object.fromEntries(new FormData(goalForm));
  const title = fields.title.trim();
  if (!title) {
    goalForm.elements.title.setCustomValidity('Enter a resolution.');
    goalForm.reportValidity();
    return;
  }
  const goal = { ...fields, title, id: editingId || crypto.randomUUID() };
  if (goal.duration !== 'custom') delete goal.end;
  if (goal.repeat !== 'weekly') delete goal.weekday;
  if (goal.repeat !== 'custom') {
    delete goal.interval;
    delete goal.unit;
  }
  if (editingId) tracker.goals = tracker.goals.map(item => item.id === editingId ? goal : item);
  else tracker.goals.push(goal);
  save();
  get('goal-dialog').close();
  render();
};
get('delete').onclick = () => {
  if (!confirm('Delete this resolution and its check-ins?')) return;
  tracker.goals = tracker.goals.filter(goal => goal.id !== editingId);
  delete tracker.checks[editingId];
  save();
  get('goal-dialog').close();
  render();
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

function setupAccount(mode) {
  accountMode = mode;
  get('account-error').textContent = '';
  const signedIn = Boolean(email);
  const creating = mode === 'register';
  const heading = signedIn ? 'My account' : creating ? 'Create account' : 'Sign in';
  get('account-heading').textContent = heading;
  get('account-email').hidden = !signedIn;
  get('account-email').textContent = email;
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
  get('switch-mode').textContent = creating ? 'Sign in instead' : 'Create account';
  get('account-submit').textContent = signedIn ? 'Sign out' : heading;
}
get('account').onclick = () => {
  if (authPending) return;
  accountForm.reset();
  setupAccount('login');
  get('account-dialog').showModal();
};
get('switch-mode').onclick = () => setupAccount(accountMode === 'login' ? 'register' : 'login');
function applySession(session) {
  email = session.email || '';
  tracker = session.tracker || guestTracker();
  offset = 0;
  category = 'All resolutions';
  render();
}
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
  } catch (error) {
    get('account-error').textContent = error.message;
  } finally {
    authPending = false;
    submit.disabled = switchMode.disabled = false;
  }
};

const themeOptions = [...get('themes').querySelectorAll('input')];
const themeKey = 'resolve-theme';
let savedTheme;
try { savedTheme = localStorage.getItem(themeKey); } catch {}
const defaultTheme = themeOptions.find(option => option.value === savedTheme) || themeOptions[0];
function applyTheme(theme) {
  document.documentElement.dataset.theme = theme;
  const page = getComputedStyle(document.documentElement).getPropertyValue('--page').trim();
  document.querySelector('meta[name="theme-color"]').content = page;
}
defaultTheme.checked = true;
applyTheme(defaultTheme.value);
get('themes').onchange = event => {
  applyTheme(event.target.value);
  try { localStorage.setItem(themeKey, event.target.value); } catch {}
};

render();
get('account').disabled = true;
api('session').then(session => { googleEnabled = Boolean(session.googleEnabled); if (session.email) applySession(session); })
  .catch(error => { get('status').textContent = error.message; })
  .finally(() => {
    get('account').disabled = false;
    const googleError = new URLSearchParams(location.search).get('googleError');
    if (googleError) {
      get('account').click();
      get('account-error').textContent = googleError === 'existing'
        ? 'This email already has a password account. Sign in with your email and password.'
        : 'Google sign-in could not be completed. Try again or use your email and password.';
      history.replaceState(null, '', '/');
    }
  });
