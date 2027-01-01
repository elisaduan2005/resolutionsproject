import { progressWorkbook } from './workbook.js';
import { setupFlowers } from './flowers.js';
import { ask, loading, notify } from './ui.js';
import { tourData } from './tour-data.js';
import { profilePicture, setupProfiles, linkHandles, handleLink } from './profiles.js';
import { addDays, checkInCount, dateKey, endDate, occurrenceKey, parseDate, resolutionStatus, setCheckInCount, weekFor } from './schedule.js';
import { createFriendsUI } from './friends.js';
import { medals as medalCatalog } from './medals.js';

const designPreview = location.search === '?preview=editorial';
const quickTour = location.search === '?tour=quick';
const sampleApi = designPreview || quickTour || location.search === '?tour=1' ? tourData(new Date(), designPreview) : null;
const get = id => document.getElementById(id);
const showMember = setupProfiles({ get, api, chooseUsername, accountHeader, element, icon, medalTile, pendingSaves: () => saveQueue, syncCompletion,
  confirmRemoval: (...args) => friendsUI.confirmRemoval(...args) });
if (designPreview) {
  document.querySelector('.top .brand').href = '?preview=editorial';
  const banner = element('div','preview-note','Design preview · Sample data');
  banner.append(Object.assign(element('a','','Return to Resolve ↗'), {href:'/'}));
  document.querySelector('.site-footer').before(banner);
}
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
let view = 'month';

const calendarReturn = new URLSearchParams(location.search);
let plannerTab = calendarReturn.has('calendar') || calendarReturn.has('calendarError') || calendarReturn.has('calendarSyncError') ? 'other-views' : 'check-in';
let chatLink = location.hash.match(/^#chat(?:=([1-9]\d*))?$/);
if (designPreview && location.hash === '#activity') plannerTab = 'activity';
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
  if (sampleApi) return sampleApi(path, data);
  const options = data === undefined ? { headers } : {
    method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify(data),
  };
  const response = await fetch('/api/' + path, { ...options, redirect: 'error' });
  const result = await response.json();
  if (!response.ok) throw Object.assign(new Error(result.error), { status: response.status, code: result.code });
  return result;
}

