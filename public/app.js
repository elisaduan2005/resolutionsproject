import { tourData } from './tour-data.js';
import { profilePicture, setupProfiles, linkHandles, handleLink } from './profiles.js';
import { addDays, checkInCount, dateKey, endDate, occurrenceKey, parseDate, resolutionStatus, setCheckInCount, weekFor } from './schedule.js';
import { createFriendsUI } from './friends.js';
import { medals as medalCatalog } from './medals.js';

const sampleApi = location.search === '?tour=1' ? tourData(new Date()) : null;
const get = id => document.getElementById(id);
const showMember = setupProfiles({ get, api, accountHeader, element, icon, pendingSaves: () => saveQueue });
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
let today = new Date();
let todayKey = dateKey(today);
let thisMonday = weekFor(today);
const rangeFormat = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' });
const weekdayFormat = new Intl.DateTimeFormat(undefined, { weekday: 'short' });
const weekFormat = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
let tracker = { goals: [], checks: {} };
let email = '';
let offset = 0;
let view = 'week';

const calendarReturn = new URLSearchParams(location.search);
let plannerTab = calendarReturn.has('calendar') || calendarReturn.has('calendarError') || calendarReturn.has('calendarSyncError') ? 'calendar' : 'check-in';
let chatLink = location.hash.match(/^#chat(?:=([1-9]\d*))?$/);
if (chatLink || location.hash === '#friends') plannerTab = 'chat';
try {
  const savedLink = !sampleApi && sessionStorage.getItem('resolve-open-friend-tab');
  if (savedLink) {
    sessionStorage.removeItem('resolve-open-friend-tab');
    chatLink ||= savedLink.match(/^#chat(?:=([1-9]\d*))?$/);
    plannerTab = savedLink === '#friend-resolutions' && !chatLink ? 'check-in' : 'chat';
  }
} catch {}
let selectedMonth = new Date(today.getFullYear(), today.getMonth(), 1, 12);
let googleEnabled = false;
let dailyOffset = 0;

let editingId = '';
let challengeOwner;
let newGoalId = '';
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

async function api(path, data, headers = {}) {
  if (sampleApi) return sampleApi(path);
  const options = data === undefined ? { headers } : {
    method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify(data),
  };
  const response = await fetch('/api/' + path, { ...options, redirect: 'error' });
  const result = await response.json();
  if (!response.ok) throw Object.assign(new Error(result.error), { status: response.status, code: result.code });
  return result;
}

function save() {
  if (!email) return;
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
  path.setAttribute('d', icons[name] || icons.Personal);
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

function acceptedGoals() {
  return new Set(weeklyShares.outgoing.filter(share => share.accepted).map(share => share.goal));
}

function personalResolutions() {
  const shared = acceptedGoals();
  return tracker.goals.filter(goal => goal && !shared.has(goal.id));
}

const historyLabels = {
  done: ['✓', 'Complete'], partial: ['◐', 'Partial'], missed: ['', 'Missed'],
  pending: ['○', 'Upcoming or due today'], off: ['–', 'Not scheduled'],
};
const historyFilter = get('history-filter');
historyFilter.onchange = () => render();

function dailyGoals(date) {
  const day = dateKey(date);
  const shared = acceptedGoals();
  const own = tracker.goals.filter(goal => goal &&
    (!shared.has(goal.id) || endDate(goal) >= day));
  const joined = weeklyShares.received.map(item => item.goal).filter(goal => endDate(goal) >= day);
  return [...own, ...joined];
}

function joinedChallenge(goal) {
  return weeklyShares.received.find(item => item.goal === goal);
}

function taskStatus(day, goal) {
  const joined = joinedChallenge(goal);
  return resolutionStatus(day, goal, joined ? joined.checks : tracker.checks[goal.id], todayKey);
}

function daySummary(day, goals) {
  const states = goals.map(goal => taskStatus(day, goal));
  const done = states.filter(state => state === 'done').length;
  const planned = states.filter(state => state !== 'off').length;
  const state = !planned ? 'off' : done === planned ? 'done' : done ? 'partial'
    : states.includes('missed') ? 'missed' : 'pending';
  return { done, planned, logged: done, state, states };
}

function statusMark(state) {
  const [symbol, label] = historyLabels[state];
  const mark = element('span', 'history-mark ' + state, symbol);
  mark.setAttribute('role', 'img');
  mark.setAttribute('aria-label', label);
  mark.title = label;
  return mark;
}

function historyGoal(goal) {
  const item = element('div', 'history-goal');
  const text = element('div');
  text.append(element('strong', '', goal.title), element('small', '', repeatLabel(goal)));
  item.append(icon(goal.category), text);
  return item;
}

function historyMonth(start, goals) {
  const month = element('section', 'history-month');
  const grid = element('div', 'month-days');
  const first = weekFor(start);
  for (let i = 0; i < 7; i++) grid.append(element('small', '', weekdayFormat.format(addDays(first, i))));
  const end = monthStart(start, 1);
  for (let day = start; day < end; day = addDays(day, 1)) {
    const { done, planned, state, states } = daySummary(day, goals);
    const label = weekFormat.format(day);
    const button = element('button', 'history-day ' + state);
    button.type = 'button';
    if (day.getDate() === 1) button.style.gridColumnStart = (day.getDay() + 6) % 7 + 1;
    if (dateKey(day) === todayKey) button.setAttribute('aria-current', 'date');
    button.title = label + ' · ' + historyLabels[state][1] + (planned ? ' · ' + done + '/' + planned : '');
    button.setAttribute('aria-label', button.title);
    button.append(element('span', '', day.getDate()), statusMark(state));
    const tasks = element('span', 'calendar-tasks');
    for (const [i, goal] of goals.entries()) {
      if (states[i] === 'off' || tasks.childElementCount >= 2) continue;
      const task = element('span', 'calendar-task');
      task.append(statusMark(states[i]), element('span', '', goal.title));
      tasks.append(task);
    }
    if (planned > 2) tasks.append(element('span', 'more-tasks', '+' + (planned - 2) + ' more'));
    button.append(tasks);
    if (planned) button.append(element('small', 'calendar-count', done + ' / ' + planned));
    button.onclick = () => {
      get('history-date').textContent = label;
      get('history-tasks').replaceChildren(...goals.map((goal, i) => {
        const row = element('li');
        row.append(statusMark(states[i]), historyGoal(goal), element('small', '', historyLabels[states[i]][1]));
        return row;
      }));
      if (!goals.length) get('history-tasks').append(element('li', '', 'No resolutions yet.'));
      get('history-dialog').showModal();
    };
    grid.append(button);
  }
  month.append(grid);
  return month;
}

function renderOverview(start) {
  const all = personalResolutions();
  const filter = historyFilter.value;
  historyFilter.replaceChildren(new Option('All resolutions', ''), ...all.map(goal => new Option(goal.title, goal.id)));
  if (all.some(goal => goal.id === filter)) historyFilter.value = filter;
  const goals = all.filter(goal => !historyFilter.value || goal.id === historyFilter.value);
  const overview = get('overview');
  overview.className = 'history-' + view;
  if (view !== 'week') {
    overview.replaceChildren();
    if (view === 'year') {
      const picker = element('div', 'month-picker');
      picker.setAttribute('role', 'group');
      picker.setAttribute('aria-label', 'Choose a month');
      const format = new Intl.DateTimeFormat(undefined, { month: 'short' });
      for (let i = 0; i < 12; i++) {
        const month = new Date(start.getFullYear(), i, 1, 12);
        const button = element('button', '', format.format(month));
        button.type = 'button';
        button.setAttribute('aria-pressed', String(i === start.getMonth()));
        button.onclick = () => {
          selectedMonth = month;
          render();
          overview.querySelector('.month-picker [aria-pressed=true]').focus({ preventScroll: true });
        };
        picker.append(button);
      }
      overview.append(picker);
    }
    overview.append(historyMonth(start, goals));
    return;
  }
  const table = element('table', 'history-table');
  table.setAttribute('aria-label', 'Weekly resolution history');
  const header = table.createTHead().insertRow();
  header.append(element('th', '', 'Resolution'));
  const days = Array.from({ length: 7 }, (_, i) => addDays(start, i));
  for (const day of days) {
    const th = element('th', dateKey(day) === todayKey ? 'today' : '', weekdayFormat.format(day));
    th.append(element('span', 'day-number', day.getDate()), statusMark(daySummary(day, goals).state));
    header.append(th);
  }
  const body = table.createTBody();
  for (const goal of goals) {
    const row = body.insertRow();
    const heading = element('th');
    heading.scope = 'row';
    heading.append(historyGoal(goal));
    row.append(heading);
    for (const day of days) row.insertCell().append(statusMark(taskStatus(day, goal)));
  }
  overview.replaceChildren(table);
  if (!goals.length) overview.append(element('p', 'empty', 'No resolutions yet.'));
}

for (const [state, [, label]] of Object.entries(historyLabels)) {
  const item = element('span');
  item.append(statusMark(state), document.createTextNode(label));
  get('history-key').append(item);
  get('guide-key').append(item.cloneNode(true));
}

function refreshDate() {
  const now = new Date();
  if (dateKey(now) === todayKey) return;
  today = now;
  todayKey = dateKey(now);
  thisMonday = weekFor(now);
  render();
}
setInterval(refreshDate, 30_000);
document.addEventListener('visibilitychange', () => { if (!document.hidden) refreshDate(); });

function render() {
  const daily = plannerTab === 'check-in';
  const other = plannerTab === 'other-views';
  const day = addDays(today, dailyOffset);
  const monday = daily ? weekFor(day) : addDays(thisMonday, offset * 7);
  const days = daily ? [day] : Array.from({ length: 7 }, (_, index) => addDays(monday, index));
  const dates = days.map(dateKey);
  const weekly = daily || view === 'week';
  const start = weekly ? monday : selectedMonth;
  get('week-label').textContent = daily ? longWeekday.format(day) + ', ' + weekFormat.format(day) : weekly ? rangeFormat.format(monday) + ' – ' + weekFormat.format(days[6])
    : monthFormat.format(start);
  get('add').hidden = plannerTab !== 'check-in';
  get('planner-title').textContent = plannerTab === 'check-in'
    ? 'My resolutions' : get(plannerTab + '-tab').textContent;
  get('check-in').hidden = !daily;
  get('other-views').hidden = !other;
  get('view-switch').hidden = !other;
  historyFilter.hidden = !other;
  get('planner-dashboard').classList.toggle('daily-view', daily);
  const friendsView = plannerTab === 'chat';
  const activityView = plannerTab === 'activity';
  get('planner-controls').hidden = friendsView || activityView;
  get('planner-dashboard').classList.toggle('history-view', other);
  get('planner-toolbar').hidden = daily || friendsView || activityView;
  get('planner-dashboard').classList.toggle('friends-view', !daily);
  get('planner-heading').hidden = true;
  plannerTabs.forEach(tab => {
    const selected = tab.getAttribute('aria-controls') === plannerTab;
    tab.setAttribute('aria-selected', String(selected));
    tab.tabIndex = selected ? 0 : -1;
  });
  showCalendarWeek(plannerTab === 'calendar' ? monday : null);
  friendsUI.show(daily ? 'check-in' : friendsView ? 'chat' : '', email);
  if (daily) {
    renderResolutionInvitations();
  }
  showActivity(activityView);
  get('planner-heading').textContent = weekly ? 'Daily check-in' : viewNames[view] + ' overview';
  get('progress-heading').textContent = 'Daily progress';
  get('account').hidden = location.hash === '#settings' || Boolean(email);
  get('current').textContent = weekly ? 'Today' : view === 'month' ? 'This month' : 'This year';
  get('previous').setAttribute('aria-label', 'Previous ' + (daily ? 'day' : view));
  get('next').setAttribute('aria-label', 'Next ' + (daily ? 'day' : view));
  document.querySelectorAll('[data-view]').forEach(button => button.setAttribute('aria-pressed', button.dataset.view === view));
  const jumpDate = get('jump-date');
  get('daily-jump').hidden = !daily;
  if (daily) get('daily-date').value = jumpDate.value = dates[0];
  else if (weekly && (jumpDate.value < dates[0] || jumpDate.value > dates[6])) {
    jumpDate.value = offset ? dates[0] : todayKey;
  }
  if (other) {
    if (!weekly) jumpDate.value = dateKey(start);
    renderOverview(start);
    return;
  }
  if (!daily) return;
  const goals = dailyGoals(day).filter(goal => endDate(goal) >= todayKey);

  {
    const progress = daySummary(day, goals);
    const { planned, done: completed } = progress;
    const percentage = planned ? Math.round(100 * completed / planned) : 0;
    get('percent').textContent = percentage + '%';
    get('bloom-fill').style.width = percentage + '%';
    const flower = get('flower');
    const growth = percentage / 100;
    flower.style.setProperty('--tilt', (planned ? -35 * (1 - growth) : 0) + 'deg');
    flower.style.setProperty('--bloom', 0.55 + 0.72 * growth);
    flower.style.setProperty('--stem-scale', 0.7 + 0.3 * growth);
    flower.style.setProperty('--bud-offset', 78 * 0.3 * (1 - growth) + 'px');
    flower.style.setProperty('--petal-color', (planned ? percentage : 20) + '%');

  }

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
  header.append(element('th', '', 'Check in'));
  const body = grid.createTBody();
  body.setAttribute('role', 'rowgroup');
  if (!goals.length) {
    const emptyRow = body.insertRow();
    emptyRow.setAttribute('role', 'row');
    const cell = emptyRow.insertCell();
    cell.setAttribute('role', 'cell');
    cell.colSpan = days.length + 1;
    cell.className = 'empty';
    if (!tracker.goals.length && !weeklyShares.received.length && email) {
      const tour = element('button', 'button outline', 'Take a quick tour');
      tour.type = 'button';
      tour.dataset.tour = '';
      cell.append(element('p', '', 'Ready for your first resolution?'), tour);
    } else cell.textContent = 'No resolutions in this view.';
  }
  for (const goal of goals) {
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
    const joined = joinedChallenge(goal);
    const shares = joined ? [] : weeklyShares.outgoing.filter(item => item.goal === goal.id);
    const shared = joined || goal.challenge || shares.length;
    title.setAttribute('aria-label', (joined ? 'View challenge ' : 'Edit ') + goal.title);
    title.onclick = () => openGoal(goal);
    const tag = element('span', 'tag', goal.category);
    const summary = element('div', 'resolution-summary');
    const details = element('div', 'resolution-details');
    details.append(title);
    if (tag.childNodes.length) details.append(tag);
    details.append(element('span', 'duration', durations[goal.duration]), element('span', 'schedule', repeatLabel(goal)));
    if (!shared) details.append(visibilityToggle(goal));
    if (shared) {
      const members = joined ? [joined, ...(joined.peers || [])] : shares.filter(item => item.accepted);
      const names = people => new Intl.ListFormat('en').format(people.map(item => '@' + item.username));
      const pending = shares.filter(item => !item.accepted);
      const labels = [];
      if (members.length) labels.push('Shared with ' + names(members));
      if (pending.length) labels.push('Invited ' + names(pending));
      const link = linkHandles(element('div', 'shared-members', labels.join(' · ')));
      if (!labels.length) {
        const more = element('button', 'shared-members', 'Edit challenge');
        more.type = 'button';
        more.onclick = title.onclick;
        link.append(more);
      }
      details.append(link);
    }
    summary.append(icon(goal.category), details);
    const end = endDate(goal);
    const countdown = resolutionCountdown(end);
    if (countdown) {
      summary.append(countdown);
    }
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
      const mondayKey = dateKey(monday);
      const count = checkInCount(joined ? joined.checks : tracker.checks[goal.id], date, mondayKey);
      cell.classList.toggle('marked', count > 0);
      cell.classList.toggle('unscheduled', !key);
      const checkbox = element('input', 'check-in-box');
      checkbox.type = 'checkbox';
      checkbox.checked = count > 0;
      checkbox.dataset.state = taskStatus(days[index], goal);
      checkbox.title = historyLabels[checkbox.dataset.state][1];
      checkbox.setAttribute('aria-label', `${goal.title}, ${weekFormat.format(days[index])}`);
      checkbox.onchange = () => {
        if (joined) return saveJoinedCheck(checkbox, joined.owner, goal, date);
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
    });
  }
}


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

function countdownText(end, today) {
  const days = (Date.parse(end) - Date.parse(today)) / 86_400_000;
  if (days < 0) return 'Ended';
  if (!days) return 'Ends today';
  return days + (days === 1 ? ' day left' : ' days left');
}

function resolutionCountdown(end) {
  if (!end || !Number.isFinite(Date.parse(end))) return;
  const node = element('p', 'resolution-countdown', countdownText(end, dateKey(new Date())));
  node.dataset.countdownEnd = end;
  return node;
}

function updateResolutionCountdowns() {
  const today = dateKey(new Date());
  for (const node of document.querySelectorAll('[data-countdown-end]')) {
    node.textContent = countdownText(node.dataset.countdownEnd, today);
  }
}

setInterval(updateResolutionCountdowns, 60_000);
document.addEventListener('visibilitychange', updateResolutionCountdowns);

function saveJoinedCheck(input, owner, goal, day) {
  const status = get('status');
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
        if (!queuedChallengeChecks && plannerTab === 'check-in') render();
      }
    }
  });
}