function save(confirmation, afterSave) {
  if (!email) return;
  const owner = email;
  const snapshot = structuredClone(tracker);
  const account = accountHeader();
  saveQueue = saveQueue.then(async () => {
    try {
      await api('tracker', snapshot, account);
      get('status').textContent = '';
      scheduleMedalRefresh();
      if (confirmation && email === owner) notify(confirmation);
      if (email === owner) afterSave?.();
    }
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

let hiddenPersonal = new Map();
function personalResolutions() {
  const shared = acceptedGoals();
  return tracker.goals.filter(goal => goal && !shared.has(goal.id) &&
    (!hiddenPersonal.has(goal.id) || hiddenPersonal.get(goal.id) !== endDate(goal)));
}

const historyLabels = {
  done: ['✓', 'Complete'], partial: ['◐', 'Partial'], missed: ['', 'Missed'],
  pending: ['○', 'Upcoming or due today'], off: ['–', 'Not scheduled'],
};
const historyFilter = get('history-filter');
const resolutionMenu = get('resolution-menu');
function closeFilter() {
  resolutionMenu.hidden = true;
  historyFilter.setAttribute('aria-expanded', 'false');
}
function openFilter() {
  const choices = [{ id:'', title:'All resolutions', category:'All resolutions' }, ...personalResolutions()];
  resolutionMenu.replaceChildren(...choices.map(goal => {
    const item = element('button');
    item.type = 'button';
    item.tabIndex = -1;
    item.setAttribute('role', 'menuitemradio');
    item.setAttribute('aria-checked', String(historyFilter.value === goal.id));
    item.append(icon(goal.category), element('span', '', goal.title));
    item.onclick = () => {
      historyFilter.value = goal.id;
      closeFilter();
      historyFilter.focus();
      render();
    };
    return item;
  }));
  historyFilter.setAttribute('aria-expanded', 'true');
  resolutionMenu.hidden = false;
  const bounds = historyFilter.getBoundingClientRect();
  resolutionMenu.style.left = Math.min(0, innerWidth - bounds.left - resolutionMenu.offsetWidth - 12) + 'px';
  resolutionMenu.querySelector('[aria-checked=true]').focus();
}
historyFilter.onclick = () => resolutionMenu.hidden ? openFilter() : closeFilter();
get('filter-control').onkeydown = event => {
  const key = event.key;
  if (key === 'Escape') {
    closeFilter();
    historyFilter.focus();
    return;
  }
  if (key === 'Tab' && !resolutionMenu.hidden) {
    historyFilter.focus();
    closeFilter();
    return;
  }
  if (!['ArrowDown','ArrowUp','Home','End'].includes(key)) return;
  event.preventDefault();
  if (resolutionMenu.hidden) return openFilter();
  const rows = [...resolutionMenu.children];
  const index = rows.indexOf(document.activeElement);
  const next = key === 'Home' ? 0 : key === 'End' ? rows.length - 1 :
    (index + (key === 'ArrowDown' ? 1 : -1) + rows.length) % rows.length;
  rows[next].focus();
};
document.addEventListener('click', event => {
  if (!event.target.closest('#filter-control')) closeFilter();
});
window.addEventListener('resize', closeFilter);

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

function completionReport(start, goals, weekly = false) {
  const end = weekly ? addDays(start, 7) : monthStart(start, 1);
  const first = weekFor(start);
  const weekdays = Array.from({ length:7 }, (_, i) => weekdayFormat.format(addDays(first, i)));
  const days = [];
  for (let day = start; day < end; day = addDays(day, 1)) {
    const completed = goals.filter(goal => taskStatus(day, goal) === 'done');
    days.push({ day, completed });
  }
  const title = weekly ? weekTitle(start) : monthFormat.format(start);
  return { start, weekly, weekdays, days, title };
}

function completionCalendar({ weekly, weekdays, days }, exporting = false) {
  const grid = element('div', 'completion-grid' + (weekly ? ' weekly' : ''));
  if (!weekly) for (const label of weekdays) grid.append(element('small', '', label));
  for (const { day, completed } of days) {
    const label = weekFormat.format(day);
    const button = element(exporting ? 'div' : 'button', 'completion-day');
    if (!exporting) button.type = 'button';
    if (!weekly && day.getDate() === 1) button.style.gridColumnStart = (day.getDay() + 6) % 7 + 1;
    if (dateKey(day) === todayKey) button.setAttribute('aria-current', 'date');
    button.title = label + ' · ' + (completed.map(goal => goal.title).join(', ') || 'No check-ins');
    button.setAttribute('aria-label', button.title);
    if (weekly || exporting) button.append(element('small', '', weekdayFormat.format(day)));
    button.append(element('strong', '', day.getDate()));
    if (!weekly && !exporting && completed.length) {
      button.append(element('span', 'mobile-check-count', '✓ ' + completed.length));
    }
    for (const goal of completed) {
      const item = element('span', 'completion-item');
      item.style.setProperty('--completion-tint', (categories[goal.category] || categories.Personal)[1]);
      item.append(icon(goal.category), element('span', '', goal.title));
      button.append(item);
    }
    if (!exporting) button.onclick = () => {
      get('history-date').textContent = label;
      const rows = completed.map(goal => {
        const row = element('li');
        row.append(historyGoal(goal));
        return row;
      });
      get('history-tasks').replaceChildren(...(rows.length ? rows : [element('li', '', 'No check-ins for this day.')]));
      get('history-dialog').showModal();
    };
    grid.append(button);
  }
  return grid;
}

function weekTitle(date) {
  return weekFormat.format(date) + ' – ' + weekFormat.format(addDays(date, 6));
}

function reportPages(reports, label) {
  const pages = element('div', 'year-print');
  for (const report of reports) {
    const page = element('section');
    page.append(element('p', '', 'Resolve  ·  ' + label), element('h1', '', report.title),
      completionCalendar(report, true));
    pages.append(page);
  }
  return pages;
}

function downloadReport(name, type, contents) {
  const blob = new Blob([contents], { type:type + ';charset=utf-8' });
  const link = element('a');
  link.href = URL.createObjectURL(blob);
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(link.href), 30000);
}

function visualReport(pages, title) {
  // Include only the report markup, with local styles and no scripts or remote fonts.
  const doc = document.implementation.createHTMLDocument(title);
  doc.documentElement.className = 'saved-report';
  const viewport = element('meta');
  viewport.name = 'viewport';
  viewport.content = 'width=device-width, initial-scale=1';
  doc.head.append(viewport);
  doc.documentElement.lang = document.documentElement.lang;
  const charset = element('meta');
  charset.setAttribute('charset', 'utf-8');
  doc.head.prepend(charset);
  const sheet = document.querySelector('link[href="/report.css"]').sheet;
  const css = [...sheet.cssRules].filter(rule => rule.type !== CSSRule.IMPORT_RULE)
    .map(rule => rule.cssText).join('\n');
  doc.head.append(element('style', '', css));
  doc.body.append(pages);
  return '<!doctype html>\n' + doc.documentElement.outerHTML;
}

function setupReportPicker() {
  const dialog = get('report-dialog');
  const monthOptions = get('report-months').querySelector('div');
  const format = new Intl.DateTimeFormat(undefined, { month:'short' });
  const save = get('report-save');
  const date = get('report-date');
  let period, year, week, selected;
  for (let i = 0; i < 12; i++) {
    const button = element('button', '', format.format(new Date(2024, i, 1)));
    button.onclick = () => {
      if (selected.has(i)) selected.delete(i);
      else selected.add(i);
      update();
    };
    monthOptions.append(button);
  }
  const output = () => dialog.querySelector('input:checked').value;
  function update() {
    const weekly = period === 'week';
    for (const tab of dialog.querySelectorAll('[data-period]')) {
      tab.setAttribute('aria-pressed', String(tab.dataset.period === period));
    }
    get('report-week').hidden = !weekly;
    get('report-week').textContent = weekTitle(week);
    date.value = dateKey(week);
    get('report-year').hidden = weekly;
    get('report-year').textContent = year;
    get('report-back').setAttribute('aria-label', weekly ? 'Previous week' : 'Previous year');
    get('report-forward').setAttribute('aria-label', weekly ? 'Next week' : 'Next year');
    get('report-months').hidden = period !== 'month';
    [...monthOptions.children].forEach((button, i) => button.setAttribute('aria-pressed', String(selected.has(i))));
    save.disabled = period === 'month' && !selected.size;
    save.textContent = { pdf:'Print / Save as PDF', html:'Download HTML', xlsx:'Download Excel' }[output()];
  }
  for (const tab of dialog.querySelectorAll('[data-period]')) {
    tab.onclick = () => { period = tab.dataset.period; update(); };
  }
  function move(direction) {
    if (period === 'week') week = addDays(week, direction * 7);
    else year += direction;
    update();
  }
  get('report-back').onclick = () => move(-1);
  get('report-forward').onclick = () => move(1);
  date.onchange = () => { week = weekFor(parseDate(date.value)); update(); };
  get('report-formats').onchange = update;
  function open(type) {
    const anchor = parseDate(get('jump-date').value);
    period = view;
    week = weekFor(anchor);
    year = anchor.getFullYear();
    selected = new Set([anchor.getMonth()]);
    get('report-filter').textContent = historyFilter.firstElementChild.textContent;
    dialog.querySelector('input[value="' + type + '"]').checked = true;
    update();
    dialog.showModal();
  }
  get('export-report').onclick = () => open('html');
  save.onclick = async () => {
    const goals = personalResolutions().filter(goal => !historyFilter.value || goal.id === historyFilter.value);
    const months = Array.from({length:12}, (_, i) => i).filter(i => period === 'year' || selected.has(i));
    const reports = period === 'week' ? [completionReport(week, goals, true)]
      : months.map(i => completionReport(new Date(year, i, 1, 12), goals));
    const range = period === 'week' ? 'Week-' + dateKey(week) : period === 'year' ? year
      : year + '-' + months.map(i => String(i + 1).padStart(2, '0')).join('-');
    const name = 'Resolve-Progress-' + range;
    const type = output();
    dialog.close();
    const label = get('report-filter').textContent;
    if (type === 'xlsx') {
      try {
        await import('/exceljs.js');
        const book = progressWorkbook(window.ExcelJS, reports, categories, label);
        downloadReport(name + '.xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          await book.xlsx.writeBuffer());
      } catch (error) {
        console.error(error);
        notify('Could not create the Excel workbook. Please try again.');
      }
      return;
    }
    const pages = reportPages(reports, label);
    if (type === 'html') return downloadReport(name + '.html', 'text/html', visualReport(pages, name));
    document.body.append(pages);
    window.addEventListener('afterprint', () => pages.remove(), { once:true });
    window.print();
  };
}
setupReportPicker();

function renderOverview(start) {
  const all = personalResolutions();
  const selected = all.find(goal => goal.id === historyFilter.value);
  if (!selected) historyFilter.value = '';
  historyFilter.firstElementChild.textContent = selected?.title || 'All resolutions';
  historyFilter.setAttribute('aria-label', 'Filter by resolution, ' + historyFilter.firstElementChild.textContent);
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
    overview.append(completionCalendar(completionReport(start, goals)));
    return;
  }
  overview.replaceChildren(completionCalendar(completionReport(start, goals, true)));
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
  get('filter-control').hidden = !other;
  if (!other) closeFilter();
  get('planner-dashboard').classList.toggle('daily-view', daily);
  const friendsView = plannerTab === 'chat';
  const activityView = plannerTab === 'activity';
  get('planner-controls').hidden = friendsView || activityView;
  get('planner-dashboard').classList.toggle('history-view', other);
  get('planner-toolbar').hidden = !other;
  get('planner-dashboard').classList.toggle('friends-view', !daily);
  get('planner-heading').hidden = true;
  syncPlannerTabs();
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
  if (daily) jumpDate.value = dates[0];
  else if (weekly && (jumpDate.value < dates[0] || jumpDate.value > dates[6])) {
    jumpDate.value = offset ? dates[0] : todayKey;
  }
  if (other) {
    if (!weekly && !jumpDate.value.startsWith(dateKey(start).slice(0, 7))) jumpDate.value = dateKey(start);
    renderOverview(start);
    if (!syncState && !sampleApi) void refreshSync();
    return;
  }
  if (!daily) return;
  const cutoff = dates[0] > todayKey ? dates[0] : todayKey;
  const goals = dailyGoals(day).filter(goal => endDate(goal) >= cutoff);

  {
    const progress = daySummary(day, goals);
    const { planned, done: completed } = progress;
    const percentage = planned ? Math.round(100 * completed / planned) : 0;
    get('percent').textContent = percentage + '%';
    get('flower').querySelector('span').textContent = completed + ' of ' + planned + ' completed';
    get('bloom-fill').style.width = percentage + '%';
    const flower = get('flower');
    const growth = planned ? completed / planned : 0;
    const wilt = planned ? 1 - growth : 0;
    flower.classList.toggle('wilting', wilt > 0);
    const droop = -28 * wilt;
    const stemScale = 0.7 + 0.3 * growth;
    const bend = 8 * wilt;
    flower.querySelector('.flower-stem').setAttribute('d',
      `M80 128 Q${88 - 4 * wilt} ${94 - 65 * wilt} ${80 + droop} ${50 + bend / stemScale}`);
    flower.style.setProperty('--droop', droop + 'px');
    flower.style.setProperty('--health', growth * 100 + '%');
    flower.style.setProperty('--tilt', (planned ? 18 * wilt : 0) + 'deg');
    flower.style.setProperty('--bloom', 0.55 + 0.72 * growth + 0.12 * wilt);
    flower.style.setProperty('--stem-scale', stemScale);
    flower.style.setProperty('--bud-offset', 78 * (1 - stemScale) + bend + 'px');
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
      const create = element('button', 'button primary', 'Add a resolution');
      create.type = 'button';
      create.onclick = () => get('add').click();
      cell.append(get('empty-bloom').content.cloneNode(true), element('p', 'empty-title', 'What would you like to start?'),
        element('p', '', 'Choose one small habit and watch your flower grow.'), create, tour);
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
        const updated = grid.tBodies[0]?.rows[rowIndex]?.cells[index + 1]?.querySelector('input');
        updated?.focus({preventScroll:true});
        animateCheck(updated);
      };
      const target = element('label', 'check-in-target');
      target.append(checkbox);
      cell.append(target);
    });
  }
}


function animateCheck(input) {
  if (!input || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  input.animate([{transform:'scale(.84)'}, {transform:'scale(1.12)'}, {transform:'scale(1)'}], 260);
  if (input.checked && get('percent').textContent === '100%') {
    get('flower').querySelector('.flower-stars').animate([
      {opacity:.5, transform:'translateY(6px)'}, {opacity:1}, {opacity:.5, transform:'translateY(-5px)'}
    ], {duration:850, easing:'ease-out'});
    input.animate([{boxShadow:'0 0 0 0 #12805c55'}, {boxShadow:'0 0 0 13px #12805c00'}], 580);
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
  return element('p', 'resolution-countdown', countdownText(end, todayKey));
}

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
  const rowIndex = input.closest('tr').sectionRowIndex;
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
        if (!queuedChallengeChecks && plannerTab === 'check-in') {
          render();
          const updated = get('grid').tBodies[0]?.rows[rowIndex]?.querySelector('.check-in-box');
          if (updated?.checked === checked && updated.getAttribute('aria-label') === input.getAttribute('aria-label')) animateCheck(updated);
        }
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

function syncCompletion(headers, result) {
  if (headers['X-Resolve-Account'] !== accountHeader()['X-Resolve-Account']) return;
  if (result.shares) {
    weeklyShareRequest = undefined;
    applyWeeklyShares(result.shares);
  } else if (result.goal && !tracker.goals.some(item => item.id === result.goal.id)) {
    tracker.goals.splice(result.index, 0, result.goal);
    if (result.checks) tracker.checks[result.goal.id] = result.checks;
    void refreshWeeklyShares(true);
  }
  render();
}

function applyWeeklyShares(result) {
  weeklyShares = result;
  if (result.hiddenPersonal) hiddenPersonal = new Map(result.hiddenPersonal);
  if (!resolutionMenu.hidden) closeFilter();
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
const flowerPicker = get('flowers');
const chooseFlower = setupFlowers(flowerPicker, get('flower'));
let savedFlower = 'Cosmos';
chooseFlower(savedFlower);
flowerPicker.onchange = event => {
  const flower = event.target.value;
  const account = email;
  chooseFlower(flower);
  if (!account || sampleApi) return;
  flowerPicker.disabled = true;
  saveQueue = saveQueue.then(async () => {
    try {
      await api('flower', { email:account, flower });
      if (email !== account) return;
      savedFlower = flower;
      get('flower-status').textContent = '';
      notify('Flower saved.');
    } catch (error) {
      if (email !== account) return;
      chooseFlower(savedFlower);
      get('flower-status').textContent = error.message;
    } finally {
      flowerPicker.disabled = false;
    }
  });
};
const guideFlower = get('flower').querySelector('svg').cloneNode(true);
guideFlower.querySelector('defs').remove();
get('guide-flower').append(guideFlower);
function setupTour() {
  const tour = get('tour');
  const steps = [
    { preview:true, title:'Check in from a new tab',
      copy:'With the Resolve Chrome extension installed, each new tab shows today’s goals. Try checking off “Read five pages” in this sample. Your own check-ins sync with Resolve.' },
    { preview:true, scenes:true, title:'Pick a view you love',
      copy:'Try a background above. In the extension, choose Background to rotate scenes hourly or use your own photo. Hide the sidebar when you want to focus.' },
    { tab: 'check-in', target: '#add', title: 'Set a goal in Resolve',
      copy: 'Sign in on the website in the same Chrome profile. Choose Add resolution to set a schedule. Your goal appears in the extension on the days it’s due.' },
    { tab: 'check-in', editor:true, target: '#goal-friend-choices', title: 'Bring a friend along',
      copy: 'Select a friend to send an invitation, or leave everyone unchecked to keep the goal personal.' },
    { tab: 'other-views', target: '#view-switch', title: 'See how far you’ve come',
      copy: 'Progress lists what you finished each day. Choose a date for details or filter by resolution.' },
    { tab: 'activity', target: '#add-friend', title: 'Cheer on your friends',
      copy: 'Add a friend by username or invite link. In Friends, give kudos when they check in.' },
    { tab: 'chat', target: '.chat-tools', title: 'Stay in touch',
      copy: 'Select any conversation to open it. Use the group button beside search to start a group chat.' },
    { page: '#medals', target: '#medal-filter', title: 'Celebrate little wins',
      copy: 'Your first check-in earns a medal. Choose Locked to see the next goals you can work toward.' },
    { page: '#settings', target: '#themes label:has(input:checked)', title: 'Make Resolve yours',
      copy: 'Open your profile menu and choose Settings to change your colors, username, or account details.' },
  ];
  if (quickTour) {
    steps.splice(2, steps.length - 2,
      { tab:'activity', target:'#add-friend', title:'Cheer on your friends',
        copy:'Invite a friend by username or link. See how you’re doing on the leaderboard and send kudos for a check-in.' },
      { tab:'check-in', target:'#flower', title:'You’re all set!',
        copy:'Check in here to grow your flower. If you installed Resolve, open a new Chrome tab to see today’s goals.' });
    steps[0].copy = 'Try checking off “Read five pages” in this sample. Your real check-ins sync between the website and the Chrome extension.';
  }
  const desktopChrome = window.chrome && !navigator.userAgentData?.mobile && !/Android|iPhone|iPad/i.test(navigator.userAgent);
  steps.unshift({
    preview:true, install:desktopChrome, title:'Bring Resolve to Chrome',
    copy:desktopChrome
      ? 'Choose Add to Chrome in the store, then confirm Add extension. Already installed? Open a new tab in the same Chrome profile where you signed in to Resolve.'
      : 'On a computer, open Resolve in Chrome, choose Add to Chrome and sign in with this account. You can keep checking in here on the web.'
  });
  steps.splice(3, 0, {
    preview:true, website:true, title:'Open the full website',
    copy:'Click Open Resolve ↗ at the bottom of the new tab sidebar to edit goals, view your progress or message friends. Try it above. The website opens in another tab so you can finish this tour.'
  });
  const sample = get('tab-sample');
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
    if (steps[step].preview) {
      card.classList.remove('compact');
      Object.assign(card.style, {left:'50%', top:'50%', maxHeight:'calc(100% - 24px)'});
      return;
    }
    const target = document.querySelector(steps[step].target) || get('flower').querySelector('svg');
    const width = tour.clientWidth;
    const height = tour.clientHeight;
    const gap = 25;
    const pad = 12;
    const w = card.offsetWidth;
    if (steps[step].editor) {
      // Scroll the editor independently so even a long invite list stays in view.
      editor.scrollTop = 0;
      if (width < 1110) editor.scrollTop = target.getBoundingClientRect().top - Math.min(100, height * .1);
    } else {
      window.scrollTo(0, 0);
      target.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' });
      const box = target.getBoundingClientRect();
      if (Math.max(box.left, width - box.right) < w + gap + pad && box.height < 100 &&
          height - box.bottom < 535 && box.top < 535) {
        const headerBottom = document.querySelector('.top').getBoundingClientRect().bottom;
        window.scrollBy(0, Math.max(0, box.top - headerBottom - 18));
      }
    }
    const r = target.getBoundingClientRect();
    const cx = r.left + r.width / 2;
    const cy = r.top + r.height / 2;
    const paired = steps[step].editor && width >= 1110;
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
      background: 'white' });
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
    const preview = Boolean(steps[step].preview);
    tour.classList.toggle('show-tab', preview);
    sample.hidden = !preview;
    get('sample-scenes').hidden = !steps[step].scenes;
    highlight.hidden = pointer.hidden = preview;
    dots.forEach((dot, i) => dot.classList.toggle('active', i === step));
    get('tour-step').textContent = (preview ? 'Chrome extension  ·  ' : 'Resolve tour  ·  ') + (step + 1) + ' of ' + steps.length;
    get('tour-title').textContent = steps[step].title;
    get('tour-copy').textContent = steps[step].copy;
    get('tour-website').hidden = !steps[step].website;
    get('tour-install').hidden = !steps[step].install;
    get('tour-back').textContent = step ? '← Back' : 'Skip for now';
    next.textContent = step === steps.length - 1 ? 'Finish' : 'Next →';
    observer.disconnect();
    hideEditor();
    showTourPage(steps[step]);
    if (steps[step].editor) {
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
  check.onclick = () => {
    const done = check.getAttribute('aria-pressed') !== 'true';
    check.setAttribute('aria-pressed', String(done));
    get('sample-count').textContent = done ? '2 of 2 complete' : '1 of 2 complete';
  };
  for (const choice of get('sample-scenes').children) {
    choice.onclick = () => {
      sample.dataset.scene = choice.dataset.scene;
      for (const option of choice.parentElement.children) option.setAttribute('aria-pressed', String(option === choice));
    };
  }
  get('tour-back').onclick = () => step ? display(step - 1) : tour.close();
  next.onclick = () => {
    if (step < steps.length - 1) return display(step + 1);
    tour.close();
  };
  return () => {

    document.querySelector('.site-footer').hidden = true;
    tour.showModal();
    window.addEventListener('resize', place);
    display(0);
  };
}
const startTour = sampleApi && !designPreview && setupTour();
document.addEventListener('click', async event => {
  const trigger = event.target.closest('[data-tour]');
  if (!trigger || !email || sampleApi) return;
  await saveQueue;
  location.assign(trigger.dataset.tour === 'quick' ? '/?tour=quick' : '/?tour=1');
});

function setupDateDialog() {
  const dialog = get('date-dialog');
  const grid = dialog.querySelector('.date-days');
  const fullDate = new Intl.DateTimeFormat(undefined, { dateStyle: 'full' });
  const buttons = dialog.querySelectorAll('[data-step]');
  let field, month;

  function allowed(key) {
    return (!field.min || key >= field.min) && (!field.max || key <= field.max);
  }

  function choose(key) {
    if (!allowed(key)) return;
    dialog.close();
    field.value = key;
    field.dispatchEvent(new Event('input', { bubbles:true }));
    field.dispatchEvent(new Event('change', { bubbles:true }));
  }

  function paint(focusKey) {
    dialog.querySelector('h2').textContent = monthFormat.format(month);
    for (const button of buttons) {
      const next = monthStart(month, Number(button.dataset.step));
      button.disabled = (field.min && dateKey(addDays(monthStart(next, 1), -1)) < field.min)
        || (field.max && dateKey(next) > field.max);
    }
    get('pick-today').disabled = !allowed(todayKey);
    grid.replaceChildren();
    const start = weekFor(month);
    for (let i = 0; i < 7; i++) grid.append(element('span', '', weekdayFormat.format(addDays(start, i))));
    const stop = monthStart(month, 1);
    for (let day = start; day < stop || day.getDay() !== 1; day = addDays(day, 1)) {
      const key = dateKey(day);
      const button = element('button', day.getMonth() === month.getMonth() ? '' : 'outside', day.getDate());
      button.disabled = !allowed(key);
      button.dataset.day = key;
      button.setAttribute('aria-label', fullDate.format(day));
      button.setAttribute('aria-pressed', key === field.value);
      if (key === todayKey) button.setAttribute('aria-current', 'date');
      button.tabIndex = -1;
      button.onclick = () => choose(key);
      grid.append(button);
    }
    const current = grid.querySelector(`[data-day="${focusKey || field.value}"]:enabled`)
      || grid.querySelector('button:not(.outside):enabled');
    if (current) {
      current.tabIndex = 0;
      if (focusKey) current.focus();
    }
  }

  for (const trigger of document.querySelectorAll('[data-date]')) {
    trigger.onclick = () => {
      const name = trigger.dataset.date;
      field = get(name) || goalForm.elements[name];
      get('date-title').textContent = trigger.title || (name === 'start' ? 'Start date' : 'End date');
      month = monthStart(parseDate(field.value || todayKey));
      paint();
      dialog.showModal();
      grid.querySelector('[tabindex="0"]')?.focus();
    };
  }
  for (const button of buttons) button.onclick = () => {
    month = monthStart(month, Number(button.dataset.step));
    paint();
  };
  grid.onkeydown = event => {
    const delta = { ArrowLeft:-1, ArrowRight:1, ArrowUp:-7, ArrowDown:7 }[event.key];
    if (!delta) return;
    event.preventDefault();
    const day = addDays(parseDate(event.target.dataset.day), delta);
    if (!allowed(dateKey(day))) return;
    month = monthStart(day);
    paint(dateKey(day));
  };
  get('pick-today').onclick = () => choose(todayKey);
}
setupDateDialog();

function syncEnd() {
  const { start, end, duration } = goalForm.elements;
  end.min = start.value;
  if (duration.value !== 'custom' && start.value) {
    end.value = endDate({ start: start.value, duration: duration.value });
  } else if (!end.value || end.value < start.value) {
    end.value = start.value;
  }
  for (const field of [start, end]) {
    const button = goalForm.querySelector(`[data-date="${field.name}"]`);
    button.disabled = field.disabled;
    button.replaceChildren(weekFormat.format(parseDate(field.value)),
      document.querySelector('.date-picker svg').cloneNode(true));
  }
}
goalForm.elements.end.onchange = syncEnd;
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
  const pending = element('small');
  loading(pending, 'Loading friends');
  choices.replaceChildren(legend, pending);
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
      checkbox.defaultChecked = Boolean(share) || (sampleApi && !designPreview && friend.id === 1);
      checkbox.disabled = Boolean(share?.accepted);
      label.append(checkbox, element('span', '', '@' + friend.username));
      if (share) label.append(element('small', '', share.accepted ? 'Joined' : 'Invited'));
      choices.append(label);
    }
    if (sampleApi && !designPreview) get('goal-submit').textContent = 'Save and invite';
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
  const joined = goal && joinedChallenge(goal);
  get('goal-heading').textContent = joined ? 'Group challenge' : goal ? 'Edit resolution' : 'New resolution';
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
        !await ask('Inviting friends makes this private resolution and its progress visible to all your friends.', 'Share and invite')) return;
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
      notify('Resolution saved.');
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
  if (get('goal-dialog').dataset.firstGoal && !editingId && tracker.goals.length === 1) {
    save(null, () => location.replace('/?tour=quick'));
  } else save('Resolution saved.');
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
    ? 'Keep your shared resolutions?' : 'Keep this resolution?';
  get('keep-resolution-description').textContent = removingFriend
    ? 'Keep a personal copy of the challenges you’ll lose access to, along with your check-ins.'
    : 'Keeping a copy adds this resolution and its check-ins to your Daily check-in.';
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
    ? 'Pending invitations will be canceled and participants will keep personal copies.'
    : 'You’ll stop sharing progress with this group. You can choose whether to keep a personal copy next.';
  const deletePrompt = weeklyShares.outgoing.some(share => share.goal === id)
    ? 'This removes the resolution from Progress and any synced Resolve calendar and cancels pending invitations.'
    : 'This removes the resolution and its check-ins from Progress and any synced Resolve calendar.';
  if (!await ask(shared ? leavePrompt : deletePrompt, shared ? 'Leave challenge' : 'Delete resolution')) return;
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
        const { undo } = await api('friends/delete-resolution', { goal: id }, headers);
        if (account !== email) return;
        const canceled = weeklyShares.outgoing.some(share => share.goal === id);
        notify(canceled ? 'Resolution deleted. Invitations canceled.' : 'Resolution deleted.', undo && (async () => {
          await saveQueue;
          if (account !== email) return;
          const restored = await api('friends/restore-resolution', { undo }, headers);
          if (account !== email) return;
          if (!tracker.goals.some(item => item.id === restored.goal.id)) {
            tracker.goals.splice(restored.index, 0, restored.goal);
            if (restored.checks) tracker.checks[restored.goal.id] = restored.checks;
          }
          render();
          void refreshWeeklyShares(true);
        }));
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
get('jump-date').onchange = event => {
  const value = event.target.value;
  if (!value) return render();
  if (plannerTab === 'check-in') {
    dailyOffset = Math.round((Date.parse(value) - Date.parse(todayKey)) / 86_400_000);
    return render();
  }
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

const medalPaths = {
  'first-check': 'M4 12l5 5L20 6',
  'first-week': 'M4 5h16v15H4zM4 10h16M8 3v4M16 3v4M9 15l2 2 4-4',
  'four-weeks': 'M12 2C14 8 6 8 6 15a6 6 0 0 0 12 0c0-4-2-6-2-6l-2 3Q16 7 12 2ZM12 16l-1 2',
  fifty:'M10 3q0 9 8 9-8 0-8 9 0-9-8-9 8 0 8-9ZM19 2v6M16 5h6',
  hundred:'M12 2l3 7 7 1-5 5 1 7-6-4-6 4 1-7-5-5 7-1Z',
  comeback:'M5 7a9 9 0 1 1-1 9M5 2v6h6M16 9l-3 5-5 2 3-5Z',
  challenge:'M4 3h5l4 7H8ZM15 3h5l-4 7h-5ZM12 10a6 6 0 1 0 .01 0',
  team:'M6 3h12v5a6 6 0 0 1-12 0ZM6 5H2q0 7 5 7M18 5h4q0 7-5 7M12 14v6M7 21h10',
  host:'M5 21V4q4-2 8 0t7 0v10q-3 2-7 0t-8 0',
  three:'M5 17 2 6l6 5 4-8 4 8 6-5-3 11ZM6 21h12',
  kudos:'M12 21 4 13C-2 6 6 0 12 7 18 0 26 6 20 13Z',
  'well-rounded':'M2 17a10 10 0 0 1 20 0M6 17a6 6 0 0 1 12 0M10 17a2 2 0 0 1 4 0',
  year:'M12 6Q8 3 2 5v14q6-2 10 1 4-3 10-1V5q-6-2-10 1v14',
  'group-check':'M4 19v-2a5 5 0 0 1 10 0v2M9 4a3 3 0 1 0 .01 0M15 10l2 2 5-6',
  'group-finish':'M3 21V3h17v12H3M4 4l15 10M4 14 19 4',
};
function medalTile(medal, earned, detail = '') {
  const tile = element('li', 'profile-medal' + (earned ? ' earned' : ''));
  const badge = element('span', 'medal-badge');
  const symbol = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  symbol.setAttribute('viewBox', '0 0 24 24');
  const path = document.createElementNS(symbol.namespaceURI, 'path');
  path.setAttribute('d', medalPaths[medal.id] || medalPaths.hundred);
  symbol.append(path);
  badge.append(symbol);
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

let chromeSetup = calendarReturn.get('setup') === 'chrome';
try {
  chromeSetup ||= sessionStorage.getItem('resolve-install') === 'yes';
  sessionStorage.removeItem('resolve-install');
} catch {}
function connectChrome(store) {
  if (!store || sampleApi) return;
  const preview = ['localhost','127.0.0.1'].includes(location.hostname) && calendarReturn.get('preview') === 'chrome';
  const install = get('welcome-install');
  const banner = get('install-banner');
  const url = preview ? '/?setup=chrome' : 'https://chromewebstore.google.com/detail/' + store.id;
  install.href = banner.querySelector('a').href = url;
  const next = get('install-next');
  install.onclick = () => { next.hidden = false; };
  next.querySelector('button').onclick = () => openAccount('register');
  let dismissed = false;
  banner.querySelector('button').onclick = () => { dismissed = banner.hidden = true; };
  function display(installed) {
    install.hidden = installed || (!preview && (!store.published || !window.chrome || navigator.userAgentData?.mobile));
    get('welcome-register').hidden = !install.hidden;
    if (install.hidden) next.hidden = true;
    banner.hidden = dismissed || install.hidden;
  }
  function check() {
    if (!window.chrome?.runtime?.sendMessage) return display(chromeSetup);
    try {
      chrome.runtime.sendMessage(store.id,{type:'resolve-installed'},reply => {
        display(!chrome.runtime.lastError && reply === true);
      });
    } catch { display(chromeSetup); }
  }
  check();
  window.addEventListener('focus',check);
  document.addEventListener('visibilitychange',() => { if (!document.hidden) check(); });
}

function setupAccount(mode) {
  get('chrome-note').hidden = !!email || !chromeSetup;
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
  get('google-signup').hidden = signedIn || linking || !googleEnabled;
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
  if (chromeSetup) try { sessionStorage.setItem('resolve-install','yes'); } catch {}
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
  loading(status, 'Loading feedback');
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

async function welcomeAccount(session) {
  const firstTime = !session.username;
  const ready = !firstTime || await chooseUsername();
  if (session.email !== email) return;
  if (friendsUI.hasInvite()) return friendsUI.promptInvite();
  if (ready && !tracker.goals.length && (firstTime || chromeSetup)) {
    const dialog = get('setup-flower');
    const form = dialog.querySelector('form');
    const error = form.querySelector('[role=alert]');
    error.textContent = '';
    form.querySelector('fieldset').replaceChildren(...Array.from(flowerPicker.querySelectorAll('label'),item => item.cloneNode(true)));
    form.querySelector('button').onclick = () => dialog.close();
    dialog.oncancel = event => { if (form.inert) event.preventDefault(); };
    form.onsubmit = async event => {
      event.preventDefault();
      const flower = form.elements.flower.value;
      form.inert = true;
      try {
        await api('flower',{email,flower});
        if (session.email !== email) return;
        savedFlower = flower;
        chooseFlower(flower);
        dialog.close();
        openGoal();
        const editor = get('goal-dialog');
        editor.dataset.firstGoal = 'true';
        editor.addEventListener('close', () => delete editor.dataset.firstGoal, {once:true});
        get('goal-heading').textContent = 'Your first resolution';
      } catch (err) { error.textContent = err.message; }
      finally { form.inert = false; }
    };
    dialog.showModal();
  } else if (chromeSetup && tracker.goals.length) {
    notify('Welcome back! Open a new tab to see your goals.');
  }
  chromeSetup = false;
}

function chooseUsername({ refreshPage = true } = {}) {
  const dialog = get('welcome-name');
  const form = get('welcome-name-form');
  const error = get('name-error');
  const owner = email;
  let saved = false;
  form.reset();
  error.textContent = '';
  get('name-later').onclick = () => dialog.close();
  dialog.oncancel = event => { if (form.inert) event.preventDefault(); };
  form.onsubmit = async event => {
    event.preventDefault();
    form.inert = true;
    error.textContent = '';
    try {
      const result = await api('friends/username', { username:form.elements.username.value }, accountHeader());
      if (email !== owner) return;
      saved = true;
      dialog.close();
      notify('Welcome, @' + result.username + '!');
      void friendsUI.refresh();
      if (refreshPage) void showPage();
    } catch (err) {
      error.textContent = err.message;
    } finally {
      form.inert = false;
      if (!saved) form.elements.username.select();
    }
  };
  dialog.showModal();
  return new Promise(resolve => dialog.addEventListener('close', () => resolve(saved), { once:true }));
}

function applySession(session) {
  get('notices').replaceChildren();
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
  get('my-profile').hidden = get('profile-menu').hidden = get('sign-out').hidden = !email;
  get('profile-initial').textContent = email.slice(0, 1).toUpperCase();
  profilePicture(session.hasAvatar);
  document.body.classList.toggle('welcoming', !email);
  get('welcome').hidden = Boolean(email);
  hiddenPersonal = new Map(session.hiddenPersonal || []);
  tracker = session.tracker || { goals: [], checks: {} };
  weeklyShares = emptyWeeklyShares;
  weeklySharesReady = false;
  weeklyShareRequest = undefined;
  weeklyShareAnswering = false;
  get('resolution-invite-status').textContent = '';
  savedFlower = session.flower || 'Cosmos';
  chooseFlower(savedFlower);
  get('flower-status').textContent = '';
  applyTheme(email ? session.theme : 'white', session.appearance);
  resetCalendar();
  view = 'month';
  selectedMonth = monthStart(today);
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

new ResizeObserver(([entry]) => {
  document.documentElement.style.setProperty('--header-height', entry.target.offsetHeight + 'px');
}).observe(document.querySelector('.top'));
const profileNav = get('profile-nav');
const profileTrigger = get('profile-menu');
function toggleProfileLinks(open) {
  get('profile-links').hidden = !open;
  profileTrigger.setAttribute('aria-expanded', String(open));
}
profileTrigger.onclick = () => toggleProfileLinks(get('profile-links').hidden);
document.addEventListener('click', event => {
  if (!profileTrigger.contains(event.target)) toggleProfileLinks(false);
});
document.addEventListener('focusin', event => {
  if (!profileNav.contains(event.target)) toggleProfileLinks(false);
});
profileNav.addEventListener('keydown', event => {
  if (event.key === 'Escape') {
    toggleProfileLinks(false);
    profileTrigger.focus();
  }
});
const utilityLinks = [...document.querySelectorAll('.header-actions a[href^="#"]')];
get('friend-login').onclick = () => openAccount();

async function showPage(hash = location.hash) {
  if (hash === '#progress' && plannerTab !== 'other-views') {
    plannerTab = 'other-views';
    render();
  }
  const request = ++profileRequest;
  toggleProfileLinks(false);
  const current = utilityLinks.find(link => link.hash === hash);
  const settings = hash === '#settings';
  const member = email && hash.match(/^#profile(?:\/@([a-z0-9_]{3,24}))?$/i);
  get('member-page').hidden = !member;
  showMember(member ? member[1] || '' : null);
  get('planner-page').hidden = Boolean(current || member);
  syncPlannerTabs();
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
  if (email) loading(get('profile-status'), 'Loading profile');
  else get('profile-status').textContent = '';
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
window.addEventListener('hashchange', () => {
  // Pasting a same-origin invitation can change only the fragment.
  const invited = friendsUI.readInvite();
  window.scrollTo(0, 0);
  void showPage();
  if (invited) {
    if (email) void friendsUI.promptInvite();
    else openAccount('register');
  }
});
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
    get('profile-status').textContent = '';
    notify('Profile saved.');
  } catch (error) {
    get('profile-status').textContent = error.message;
  } finally {
    fields.password.value = '';
    authPending = button.disabled = false;
  }
};

async function endSession(remove) {
  if (authPending || !email) return;
  if (!remove && !await ask(`You’re signed in as ${email}. Your saved resolutions will be here when you return.`, 'Sign out')) return;
  if (remove && !await ask(`You’re signed in as ${email}. You’ll have one more chance to confirm.`, 'Continue')) return;
  if (remove && !await ask('Your account, resolutions and messages will be permanently deleted. This can’t be undone.', 'Delete account')) return;
  const headers = accountHeader();
  authPending = get('delete-account').disabled = get('sign-out').disabled = true;
  get('settings-error').textContent = '';
  try {
    await saveQueue;
    applySession(await (remove ? api('account/delete', { confirm: true }, headers) : api('logout', {})));
    location.hash = '';
  } catch (error) {
    if (remove) get('settings-error').textContent = error.message;
    else notify(error.message);
  } finally {
    authPending = get('delete-account').disabled = get('sign-out').disabled = false;
  }
}
get('delete-account').onclick = () => endSession(true);
get('sign-out').onclick = () => endSession(false);
accountForm.onsubmit = async event => {
  event.preventDefault();
  if (authPending) return;
  if (email) {
    await endSession(false);
    if (!email) get('account-dialog').close();
    return;
  }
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
    const session = await api(linking ? 'login' : accountMode, credentials);
    applySession(session);
    accountForm.reset();
    get('account-dialog').close();
    if (email) void welcomeAccount(session);
  } catch (error) {
    get('account-error').textContent = error.message;
  } finally {
    authPending = false;
    submit.disabled = switchMode.disabled = false;
  }
};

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

let kudosTimer;
function showKudos(message) {
  const toast = get('kudos-celebration');
  toast.hidden = false;
  toast.textContent = '♥ ' + message;
  tossConfetti(get('kudos-confetti'));
  clearTimeout(kudosTimer);
  kudosTimer = setTimeout(() => { toast.hidden = true; }, 4000);
}

const seenKudos = new Map();
function celebrateKudos(account, { kudos, week }) {
  if (account !== notificationAccount) get('kudos-celebration').hidden = true;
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
  showKudos(new Intl.ListFormat('en').format(names) + ' sent you kudos!');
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
function syncPlannerTabs() {
  plannerTabs.forEach(tab => {
    const selected = tab.getAttribute('aria-controls') === plannerTab;
    tab.setAttribute('aria-selected', String(selected && !get('planner-page').hidden));
    tab.tabIndex = selected ? 0 : -1;
  });
}
plannerTabs.forEach((tab, index) => {
  tab.onclick = () => {
    if (get('planner-page').hidden) location.hash = '';
    plannerTab = tab.getAttribute('aria-controls');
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
  if (account) loading(get('activity-status'), 'Loading activity');
  else get('activity-status').textContent = 'Sign in to see your friends’ activity.';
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
    button.disabled = liked;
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
      const result = await api('friends/kudos', { friend, goal: goal.id, host: goal.host, week, day, liked:true }, accountHeader());
      if (writes !== kudosWrites) return;
      update(result);
      scheduleMedalRefresh();
      renderedActivity = undefined;
      showKudos('Kudos sent for ' + goal.title + '.');
    } catch (error) {
      if (writes === kudosWrites && button.isConnected) status.textContent = error.message;
    } finally {
      writes.delete(button);
      button.disabled = button.getAttribute('aria-pressed') === 'true';
      if (writes === kudosWrites && !writes.size) void refreshActivity();
    }
  };
  return button;
}

function receivedKudos(goals, week) {
  const total = goals.reduce((sum, goal) => sum + goal.kudos, 0);
  const details = element('details', 'received-kudos');
  details.open = Boolean(get('my-daily-ring').querySelector('.received-kudos[open]'));
  const period = week === dateKey(weekFor(today)) ? 'this week' : 'week of ' + rangeFormat.format(parseDate(week));
  const summary = element('summary', '', '♥  ' + total + ' kudos ' + period);
  const list = element('ul');
  for (const goal of goals) {
    const row = element('li');
    row.append(element('b', '', goal.title));
    const names = goal.kudosSenders?.map(name => '@' + name);
    row.append(names?.length ? linkHandles(element('div', '', new Intl.ListFormat('en').format(names)))
      : element('div', '', goal.kudos + ' kudos'));
    list.append(row);
  }
  details.append(summary, list);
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

function activitySections(activity, week, day) {
  return activity.map(({ id, username, goals, hasAvatar }) => {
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
    if (!due.length) return section;
    const list = element('ul', 'friends-list');
    list.setAttribute('aria-label', '@' + username + '’s resolutions');
    for (const goal of due) {
      const row = element('li', 'activity-resolution');
      const title = element('strong', '', goal.title);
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

}

function navigateActivityDay(direction) {
  const viewed = selectedActivityDay ?? todayKey;
  const next = direction ? dateKey(addDays(parseDate(viewed), direction)) : todayKey;
  selectActivityDay(next);
}

function selectActivityDay(next) {
  const viewed = selectedActivityDay ?? todayKey;
  if (!activityAccount || !next || next > todayKey || next < earliestActivityDay || next === viewed) {
    get('activity-picker').value = viewed;
    return;
  }
  selectedActivityDay = next === todayKey ? undefined : next;
  activityRequest = renderedActivity = undefined;
  void refreshActivity();
}

get('activity-picker').onchange = event => selectActivityDay(event.target.value);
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
  const cards = sharedChallenges().flatMap(({ owner, goal, checks, peers }) => {
    const members = [{ checks }, ...peers];
    const states = members.map(member => resolutionStatus(date, goal, member.checks, todayKey));
    const done = states.filter(state => state === 'done').length;
    const total = states.filter(state => state !== 'off').length;
    if (!total) return [];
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

  const picker = get('activity-picker');
  picker.max = todayKey;
  picker.min = earliestActivityDay || '';
  if (picker.value !== day) picker.value = day;
  get('activity-current').disabled = get('activity-next').disabled = day >= todayKey;
  if (displayedDay !== day) {
    get('leaderboard').hidden = true;
    get('activity-list').replaceChildren();
    get('my-daily-ring').replaceChildren();
    get('activity-date').textContent = longWeekday.format(date) + ', ' + weekFormat.format(date);
    loading(get('activity-status'), 'Loading activity');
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
    picker.min = earliest;
    get('activity-previous').disabled = day <= earliest;
    const snapshot = JSON.stringify([day, activity, received, self, visible.done, visible.planned, own.done, own.planned]);
    if (snapshot === renderedActivity) return;
    renderedActivity = snapshot;
    if (received?.length) summary.append(receivedKudos(received, week));
    get('my-daily-ring').replaceChildren(progressRing(own.done, own.planned, self), summary);
    renderLeaderboard(activity, { ...visible, ...self }, date);
    get('activity-status').replaceChildren();
    if (!activity.length) {
      const invite = element('a', 'button primary', 'Add a friend');
      invite.href = '#add-friend';
      get('activity-status').append(get('empty-bloom').content.cloneNode(true),
        element('span', 'empty-title', 'Grow together'), 'Invite a friend to share check-ins and cheer each other on.', invite);
    }
    get('activity-list').replaceChildren(...activitySections(activity, week, day));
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

const syncNow = get('sync-now');
const syncSection = get('calendar-sync');
const syncToggle = get('calendar-sync-toggle');
const syncStatus = get('calendar-sync-status');
let syncRequest;
let syncState;
let syncConsentError = calendarReturn.has('calendarSyncError') || calendarReturn.has('calendarError');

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
  const feedback = get('sync-feedback');
  feedback.textContent = state.error || (state.pending ? 'Syncing with Google Calendar…'
    : state.enabled && state.receipt?.visibilityError ? 'Events synced. Open calendar settings to show Resolve in Google Calendar.'
    : state.enabled && state.destination ? 'Synced to ' + state.destination : '');
  get('sync-destination').hidden = !state.authorized;
  get('sync-email').textContent = state.destination || 'Google account connected';
  const calendarLink = get('open-resolve-calendar');
  calendarLink.hidden = !state.hasCalendar;
  if (state.calendarUrl) calendarLink.href = state.calendarUrl;
  get('switch-calendar').disabled = false;
  syncToggle.checked = state.enabled;
  syncToggle.disabled = false;
  const link = get('calendar-event-link');
  const receipt = state.receipt;
  link.hidden = !state.enabled || state.pending || !receipt?.link;
  if (!link.hidden) link.href = receipt.link;
  get('sync-note').hidden = syncNow.hidden = !state.enabled;
  syncNow.disabled = state.pending && !state.error;
  syncStatus.textContent = state.error || (syncConsentError ? 'Google did not grant access. Your previous settings are unchanged.'
    : state.pending ? 'Syncing past check-ins and scheduled dates…'
    : state.enabled && receipt?.visibilityError ? 'Events synced. Open Resolve calendar above and select Resolve in the Google Calendar sidebar.'
    : state.enabled && receipt ? 'Google confirmed ' + receipt.count + ' events or series on the Resolve calendar at ' +
      new Date(receipt.at).toLocaleString() + '.' + (receipt.restored ? ' Restored ' + receipt.restored + (receipt.restored === 1 ? ' missing date.' : ' missing dates.') : '')
    : state.enabled ? 'Sync is on. Choose Sync now to verify events and restore missing dates.'
    : state.authorized ? 'Sync is off. Previously synced events stay in Google Calendar.'
    : 'Turn on sync to choose your Google account.');
}

function openCalendarSync() {
  syncSection.showModal();
  get('open-sync').setAttribute('aria-expanded', 'true');
  if (!email || !googleEnabled) {
    syncStatus.textContent = email ? 'Google Calendar is unavailable on this server.' : 'Sign in to connect Google Calendar.';
    return;
  }
  if (!syncState) syncStatus.textContent = 'Checking connection…';
  void refreshSync();
}
get('open-sync').onclick = openCalendarSync;
syncSection.addEventListener('close', () => get('open-sync').setAttribute('aria-expanded', 'false'));

async function refreshSync() {
  if ((!syncSection.open && plannerTab !== 'other-views') || syncRequest || document.hidden || !email || !googleEnabled || sampleApi) return;
  const request = Symbol();
  syncRequest = request;
  try {
    const result = await api('calendar/sync', undefined, accountHeader());
    if (syncRequest === request) showSyncState(result);
  } catch (error) {
    if (syncRequest === request) get('sync-feedback').textContent = syncStatus.textContent = error.message;
  } finally {
    if (syncRequest === request) syncRequest = undefined;
  }
}

get('switch-calendar').onclick = syncNow.onclick = syncToggle.onchange = async event => {
  const switching = event.currentTarget === get('switch-calendar');
  get('switch-calendar').disabled = true;
  const restore = event.currentTarget === syncNow;
  const request = Symbol();
  const headers = accountHeader();
  syncRequest = request;
  syncConsentError = false;
  syncNow.disabled = syncToggle.disabled = true;
  try {
    if (restore) syncStatus.textContent = 'Checking Google Calendar for missing dates…';
    await saveQueue;
    if (syncRequest !== request) return;
    const result = switching ? { needsConsent:true } : await api('calendar/sync', { enabled: syncToggle.checked, restore }, headers);
    if (syncRequest !== request) return;
    if (!result.needsConsent) { showSyncState(result); return; }
    get('sync-feedback').textContent = syncStatus.textContent = 'Opening Google to approve calendar sync…';
    const url = await beginCalendarConsent('/auth/google/calendar/sync', headers);
    if (syncRequest === request) location.assign(url);
  } catch (error) {
    if (syncRequest !== request) return;
    showSyncState(syncState);
    get('sync-feedback').textContent = syncStatus.textContent = error.message;
  } finally {
    if (syncRequest === request) syncRequest = undefined;
  }
};

function resetCalendar() {
  syncSection.close();
  get('sync-feedback').textContent = '';
  get('open-resolve-calendar').removeAttribute('href');
  get('sync-destination').hidden = true;
  get('sync-email').textContent = '';
  syncRequest = undefined;
  syncState = undefined;
  syncToggle.checked = false;
  get('sync-note').hidden = get('calendar-event-link').hidden = syncNow.hidden = syncToggle.disabled = true;
  syncStatus.textContent = '';
}

setInterval(refreshWeeklyShares, 30_000);
document.addEventListener('visibilitychange', refreshWeeklyShares);
setInterval(refreshSync, 60_000);
setInterval(() => { if (syncState?.pending) refreshSync(); }, 5_000);
document.addEventListener('visibilitychange', refreshSync);

const themePicker = get('themes');
const appearancePicker = get('appearance');
let appearance = 'light';
let modeTimer;
function updateMode() {
  const now = new Date();
  const hour = now.getHours();
  const dark = appearance === 'dark' || (appearance === 'auto' && (hour >= 20 || hour < 7));
  document.documentElement.classList.toggle('dark', dark);
  const page = getComputedStyle(document.documentElement).getPropertyValue('--page').trim();
  document.querySelector('meta[name="theme-color"]').content = page;
  clearTimeout(modeTimer);
  if (appearance === 'auto') {
    const next = new Date(now);
    next.setHours(hour < 7 ? 7 : hour < 20 ? 20 : 31, 0, 0, 0);
    modeTimer = setTimeout(updateMode, next - now);
  }
}
document.addEventListener('visibilitychange', () => { if (!document.hidden) updateMode(); });
window.addEventListener('focus', updateMode);
function applyTheme(theme, mode = 'light') {
  const palette = [...themePicker.elements].find(option => option.value === theme) || themePicker.elements[0];
  const selected = [...appearancePicker.elements].find(option => option.value === mode) || appearancePicker.elements[0];
  palette.checked = selected.checked = true;
  appearance = selected.value;
  document.documentElement.dataset.theme = palette.value;
  updateMode();
}
themePicker.onchange = appearancePicker.onchange = () => {
  const theme = themePicker.querySelector(':checked').value;
  const mode = appearancePicker.querySelector(':checked').value;
  const previousTheme = document.documentElement.dataset.theme;
  const previousMode = appearance;
  applyTheme(theme, mode);
  if (!email || sampleApi) return;
  const accountEmail = email;
  themePicker.disabled = appearancePicker.disabled = true;
  saveQueue = saveQueue.then(async () => {
    try {
      await api('theme', { email: accountEmail, theme, appearance:mode });
      get('theme-status').textContent = '';
    } catch (error) {
      if (accountEmail !== email) return;
      applyTheme(previousTheme, previousMode);
      get('theme-status').textContent = error.message;
    } finally {
      themePicker.disabled = appearancePicker.disabled = false;
    }
  });
};

applyTheme('white');
render();
themePicker.disabled = true;
get('account').disabled = true;

api('session').then(session => {
  googleEnabled = Boolean(session.googleEnabled);
  connectChrome(session.chromeStore);
  if (session.email) applySession(session);
  else { get('welcome').hidden = false; document.body.classList.add('welcoming'); applyTheme('white'); void showPage(); }
  document.body.classList.remove('checking-session');
  return session;
})
  .then(async session => {
    themePicker.disabled = false;
    get('account').disabled = false;
    for (const button of get('welcome').querySelectorAll('button')) button.disabled = false;

    if (startTour) return startTour();
    if (calendarReturn.has('setup') || calendarReturn.has('signin')) {
      const url = new URL(location.href);
      url.searchParams.delete('setup');
      url.searchParams.delete('signin');
      history.replaceState(null,'',url);
    }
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
    } else if (email && !sampleApi) {
      await welcomeAccount(session);
    } else if (friendsUI.hasInvite() || chromeSetup) {
      openAccount('register');
    } else if (calendarReturn.has('signin')) openAccount();
    if (calendarReturn.has('calendar') || syncConsentError) {
      if (email && syncConsentError) openCalendarSync();
      history.replaceState(null, '', '/');
    }
  })
  .catch(() => {
    get('session-loading').querySelector('span').textContent = 'Couldn’t open Resolve. Check your connection.';
    get('session-loading').querySelector('a').hidden = false;
  });

// Bring in check-ins made on the start page before the next full tracker save.
document.addEventListener('visibilitychange', async () => {
  if (document.hidden || !email || sampleApi) return;
  const owner = email;
  const queue = saveQueue;
  await queue;
  const before = JSON.stringify(tracker);
  try {
    const session = await api('session');
    if (owner !== email || owner !== session.email || queue !== saveQueue ||
        JSON.stringify(tracker) !== before || !session.tracker) return;
    if (JSON.stringify(session.tracker.checks) === JSON.stringify(tracker.checks)) return;
    for (const goal of tracker.goals) {
      if (!session.tracker.goals.some(item => item?.id === goal?.id)) continue;
      if (session.tracker.checks[goal.id]) tracker.checks[goal.id] = session.tracker.checks[goal.id];
      else delete tracker.checks[goal.id];
    }
    render();
  } catch { /* Keep local progress when offline. */ }
});