function sharedChallenges() {
  const own = new Map();
  for (const share of weeklyShares.outgoing) {
    if (!share.accepted) continue;
    if (!own.has(share.goal)) own.set(share.goal, []);
    own.get(share.goal).push(share);
  }
  return [
    ...tracker.goals.filter(goal => own.has(goal?.id)).map(goal => ({
      goal, checks: tracker.checks[goal.id],
      peers: own.get(goal.id),
    })),
    ...weeklyShares.received.map(({ goal, owner, username, checks, hostChecks, peers = [] }) => ({
      goal, owner, checks, peers: [{ username, checks: hostChecks }, ...peers],
    })),
  ];
}

function setupChallengeControls(goal, joined) {
  const members = get('goal-members');
  const choices = get('goal-friend-choices');
  const meeting = get('goal-meeting');
  const readOnly = Boolean(joined);
  challengeOwner = joined?.owner;
  get('goal-submit').hidden = readOnly;
  goalForm.classList.toggle('joined-challenge', readOnly);
  for (const field of goalForm.querySelectorAll('input, .choice-group')) field.disabled = readOnly;
  members.hidden = !readOnly;
  if (joined) {
    inviteRequest = undefined;
    choices.hidden = choices.disabled = true;
    const peers = joined.peers?.map(peer => '@' + peer.username) || [];
    const text = 'Hosted by @' + joined.username + (peers.length ? ' · Also joined by ' + peers.join(', ') : '');
    members.replaceChildren(linkHandles(element('p', '', text)), element('small', '', 'Only the host can edit this challenge.'));
  } else {
    members.replaceChildren();
    void showInviteChoices();
  }

  const day = dateKey(addDays(today, dailyOffset));
  const checks = joined ? joined.checks : tracker.checks[goal?.id];
  const hasPeers = joined || weeklyShares.outgoing.some(row => row.goal === goal?.id && row.accepted);
  meeting.hidden = !hasPeers || !checkInCount(checks, day, dateKey(weekFor(parseDate(day)))) || earnedMedalIds.has('group-check');
  meeting.onclick = async () => {
    meeting.disabled = true;
    try {
      await saveQueue;
      await refreshChallengeMedals({ meeting: { owner: joined?.owner, goal: goal.id, day } });
    } catch (error) { get('goal-error').textContent = error.message; }
    finally { meeting.disabled = false; }
  };
}

function renderResolutionInvitations() {
  const section = get('resolution-invitations');
  section.hidden = !weeklyShares.pending.length;
  get('resolution-invite-list').replaceChildren(...weeklyShares.pending.map(invite => {
    const row = element('li');
    const label = element('div');
    label.append(element('strong', '', invite.title), linkHandles(element('small', '', '@' + invite.username + ' invited you to join.')));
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
  if (!email || (weeklyShareRequest && force !== true) || document.hidden ||
      (!force && !['check-in', 'other-views', 'activity'].includes(plannerTab))) return;
  const request = Symbol();
  weeklyShareRequest = request;
  try {
    const result = await api('friends/weekly-shares', undefined, accountHeader());
    if (weeklyShareRequest !== request || (weeklySharesReady && JSON.stringify(result) === JSON.stringify(weeklyShares))) return;
    applyWeeklyShares(result);
    if (plannerTab === 'activity') {
      activityRequest = undefined;
      void refreshActivity();
    }
    if (['check-in', 'other-views', 'activity'].includes(plannerTab)) render();
  } catch (error) {
    if (weeklyShareRequest === request && error.status === 401) {
      weeklyShares = emptyWeeklyShares;
      if (['check-in', 'other-views', 'activity'].includes(plannerTab)) render();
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
const guideFlower = get('flower').querySelector('svg').cloneNode(true);
guideFlower.querySelector('defs').remove();
get('guide-flower').append(guideFlower);

function setupTour() {
  const tour = get('tour');
  const steps = [
    { tab: 'check-in', target: '#add', title: 'Start with one small goal',
      copy: 'In Check-in, tap + to launch a resolution challenge. Try “Read five pages.” Pick your dates and how often you’ll do it.' },
    { tab: 'check-in', target: '#goal-friend-choices', title: 'Bring a friend along',
      copy: 'Choose a name under Invite friends, then tap Save and invite. Going solo? Leave everyone unchecked and tap Save resolution.' },
    { tab: 'check-in', target: '#grid .check-in-box', title: 'Watch your flower grow',
      copy: 'Tap the practice circle above. Each check-in helps your flower bloom. Tap again to undo.' },
    { tab: 'other-views', target: '#view-switch', title: 'See how far you’ve come',
      copy: 'In Progress, switch between Week, Month and Year. Pick a date to see that day’s tasks, or filter by one resolution.' },
    { tab: 'activity', target: '#add-friend', title: 'Cheer on your friends',
      copy: 'Use the person-plus icon to add a friend by username or invite link. In Friends, tap ♡ Kudos beside a completed resolution to cheer them on.' },
    { tab: 'chat', target: '.chat-tools', title: 'Stay in touch',
      copy: 'Search Messages for a friend and tap Chat. For a group, tap the people icon, give the group a name and choose at least two friends.' },
    { page: '#medals', target: '#medal-filter', title: 'Celebrate little wins',
      copy: 'Your first check-in earns a medal. Open Medals and choose Earned to see your collection, or Locked to find your next challenge.' },
    { page: '#settings', target: '#themes label:has(input:checked)', title: 'Make Resolve yours',
      copy: 'Open Settings with the gear icon. Pick a color palette to save it across devices. You can also update your username and account details here.' },
  ];
  const art = [...tour.querySelector('.tour-art').children];
  const journal = document.querySelector('#welcome .journal').cloneNode(true);
  const flower = document.querySelector('#flower svg').cloneNode(true);
  // Reuse the original SVG definitions without duplicating document IDs.
  journal.querySelector('defs').remove();
  flower.querySelector('defs').remove();
  get('tour-journal').prepend(journal);
  tour.querySelector('.tour-practice svg').replaceWith(flower);
  const dots = steps.map(() => element('i'));
  get('tour-dots').append(...dots);
  const check = get('tour-check');
  const next = get('tour-next');
  let step = 0;
  const card = get('tour-card');
  const highlight = get('tour-highlight');
  const pointer = get('tour-pointer');
  const editor = get('goal-dialog');
  const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
  function place() {
    if (!tour.open) return;
    const target = document.querySelector(steps[step].target) || get('flower').querySelector('svg');
    const width = tour.clientWidth;
    const height = tour.clientHeight;
    const gap = 25;
    const pad = 12;
    const w = card.offsetWidth;
    if (step === 1) {
      // Scroll the editor independently so even a long invite list stays in view.
      editor.scrollTop = 0;
      if (width < 1110) editor.scrollTop = target.getBoundingClientRect().top - Math.min(100, height * .1);
    } else {
      if (step !== 2) window.scrollTo(0, 0);
      target.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' });
      const box = target.getBoundingClientRect();
      if (Math.max(box.left, width - box.right) < w + gap + pad && box.height < 100 &&
          height - box.bottom < 535 && box.top < 535) {
        window.scrollBy(0, Math.max(0, box.top - 48));
      }
    }
    const r = target.getBoundingClientRect();
    const cx = r.left + r.width / 2;
    const cy = r.top + r.height / 2;
    const paired = step === 1 && width >= 1110;
    const left = !paired && r.left - gap - pad >= w;
    const side = paired || left || width - r.right - gap - pad >= w;
    const below = height - r.bottom >= r.top;
    const available = side ? height - pad * 2 : (below ? height - r.bottom : r.top) - gap - pad;
    card.classList.toggle('compact', available < 500);
    card.style.maxHeight = Math.max(100, available) + 'px';
    const h = card.offsetHeight;
    // Mirror the editor’s outer margin so the two panels form one centered pair.
    const x = paired ? width - editor.getBoundingClientRect().left - w : side ? (left ? r.left - gap - w : r.right + gap) : clamp(cx - w / 2, pad, width - w - pad);
    const y = paired ? (height - h) / 2 : side ? clamp(cy - h / 2, pad, height - h - pad) : below ? r.bottom + gap : r.top - h - gap;
    const px = side ? (left ? x + w : x) : clamp(cx, x + 32, x + w - 32);
    const py = side ? clamp(cy, y + 32, y + h - 32) : below ? y : y + h;
    Object.assign(card.style, { left: x + 'px', top: y + 'px' });
    Object.assign(pointer.style, { left: px + 'px', top: py + 'px',
      background: py < y + card.querySelector('.tour-art').offsetHeight - card.scrollTop ? '#ffdfeb' : 'white' });
    Object.assign(highlight.style, { left: r.left - 6 + 'px', top: r.top - 6 + 'px',
      width: r.width + 12 + 'px', height: r.height + 12 + 'px' });
  }
  const observer = new ResizeObserver(place);
  function hideEditor() {
    if (!editor.classList.contains('tour-editor')) return;
    editor.close();
    editor.scrollTop = 0;
    editor.classList.remove('tour-editor');
  }
  function showTourPage({ tab, page = '' }) {
    // Preview utility pages without adding each step to browser history.
    if (tab && plannerTab !== tab) get(tab + '-tab').click();
    void showPage(page);
  }
  tour.addEventListener('close', () => location.replace('/'));
  function display(index) {
    step = index;
    art.forEach((item, i) => { item.hidden = i !== step; });
    dots.forEach((dot, i) => dot.classList.toggle('active', i === step));
    get('tour-step').textContent = 'Sample tour  ·  ' + (step + 1) + ' of ' + steps.length;
    get('tour-title').textContent = steps[step].title;
    get('tour-copy').textContent = steps[step].copy;
    get('tour-back').textContent = step ? '← Back' : 'Skip';
    next.textContent = step === steps.length - 1 ? 'Finish' : 'Next →';
    observer.disconnect();
    hideEditor();
    showTourPage(steps[step]);
    if (step === 1) {
      editor.classList.add('tour-editor');
      openGoal();
      goalForm.elements.title.value = 'Read five pages';
    }
    card.scrollTop = 0;
    place();
    observer.observe(get('goal-friend-choices'));
    observer.observe(get('planner-page'));
    observer.observe(get('utility-layout'));
    observer.observe(tour);
    observer.observe(card);
    next.focus({ preventScroll: true });
  }
  check.onclick = () => check.setAttribute('aria-pressed', String(check.getAttribute('aria-pressed') !== 'true'));
  get('tour-back').onclick = () => step ? display(step - 1) : tour.close();
  next.onclick = () => {
    if (step < steps.length - 1) return display(step + 1);
    tour.close();
  };
  return () => {
    tour.querySelector('.swatch.pink').classList.add('selected');
    document.querySelector('.site-footer').hidden = true;
    tour.showModal();
    window.addEventListener('resize', place);
    display(0);
  };
}
const startTour = sampleApi && setupTour();
document.addEventListener('click', async event => {
  if (!event.target.closest('[data-tour]') || !email || sampleApi) return;
  await saveQueue;
  location.assign('/?tour=1');
});

function syncEnd() {
  const { start, end, duration } = goalForm.elements;
  end.min = start.value;
  if (duration.value !== 'custom' && start.value) {
    end.value = endDate({ start: start.value, duration: duration.value });
  }
}
goalForm.elements.end.oninput = () => { goalForm.elements.duration.value = 'custom'; };

function syncRepeat() {
  const repeat = goalForm.elements.repeat.value;
  const custom = repeat === 'custom';
  get('weekday-field').hidden = repeat !== 'weekly';
  get('interval-fields').hidden = !custom;
  goalForm.elements.interval.disabled = !custom || challengeOwner !== undefined;
}

let inviteRequest;
async function showInviteChoices() {
  const request = inviteRequest = Symbol();
  const choices = get('goal-friend-choices');
  choices.hidden = choices.disabled = false;
  const legend = choices.firstElementChild;
  choices.replaceChildren(legend, element('small', '', 'Loading friends…'));
  try {
    const headers = accountHeader();
    const [friends, shares] = await Promise.all([
      friendsUI.friends() ?? api('friends', undefined, headers).then(result => result.friends),
      editingId ? api('friends/weekly-shares', undefined, headers) : null,
    ]);
    if (inviteRequest !== request) return;
    const invited = new Map(shares?.outgoing.filter(row => row.goal === editingId)
      .map(row => [row.recipient, row]));
    choices.replaceChildren(legend);
    if (!friends.length) choices.append(element('small', '', 'Add friends to invite them to a challenge.'));
    for (const friend of friends) {
      const share = invited.get(friend.id);
      const label = element('label');
      const checkbox = element('input');
      checkbox.type = 'checkbox';
      checkbox.name = 'friend';
      checkbox.value = friend.id;
      checkbox.defaultChecked = Boolean(share) || (sampleApi && friend.id === 1);
      checkbox.disabled = Boolean(share?.accepted);
      label.append(checkbox, element('span', '', '@' + friend.username));
      if (share) label.append(element('small', '', share.accepted ? 'Joined' : 'Invited'));
      choices.append(label);
    }
    if (sampleApi) get('goal-submit').textContent = 'Save and invite';
  } catch {
    if (inviteRequest !== request) return;
    const retry = element('button', 'button outline', 'Retry loading friends');
    retry.type = 'button';
    retry.onclick = () => void showInviteChoices();
    choices.replaceChildren(legend, retry);
  }
}

function openGoal(goal) {
  goalForm.reset();
  goalForm.elements.title.setCustomValidity('');
  editingId = goal?.id || '';
  newGoalId = goal ? '' : crypto.randomUUID();
  const symbol = get('add').querySelector('svg').cloneNode(true);
  goalForm.querySelector('.dialog-heading svg')?.remove();
  get('goal-heading').before(symbol);
  const joined = goal && joinedChallenge(goal);
  get('goal-heading').textContent = joined ? 'Group challenge' : goal ? 'Edit resolution' : 'Launch a resolution challenge';
  get('goal-submit').textContent = 'Save resolution';
  get('goal-error').textContent = '';
  setupChallengeControls(goal, joined);
  goalForm.elements.title.value = goal?.title || '';
  goalForm.elements.category.value = goal?.category || 'Personal';
  const defaultStart = plannerTab === 'check-in' ? dateKey(addDays(today, dailyOffset)) : view !== 'week' ? dateKey(selectedMonth) : get('jump-date').value || todayKey;
  goalForm.elements.start.value = goal?.start || defaultStart;
  goalForm.elements.duration.value = goal?.duration || 'week';
  goalForm.elements.end.value = goal?.end || '';
  goalForm.elements.repeat.value = goal?.repeat || (!goal && plannerTab === 'check-in' ? 'daily' : 'flex');
  goalForm.elements.weekday.value = goal?.weekday ?? parseDate(goalForm.elements.start.value).getDay();
  goalForm.elements.interval.value = goal?.interval || 1;
  goalForm.elements.unit.value = goal?.unit || 'weeks';
  syncRepeat();
  get('delete').hidden = !goal;
  updateGoalRemovalLabel();
  syncEnd();
  const editor = get('goal-dialog');
  if (editor.classList.contains('tour-editor')) editor.show();
  else editor.showModal();
}
get('add').onclick = () => openGoal();
get('goal-dialog').addEventListener('cancel', event => {
  if (get('goal-submit').disabled) event.preventDefault();
});
goalForm.addEventListener('change', event => {
  if (event.target.name === 'friend') {
    get('goal-submit').textContent = goalForm.querySelector('[name=friend]:checked:not([checked])') ? 'Save and invite' : 'Save resolution';
  }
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
  if (submit.disabled || challengeOwner !== undefined) return;
  const form = new FormData(goalForm);
  const changes = [...goalForm.querySelectorAll('[name=friend]:enabled')]
    .filter(input => input.checked !== input.defaultChecked);
  const recipients = changes.filter(input => input.checked).map(input => Number(input.value));
  const canceled = changes.filter(input => !input.checked).map(input => Number(input.value));
  form.delete('friend');
  const fields = Object.fromEntries(form);
  const title = fields.title.trim();
  if (!title) {
    goalForm.elements.title.setCustomValidity('Enter a resolution.');
    goalForm.reportValidity();
    return;
  }
  const goal = { ...fields, title, id: editingId || newGoalId, friendsVisible: true };
  if (goal.duration !== 'custom') delete goal.end;
  if (goal.repeat !== 'weekly') delete goal.weekday;
  if (goal.repeat !== 'custom') {
    delete goal.interval;
    delete goal.unit;
  }
  if (changes.length) {
    const privateGoal = tracker.goals.find(item => item.id === editingId)?.friendsVisible === false;
    if (privateGoal && recipients.length &&
        !confirm('Inviting friends makes this private resolution and its progress visible to all your friends. Share and invite?')) return;
    const errorStatus = get('goal-error');
    const close = goalForm.querySelector('.close');
    get('delete').disabled = close.disabled = submit.disabled = true;
    errorStatus.textContent = '';
    try {
      const account = email;
      const headers = accountHeader();
      await saveQueue;
      const result = editingId
        ? await api('friends/edit-resolution', { goal, recipients, canceled, sharePrivate: privateGoal && recipients.length > 0 }, headers)
        : await api('friends/new-resolution', { goal, recipients }, headers);
      if (account !== email) return;
      tracker = result.tracker;
      weeklyShareRequest = undefined;
      if (result.shares) applyWeeklyShares(result.shares);
      get('goal-dialog').close();
      render();
      if (!result.shares) void refreshWeeklyShares(true);
    } catch (error) {
      errorStatus.textContent = error.message;
    } finally {
      get('delete').disabled = close.disabled = submit.disabled = false;
    }
    return;
  }
  if (editingId) tracker.goals = tracker.goals.map(item => item.id === editingId ? { ...goal, friendsVisible: item.friendsVisible, challenge: item.challenge } : item);
  else tracker.goals.push(goal);
  save();
  get('goal-dialog').close();
  render();
};
function editingChallenge() {
  return challengeOwner !== undefined || acceptedGoals().has(editingId);
}

function updateGoalRemovalLabel() {
  get('delete').textContent = editingChallenge() ? 'Leave challenge' : 'Delete';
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
    ? 'Choose Yes to move the shared challenges you lose access to and their check-ins to your Daily check-in. Choose No to leave them behind.'
    : 'Choose Yes to move the resolution and your check-ins to Daily check-in. Choose No to leave them behind.';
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
    get('status').textContent = keep ? 'Resolution moved to Daily check-in.' : 'You left the resolution.';
  } finally {
    if (weeklyShareRequest === request) {
      weeklyShareRequest = undefined;
      weeklyShareAnswering = false;
    }
  }
}

get('delete').onclick = async () => {
  const id = editingId;
  const shared = editingChallenge();
  const owner = challengeOwner;
  const leavePrompt = owner === undefined
    ? 'Leave this challenge? Pending invitations will be canceled and participants will keep personal copies.'
    : 'Leave this challenge?';
  const deletePrompt = weeklyShares.outgoing.some(share => share.goal === id)
    ? 'Delete this resolution and its check-ins and cancel pending invitations?'
    : 'Delete this resolution and its check-ins?';
  if (!confirm(shared ? leavePrompt : deletePrompt)) return;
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
      await leaveSharedResolution(id, owner, keep);
    } else {
      if (account) {
        await saveQueue;
        if (account !== email) return;
        await api('friends/delete-resolution', { goal: id }, headers);
        if (account === email) void refreshWeeklyShares(true);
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
  if (plannerTab === 'check-in') dailyOffset += direction;
  else if (view === 'week') offset += direction;
  else selectedMonth = monthStart(selectedMonth, direction * (view === 'year' ? 12 : 1));
  render();
}
get('daily-date').onchange = event => {
  const value = event.target.value;
  if (value) dailyOffset = Math.round((Date.parse(value) - Date.parse(todayKey)) / 86_400_000);
  render();
};
get('jump-date').onchange = event => {
  if (!event.target.value) return;
  if (plannerTab === 'other-views' && view !== 'week') {
    selectedMonth = monthStart(parseDate(event.target.value));
    render();
    return;
  }
  offset = weekOffset(parseDate(event.target.value));
  view = 'week';
  render();
};
get('previous').onclick = () => navigate(-1);
get('next').onclick = () => navigate(1);
get('current').onclick = () => {
  if (plannerTab === 'check-in') dailyOffset = 0;
  else { offset = 0; selectedMonth = monthStart(today); }
  render();
};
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

function filterMedals() {
  const selected = get('medal-filter').querySelector('[aria-pressed=true]').textContent;
  const list = get('account-medals-list');
  for (const tile of list.children) {
    tile.hidden = selected !== 'All' && tile.classList.contains('earned') !== (selected === 'Earned');
  }
  get('medal-empty').hidden = Boolean(list.querySelector('li:not([hidden])'));
  get('medal-empty').textContent = selected === 'Earned' ? 'Complete your first check-in to earn a medal.' : 'You’ve earned every medal!';
}
for (const button of get('medal-filter').children) {
  button.onclick = () => {
    for (const option of get('medal-filter').children) option.setAttribute('aria-pressed', String(option === button));
    filterMedals();
  };
}

function drawMedalCollection(collection = []) {
  const earned = new Map(collection.map(medal => [medal.id, medal]));
  earnedMedalIds = new Set(earned.keys());
  get('account-medals-list').replaceChildren(...medalCatalog.map(medal =>
    medalTile(medal, earned.has(medal.id), earned.get(medal.id)?.detail)));
  get('medal-progress').max = medalCatalog.length;
  get('medal-progress').value = earnedMedalIds.size;
  filterMedals();
  if (earned.has('group-check')) {
    get('goal-meeting').hidden = true;
  }
}

function celebrateMedals(ids) {
  const editor = get('goal-dialog');
  if (editor.open) {
    const account = email;
    editor.addEventListener('close', () => {
      if (email === account) celebrateMedals(ids);
    }, { once: true });
    return;
  }
  const dialog = get('medal-celebration');
  const list = get('medal-celebration-list');
  if (!dialog.open) list.replaceChildren();
  list.append(...medalCatalog.filter(medal => ids.includes(medal.id)).map(medal => medalTile(medal, true)));
  get('medal-celebration-heading').textContent = list.children.length === 1 ? 'Medal unlocked!' : 'Medals unlocked!';
  tossConfetti(get('medal-confetti'));
  if (!dialog.open) dialog.showModal();
}

function tossConfetti(confetti) {
  const colors = medalCatalog.map(medal => medal.color);
  confetti.replaceChildren(...Array.from({ length: 32 }, (_, index) => {
    const piece = element('span');
    piece.style.setProperty('--confetti-color', colors[index % colors.length]);
    piece.style.setProperty('--confetti-x', (index * 37 % 100) + '%');
    piece.style.setProperty('--confetti-delay', (index % 8) * 45 + 'ms');
    return piece;
  }));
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
    if (!ids.length || get('tour').open) return;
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
  const linking = mode === 'link';
  get('link-google-note').hidden = !linking;
  accountForm.elements.email.readOnly = linking;
  const heading = linking ? 'Connect Google' : signedIn ? 'My account' : creating ? 'Create account' : 'Sign in';
  get('account-heading').textContent = heading;
  get('account-email').hidden = !signedIn;
  get('account-email').textContent = email;
  get('account-invite-note').hidden = signedIn || !friendsUI.hasInvite();
  get('credentials').hidden = signedIn;
  get('google-signup').hidden = signedIn || linking;
  get('google-note').hidden = googleEnabled;
  const googleButton = get('google-signup').querySelector('a');
  googleButton.setAttribute('aria-disabled', String(!googleEnabled));
  if (googleEnabled) googleButton.href = '/auth/google';
  else googleButton.removeAttribute('href');
  accountForm.elements.email.disabled = signedIn;
  accountForm.elements.password.disabled = signedIn;
  accountForm.elements.password.autocomplete = creating ? 'new-password' : 'current-password';
  get('switch-mode').hidden = signedIn || linking;
  get('switch-mode').textContent = creating ? 'Sign in instead' : 'Create account';
  get('account-submit').textContent = signedIn ? 'Sign out' : heading;
}
function openAccount(mode = 'login') {
  if (authPending) return;
  accountForm.reset();
  setupAccount(mode);
  get('account-dialog').showModal();
}
get('welcome-register').onclick = () => openAccount('register');
get('welcome-login').onclick = () => openAccount();
get('account').onclick = () => openAccount();
get('switch-mode').onclick = () => setupAccount(accountMode === 'login' ? 'register' : 'login');
get('google-signup').querySelector('a').onclick = () => {
  if (!googleEnabled || (plannerTab !== 'chat' && plannerTab !== 'check-in')) return;
  const link = plannerTab === 'chat' ? chatLink?.[0] || '#chat' : '#friend-resolutions';
  try { sessionStorage.setItem('resolve-open-friend-tab', link); } catch {}
};
const feedbackForm = get('feedback-form');
const feedbackDialog = get('feedback-dialog');
const inbox = get('feedback-inbox');
const feedbackItems = get('feedback-items');
let feedbackRequest;
for (const button of document.querySelectorAll('[data-feedback]')) {
  button.onclick = () => {
    get('feedback-result').textContent = '';
    feedbackDialog.showModal();
  };
}
feedbackForm.onsubmit = async event => {
  event.preventDefault();
  const submit = feedbackForm.querySelector('[type=submit]');
  if (submit.disabled) return;
  submit.disabled = true;
  const result = get('feedback-result');
  result.textContent = 'Sending…';
  try {
    await api('feedback', Object.fromEntries(new FormData(feedbackForm)), accountHeader());
    feedbackForm.reset();
    result.textContent = 'Thanks! Your feedback was sent.';
    if (!inbox.hidden && location.hash === '#settings') void loadFeedback();
  } catch (error) {
    result.textContent = error.message;
  } finally { submit.disabled = false; }
};
async function loadFeedback(before) {
  const request = feedbackRequest = Symbol();
  if (!before) feedbackItems.replaceChildren();
  const status = get('inbox-status');
  const more = get('feedback-more');
  more.hidden = true;
  status.textContent = 'Loading feedback…';
  try {
    const page = await api('feedback' + (before ? '?before=' + before : ''), undefined, accountHeader());
    if (request !== feedbackRequest) return;
    for (const entry of page.entries) {
      const item = element('article');
      item.append(element('time', '', new Date(entry.created).toLocaleString()), element('p', '', entry.message));
      if (entry.reply) {
        const link = element('a', '', entry.reply);
        link.href = 'mailto:' + encodeURIComponent(entry.reply).replace('%40', '@');
        item.append(link);
      }
      feedbackItems.append(item);
    }
    status.textContent = feedbackItems.childElementCount ? '' : 'No feedback yet.';
    more.hidden = !page.more;
    more.onclick = () => loadFeedback(page.entries.at(-1).id);
  } catch (error) {
    if (request === feedbackRequest) status.textContent = error.message;
  }
}

function applySession(session) {
  chatPreview = undefined;
  challengeDialog.close();
  feedbackRequest = undefined;
  feedbackItems.replaceChildren();
  feedbackForm.reset();
  inbox.hidden = !session.feedbackOwner;
  document.querySelector('.site-footer [data-feedback]').hidden = !session.email || Boolean(sampleApi);
  clearTimeout(medalRefreshTimer);
  medalQueue = Promise.resolve();
  drawMedalCollection();
  get('account-medals-status').textContent = '';
  if (get('medal-celebration').open) get('medal-celebration').close();
  challengeCheckQueue = Promise.resolve();
  queuedChallengeChecks = 0;
  email = session.email || '';
  get('my-profile').hidden = !email;
  profilePicture(session.hasAvatar);
  document.body.classList.toggle('welcoming', !email);
  get('welcome').hidden = Boolean(email);
  tracker = session.tracker || { goals: [], checks: {} };
  weeklyShares = emptyWeeklyShares;
  weeklySharesReady = false;
  weeklyShareRequest = undefined;
  weeklyShareAnswering = false;
  get('resolution-invite-status').textContent = '';
  applyTheme(email ? session.theme : 'white');
  resetCalendar();
  offset = 0;
  dailyOffset = 0;
  render();
  void refreshWeeklyShares();
  if (email) scheduleMedalRefresh();
  void showPage();
}
function openMedals() {
  if (!email) {
    drawMedalCollection();
    get('account-medals-status').textContent = 'Sign in to earn medals.';
    return;
  }
  void refreshChallengeMedals().catch(error => { get('account-medals-status').textContent = error.message; });
};

const profileForm = get('profile-form');
const fields = profileForm.elements;
let profileRequest = 0;
let passwordRequired = false;
function updatePasswordField() {
  const needed = passwordRequired && fields.email.value.trim().toLowerCase() !== email;
  get('email-confirm').hidden = !needed;
  fields.password.disabled = !needed;
  fields.password.required = needed;
}
fields.email.oninput = updatePasswordField;

const utilityLinks = [...document.querySelectorAll('.header-actions a[href^="#"]')];
get('friend-login').onclick = () => openAccount();

async function showPage(hash = location.hash) {
  const request = ++profileRequest;
  const current = utilityLinks.find(link => link.hash === hash);
  const settings = hash === '#settings';
  const member = email && hash.match(/^#profile(?:\/@([a-z0-9_]{3,24}))?$/i);
  get('member-page').hidden = !member;
  showMember(member ? member[1] || '' : null);
  get('planner-page').hidden = Boolean(current || member);
  document.querySelector('.planner-tabs').hidden = Boolean(current);
  get('utility-layout').hidden = !current;
  for (const link of utilityLinks) {
    const page = get(link.hash.slice(1) + '-page');
    page.hidden = link !== current;
    if (link === current) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
    if (!page.hidden) page.querySelector('h1').focus({ preventScroll: true });
  }
  document.title = member ? (member[1] ? '@' + member[1] : 'My profile') + ' · Resolve' : current ? current.title + ' · Resolve' : 'Resolve';
  if (hash === '#medals' && !get('tour').open) openMedals();
  if (hash === '#add-friend') friendsUI.openFriendPage();
  get('settings-login').hidden = Boolean(email);
  get('account').hidden = settings || Boolean(email);
  get('settings-actions').hidden = !email;
  profileForm.hidden = true;
  profileForm.reset();
  if (!settings) return;
  if (!inbox.hidden) void loadFeedback();
  get('settings-error').textContent = '';
  get('profile-status').textContent = email ? 'Loading profile…' : '';
  if (!email) return;
  try {
    const profile = await api('profile', undefined, accountHeader());
    if (request !== profileRequest) return;
    fields.username.value = profile.username;
    fields.username.required = Boolean(profile.username);
    fields.displayName.value = profile.displayName || profile.username || email.split('@')[0];
    fields.email.value = profile.email;
    passwordRequired = profile.passwordRequired;
    get('google-email-help').hidden = passwordRequired;
    updatePasswordField();
    get('profile-status').textContent = '';
    profileForm.hidden = false;
  } catch (error) {
    if (request === profileRequest) get('profile-status').textContent = error.message;
  }
}
window.addEventListener('hashchange', () => { window.scrollTo(0, 0); void showPage(); });
for (const button of document.querySelectorAll('[data-guide-tab]')) {
  button.onclick = () => {
    location.hash = '';
    get(button.dataset.guideTab + '-tab').click();
  };
}
get('settings-login').onclick = () => openAccount();
profileForm.onsubmit = async event => {
  event.preventDefault();
  if (authPending) return;
  const button = profileForm.querySelector('button');
  authPending = button.disabled = true;
  const changes = Object.fromEntries(new FormData(profileForm));
  const headers = accountHeader();
  get('profile-status').textContent = 'Saving…';
  try {
    await saveQueue;
    const profile = await api('profile', changes, headers);
    email = profile.email;
    render();
    await showPage();
    get('profile-status').textContent = 'Changes saved.';
  } catch (error) {
    get('profile-status').textContent = error.message;
  } finally {
    fields.password.value = '';
    authPending = button.disabled = false;
  }
};

async function endSession(remove) {
  if (authPending || !email) return;
  if (remove && !confirm(`Delete the Resolve account for ${email}?`)) return;
  if (remove && !confirm('Permanently delete your account, resolutions, and messages? This cannot be undone.')) return;
  const headers = accountHeader();
  authPending = get('delete-account').disabled = get('sign-out').disabled = true;
  get('settings-error').textContent = '';
  try {
    await saveQueue;
    applySession(await (remove ? api('account/delete', { confirm: true }, headers) : api('logout', {})));
    location.hash = '';
  } catch (error) {
    get('settings-error').textContent = error.message;
  } finally {
    authPending = get('delete-account').disabled = get('sign-out').disabled = false;
  }
}
get('delete-account').onclick = () => endSession(true);
get('sign-out').onclick = () => endSession(false);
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
    const linking = accountMode === 'link';
    if (linking) credentials.linkGoogle = true;
    applySession(await (email ? api('logout', {}) : api(linking ? 'login' : accountMode, credentials)));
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
  openSignIn() {
    if (plannerTab !== 'chat' && plannerTab !== 'check-in') get('chat-tab').click();
    get('account').click();
  },
});
const notificationList = get('friend-notification-list');
const notificationTargets = [
  { type: 'messages', button: get('chat-tab'), title: 'New friend message', action: 'Open chat' },
  { type: 'resolutions', button: get('check-in-tab'), title: 'New challenge invitation', action: 'View invitation' },
  { type: 'requests', button: get('chat-tab'), title: 'New friend request', action: 'View requests' },
];
const notificationTabs = new Map([
  [get('chat-tab'), 'Messages'],
  [get('check-in-tab'), 'Check-in'],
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
  if (utilityLinks.some(link => link.hash === location.hash)) location.hash = '';
  if (type === 'messages') {
    friendsUI.openChat(sender);
    get('chat-tab').focus();
  } else if (type === 'resolutions') {
    get('check-in-tab').click();
    requestAnimationFrame(() => get('resolution-invitations').focus());
  } else {
    get('chat-tab').click();
    get('chat-tab').focus();
  }
}

const seenKudos = new Map();
function celebrateKudos(account, { kudos, week }) {
  const dialog = get('kudos-celebration');
  if (account !== notificationAccount) dialog.close();
  if (!account || !kudos || document.hidden || document.querySelector('dialog[open]')) return;
  const key = 'resolve-kudos:' + account + ':' + week;
  let seen = seenKudos.get(key) || [];
  try { seen = JSON.parse(localStorage.getItem(key) || 'null') ?? seen; } catch {}
  const ids = kudos.map(({ sender, host, goal }) => JSON.stringify([sender, host, goal]));
  const fresh = kudos.filter((item, index) => !seen.includes(ids[index]));
  if (!fresh.length && ids.length === seen.length) return;
  seenKudos.set(key, ids);
  try { localStorage.setItem(key, JSON.stringify(ids)); } catch {}
  if (!fresh.length) return;
  const names = [...new Set(fresh.map(item => '@' + item.username))];
  get('kudos-from').textContent = new Intl.ListFormat('en').format(names) + ' sent you kudos!';
  dialog.showModal();
  tossConfetti(get('kudos-confetti'));
}

function showNotifications(account, result) {
  if (sampleApi) return;
  celebrateKudos(account, result);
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
    const detail = event.groupName || '@' + event.username + (event.resolution ? ' invited you to “' + event.resolution + '”.' : '');
    const toast = element('div', 'friend-notification');
    toast.dataset.notification = event.key;
    const text = element('div');
    text.append(element('strong', '', event.title), event.groupName ? element('p', '', detail) : linkHandles(element('p', '', detail)));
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
    if (!get('member-page').hidden) location.hash = '';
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
let selectedActivityDay;
let earliestActivityDay;
let displayedDay;
let kudosWrites = new Set();

function showActivity(visible) {
  get('activity').hidden = !visible;
  const account = visible ? email : undefined;
  if (account === activityAccount) return;
  activityAccount = account;
  activityRequest = renderedActivity = displayedDay = undefined;
  selectedActivityDay = earliestActivityDay = undefined;
  kudosWrites = new Set();
  get('leaderboard').hidden = true;
  get('activity-list').replaceChildren();
  get('group-progress').hidden = true;
  get('group-rings').replaceChildren();
  get('activity-controls').hidden = !account;
  get('activity-date').textContent = '';
  get('my-daily-ring').replaceChildren();
  get('activity-kudos-status').textContent = '';
  get('activity-status').textContent = account ? 'Loading activity…' : 'Sign in to see your friends’ activity.';
  if (account) void refreshActivity();
}

function progressRing(done, total, person) {
  const percent = total ? Math.round(done / total * 100) : 0;
  const ring = element('div', 'progress-ring');
  ring.style.setProperty('--completion', percent + '%');
  ring.classList.toggle('full', total > 0 && done === total);
  const center = element('strong', '', person ? person.username?.[0]?.toUpperCase() || '✿' : total ? percent + '%' : '–');
  if (person?.hasAvatar) {
    const photo = element('img');
    photo.alt = '';
    photo.src = '/api/friends/avatar?username=' + encodeURIComponent(person.username || '');
    photo.onerror = () => photo.remove();
    center.append(photo);
  }
  ring.append(center);
  if (person && total) ring.title = percent + '% complete';
  ring.setAttribute('aria-hidden', 'true');
  return ring;
}

function kudosButton(friend, goal, week, day) {
  const button = element('button', 'activity-kudos');
  button.type = 'button';
  button.title = 'Weekly kudos for ' + goal.title;
  button.setAttribute('aria-label', button.title);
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
      const result = await api('friends/kudos', { friend, goal: goal.id, host: goal.host, week, day, liked }, accountHeader());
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
      if (writes === kudosWrites && !writes.size) void refreshActivity();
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
  details.append(summary, linkHandles(element('p', 'received-kudos-names', names)));
  return details;
}

function friendDay(goals) {
  const due = goals.filter(goal => goal.state !== 'off');
  return { due, planned: due.length, done: due.filter(goal => goal.state === 'done').length };
}

function renderLeaderboard(activity, own, date) {
  const entries = [{ ...own, self: true }, ...activity.map(({ username, goals, hasAvatar }) =>
    ({ username, hasAvatar, ...friendDay(goals) }))];
  const score = entry => entry.planned ? entry.done / entry.planned : -1;
  entries.sort((a, b) => score(b) - score(a));
  let rank = 0;
  const rows = entries.map((entry, index) => {
    const { username, self, done, planned } = entry;
    if (!index || score(entry) !== score(entries[index - 1])) rank = index + 1;
    const row = element('li', self ? 'leader-self' : '');
    const place = element('span', 'leader-rank', planned ? String(rank) : '–');
    if (planned) place.dataset.rank = rank;
    const details = element('div', 'leader-details');
    const name = self ? element('button', 'handle-link', 'You') : handleLink(username);
    if (self) {
      name.type = 'button';
      name.dataset.profile = '';
    }
    details.append(name, element('small', '', planned ? done + ' of ' + planned + ' complete' : 'Nothing due'));
    const percent = element('strong', 'leader-score', planned ? Math.round(100 * score(entry)) + '%' : '');
    if (planned && done === planned) percent.classList.add('complete');
    const portrait = progressRing(done, planned, entry);
    if (planned) portrait.append(place);
    row.append(portrait, details, percent);
    return row;
  });
  get('leader-date').textContent = dateKey(date) === todayKey ? 'Today' : rangeFormat.format(date);
  get('leader-list').replaceChildren(...rows);
  get('leaderboard').hidden = false;
}

function quickMessages(id, username) {
  const group = element('div', 'quick-dms');
  group.append(element('span', '', 'Draft a DM to @' + username));
  for (const body of ['Lock in 🔒', 'Do ur task 👀', 'Good job on ur task 🙌', 'You got this!']) {
    const button = element('button', '', body);
    button.type = 'button';
    button.setAttribute('aria-label', 'Draft a DM to @' + username + ' — ' + body);
    button.onclick = () => friendsUI.openChat(id, body);
    group.append(button);
  }
  return group;
}

function activitySections(activity, received, week, day) {
  const sections = activity.map(({ id, username, goals, hasAvatar }) => {
    const { due, done } = friendDay(goals);
    const section = element('section', 'activity-card');
    const header = element('div', 'friend-progress');
    const heading = element('div');
    const count = due.length ? done + ' of ' + due.length + ' complete · ' + Math.round(100 * done / due.length) + '%' : goals.length ? 'Nothing due this day' : 'No shared resolutions';
    heading.append(linkHandles(element('h3', '', '@' + username)), element('p', '', count));
    const chat = element('button', 'activity-chat');
    chat.type = 'button';
    chat.title = 'Chat with @' + username;
    chat.setAttribute('aria-label', chat.title);
    chat.innerHTML = '<svg width="19" height="19" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.8" fill="none" stroke-linejoin="round" aria-hidden="true"><path d="M21 11a9 8 0 0 1-9 8 10 10 0 0 1-4-.8L3 21l1.4-5.4A9 8 0 1 1 21 11Z"/><path d="M8 11h1m2.5 0h1m2.5 0h1"/></svg>';
    chat.onclick = () => friendsUI.openChat(id);
    header.append(progressRing(done, due.length, { username, hasAvatar }), heading, chat);
    section.append(header, quickMessages(id, username));
    if (!goals.length) return section;
    const list = element('ul', 'friends-list');
    list.setAttribute('aria-label', '@' + username + '’s resolutions');
    for (const goal of [...due, ...goals.filter(goal => goal.state === 'off')]) {
      const row = element('li', 'activity-resolution');
      const title = element('strong', '', goal.title);
      if (goal.state === 'off') title.append(element('small', 'activity-off', 'Not scheduled for this day'));
      row.append(statusMark(goal.state), title);
      if (goal.state === 'done') row.append(kudosButton(id, goal, week, day));
      if (goal.kudosSenders?.length) {
        const names = new Intl.ListFormat('en').format(goal.kudosSenders.map(name => '@' + name));
        row.append(linkHandles(element('p', 'kudos-credit', '♥ ' + names + ' gave kudos to @' + username)));
      }
      list.append(row);
    }
    header.after(list);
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
    section.append(element('h3', '', 'Kudos you received this week'), list);
    sections.push(section);
  }
  return sections;
}

function navigateActivityDay(direction) {
  const viewed = selectedActivityDay ?? todayKey;
  const next = direction ? dateKey(addDays(parseDate(viewed), direction)) : todayKey;
  if (!activityAccount || next > todayKey || next < earliestActivityDay || next === viewed) return;
  selectedActivityDay = next === todayKey ? undefined : next;
  activityRequest = renderedActivity = undefined;
  void refreshActivity();
}

get('activity-previous').onclick = () => navigateActivityDay(-1);
get('activity-current').onclick = () => navigateActivityDay(0);
get('activity-next').onclick = () => navigateActivityDay(1);

const challengeDialog = get('challenge-chat');
const challengeForm = get('challenge-chat-form');
const challengeSend = challengeForm.querySelector('[type=submit]');
const challengeStatus = get('challenge-chat-status');
let chatPreview;
async function openChallengeChat(owner, goal, button) {
  const request = chatPreview = Symbol();
  const headers = accountHeader();
  const target = { owner, goal: goal.id };
  button.disabled = true;
  try {
    const preview = await api('friends/challenge-chat', { ...target, preview:true }, headers);
    if (chatPreview !== request || !button.isConnected || get('activity').hidden) return;
    if (preview.id) return friendsUI.openChat(preview.id);
    challengeForm.reset();
    get('challenge-chat-name').textContent = goal.title;
    get('challenge-chat-people').textContent = 'You, ' + preview.recipients.map(name => '@' + name).join(', ');
    challengeStatus.textContent = '';
    const input = challengeForm.elements.message;
    let key = crypto.randomUUID();
    input.oninput = () => {
      key = crypto.randomUUID();
      challengeStatus.textContent = '';
    };
    challengeForm.onsubmit = async event => {
      event.preventDefault();
      if (challengeSend.disabled) return;
      if (!input.value.trim()) {
        challengeStatus.textContent = 'Write a message before sending.';
        input.focus();
        return;
      }
      const close = challengeForm.querySelector('.close');
      challengeSend.disabled = close.disabled = input.readOnly = true;
      challengeStatus.textContent = 'Sending…';
      try {
        const { id } = await api('friends/challenge-chat', {
          ...target, audience:preview.audience, key, body:input.value,
        }, headers);
        if (chatPreview !== request) return;
        challengeDialog.close();
        friendsUI.openChat(id);
      } catch (error) {
        challengeStatus.textContent = error.message;
      } finally {
        challengeSend.disabled = close.disabled = input.readOnly = false;
      }
    };
    challengeDialog.showModal();
  } catch (error) {
    if (chatPreview === request) get('activity-status').textContent = error.message;
  } finally { button.disabled = false; }
}
challengeDialog.oncancel = event => { if (challengeSend.disabled) event.preventDefault(); };

function renderGroupProgress(date) {
  const cards = sharedChallenges().map(({ owner, goal, checks, peers }) => {
    const members = [{ checks }, ...peers];
    const states = members.map(member => resolutionStatus(date, goal, member.checks, todayKey));
    const done = states.filter(state => state === 'done').length;
    const total = states.some(state => state !== 'off') ? members.length : 0;
    const card = element('article', 'friend-progress');
    const copy = element('div');
    copy.append(element('h4', '', goal.title));
    const metric = (label, completed, planned) => {
      const item = element('div', 'challenge-metric');
      const count = planned ? completed + '/' + planned + (dateKey(date) === todayKey ? ' today' : ' complete') : 'Nothing due';
      item.append(element('strong', '', label), progressRing(completed, planned), element('small', '', count));
      return item;
    };
    const names = list => list.map(person => '@' + person.username).join(', ');
    if (peers.length) copy.append(linkHandles(element('small', '', 'You, ' + names(peers))));
    const message = element('button', 'button outline message-group', 'Message');
    message.type = 'button';
    message.setAttribute('aria-label', 'Message group for ' + goal.title);
    message.onclick = () => openChallengeChat(owner, goal, message);
    copy.append(message);
    card.append(copy, metric('You', Number(states[0] === 'done'), Number(states[0] !== 'off')),
      metric('Group', done, total));
    return card;
  });
  get('group-progress').hidden = !cards.length;
  get('group-rings').replaceChildren(...cards);
}

async function refreshActivity() {
  if (!activityAccount || document.hidden || activityRequest || kudosWrites.size) return;
  const day = selectedActivityDay ?? todayKey;
  const date = parseDate(day);
  const week = dateKey(weekFor(date));
  renderGroupProgress(date);
  const goals = dailyGoals(date);
  const own = daySummary(date, goals);
  const visible = daySummary(date, goals.filter(goal => goal.friendsVisible !== false));
  const summary = element('div');
  const label = own.planned === visible.planned ? 'Your progress' : 'All your goals';
  summary.append(element('strong', '', label), element('p', '', own.planned ? own.done + ' of ' + own.planned + ' complete · ' + Math.round(100 * own.done / own.planned) + '%' : 'Nothing due'));

  get('activity-current').disabled = get('activity-next').disabled = day >= todayKey;
  if (displayedDay !== day) {
    get('leaderboard').hidden = true;
    get('activity-list').replaceChildren();
    get('activity-date').textContent = longWeekday.format(date) + ', ' + weekFormat.format(date);
    get('activity-status').textContent = 'Loading activity…';
    get('activity-kudos-status').textContent = '';
    displayedDay = day;
  }
  const query = new URLSearchParams({ week, day, today: todayKey });
  const request = api('friends/activity?' + query, undefined, accountHeader());
  activityRequest = request;
  try {
    const { activity, received, earliest, self } = await request;
    if (activityRequest !== request || (selectedActivityDay ?? todayKey) !== day) return;
    earliestActivityDay = earliest;
    get('activity-previous').disabled = day <= earliest;
    const snapshot = JSON.stringify([day, activity, received, self, visible.done, visible.planned, own.done, own.planned]);
    if (snapshot === renderedActivity) return;
    renderedActivity = snapshot;
    get('my-daily-ring').replaceChildren(progressRing(own.done, own.planned, self), summary);
    renderLeaderboard(activity, { ...visible, ...self }, date);
    get('activity-status').textContent = activity.length ? '' : 'No friends yet. Use Add friend to get started.';
    get('activity-list').replaceChildren(...activitySections(activity, received, week, day));
  } catch (error) {
    if (activityRequest !== request) return;
    renderedActivity = undefined;
    get('leaderboard').hidden = true;
    get('activity-list').replaceChildren();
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
  if (!email) return;
  const accountEmail = email;
  themePicker.disabled = true;
  saveQueue = saveQueue.then(async () => {
    try {
      await api('theme', { email: accountEmail, theme });
      get('theme-status').textContent = '';
    } catch (error) {
      applyTheme(previousTheme);
      get('theme-status').textContent = error.message;
    } finally {
      themePicker.disabled = false;
    }
  });
};

applyTheme('white');
render();
themePicker.disabled = true;
get('account').disabled = true;

api('session').then(session => {
  googleEnabled = Boolean(session.googleEnabled);
  if (session.email) applySession(session);
  else { get('welcome').hidden = false; document.body.classList.add('welcoming'); applyTheme('white'); void showPage(); }
  document.body.classList.remove('checking-session');
  return session;
})
  .then(session => {
    themePicker.disabled = false;
    get('account').disabled = false;
    for (const button of get('welcome').querySelectorAll('button')) button.disabled = false;

    if (startTour) return startTour();
    const googleError = new URLSearchParams(location.search).get('googleError');
    if (!email && new URLSearchParams(location.search).has('linkGoogle')) {
      openAccount(session.linkEmail ? 'link' : 'login');
      if (session.linkEmail) {
        accountForm.elements.email.value = session.linkEmail;
        accountForm.elements.password.focus();
      } else get('account-error').textContent = 'Connection expired. Continue with Google again.';
      history.replaceState(null, '', '/');
    } else if (googleError) {
      openAccount(friendsUI.hasInvite() ? 'register' : 'login');
      get('account-error').textContent = googleError === 'other'
        ? 'This tracker is linked to another Google account. Choose that account to sign in.'
        : 'Google sign-in could not be completed. Try again or use your email and password.';
      history.replaceState(null, '', '/');
    } else if (friendsUI.hasInvite()) {
      if (email) void friendsUI.promptInvite();
      else openAccount('register');
    }
    if (calendarReturn.has('calendar') || calendarReturn.has('calendarError') || calendarReturn.has('calendarSyncError')) {
      history.replaceState(null, '', '/');
    }
  })
  .catch(() => {
    get('session-loading').querySelector('span').textContent = 'Couldn’t open Resolve. Check your connection.';
    get('session-loading').querySelector('a').hidden = false;
  });
