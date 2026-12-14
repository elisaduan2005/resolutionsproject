export const dateKey = date => [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0')].join('-');
export const parseDate = key => new Date(key + 'T12:00:00');
export function addDays(date, count) {
  const next = new Date(date);
  next.setDate(next.getDate() + count);
  return next;
}

export function endDate(goal) {
  if (goal.duration === 'custom') return goal.end;
  const start = parseDate(goal.start);
  if (goal.duration === 'week') return dateKey(addDays(start, 6));
  const months = { month: 1, quarter: 3, half: 6, year: 12 }[goal.duration];
  const next = new Date(start.getFullYear(), start.getMonth() + months, 1, 12);
  const lastDay = new Date(next.getFullYear(), next.getMonth() + 1, 0).getDate();
  next.setDate(Math.min(start.getDate(), lastDay));
  return dateKey(addDays(next, -1));
}

export function weekFor(date) {
  return addDays(date, -((date.getDay() + 6) % 7));
}

export function occurrenceKey(goal, date, end) {
  const key = dateKey(date);
  if (key < goal.start || key > end) return null;
  const repeat = goal.repeat || 'flex';
  if (repeat === 'flex') return dateKey(weekFor(date));
  if (repeat === 'weekly' && date.getDay() !== Number(goal.weekday)) return null;
  const step = repeatStep(goal);
  const daysSinceStart = (Date.parse(key) - Date.parse(goal.start)) / 86_400_000;
  return daysSinceStart % step === 0 ? 'day:' + key : null;
}

export function repeatStep(goal) {
  if (goal.repeat === 'alternate') return 2;
  if (goal.repeat === 'custom') return Number(goal.interval) * (goal.unit === 'weeks' ? 7 : 1);
  return 1;
}

export function checkInCount(checks, day, monday) {
  const saved = checks?.['day:' + day];
  if (Number.isSafeInteger(saved) && saved >= 0) return Number(saved > 0);
  return Number(saved === day || checks?.[monday] === day);
}

export function setCheckInCount(checks, day, monday, count) {
  if (checks[monday] === day) delete checks[monday];
  if (count) checks['day:' + day] = count;
  else delete checks['day:' + day];
}

export function trackerStats(tracker, start, end) {
  const first = dateKey(start);
  const last = dateKey(end);
  const active = [];
  let planned = 0;
  let done = 0;
  let logged = 0;
  for (const goal of tracker.goals) {
    if (!goal) continue;
    const goalEnd = endDate(goal);
    const checks = tracker.checks?.[goal.id];
    const extraDays = new Set();
    for (const [key, value] of Object.entries(checks || {})) {
      const day = key.startsWith('day:') ? key.slice(4) : value;
      if (typeof day !== 'string' || day < first || day > last || (day >= goal.start && day <= goalEnd)) continue;
      if (checkInCount(checks, day, dateKey(weekFor(parseDate(day))))) extraDays.add(day);
    }
    logged += extraDays.size;
    if (goal.start > last || goalEnd < first) {
      if (extraDays.size) active.push(goal);
      continue;
    }
    active.push(goal);
    const flexible = !goal.repeat || goal.repeat === 'flex';
    const firstWeek = weekFor(parseDate(goal.start > first ? goal.start : first));
    const lastDay = goalEnd < last ? goalEnd : last;
    for (let week = firstWeek; dateKey(week) <= lastDay; week = addDays(week, 7)) {
      const monday = dateKey(week);
      let weekPlanned = 0;
      let weekLogged = 0;
      let firstEligible;
      let firstChecked;
      for (let offset = 0; offset < 7; offset++) {
        const date = addDays(week, offset);
        const day = dateKey(date);
        if (day < goal.start || day > goalEnd) continue;
        const count = checkInCount(checks, day, monday);
        firstEligible ??= day;
        if (count) firstChecked ??= day;
        if (day < first || day > last) continue;
        weekLogged += count;
        if (!flexible && occurrenceKey(goal, date, goalEnd)) weekPlanned++;
      }
      if (flexible) {
        const targetDay = firstChecked ?? firstEligible;
        weekPlanned = Number(targetDay >= first && targetDay <= last);
      }
      planned += weekPlanned;
      logged += weekLogged;
      done += Math.min(weekLogged, weekPlanned);
    }
  }
  return { active, planned, done, logged };
}

export function progressText({ logged, planned }) {
  if (planned > 0) return `${logged} of ${planned}`;
  return logged + (logged === 1 ? ' check-in' : ' check-ins');
}

export function resolutionStatus(day, goal, checks, todayKey) {
  const date = dateKey(day);
  const monday = weekFor(day);
  if (checkInCount(checks, date, dateKey(monday))) return 'done';
  const end = endDate(goal);
  if (!occurrenceKey(goal, day, end)) return 'off';
  if (!goal.repeat || goal.repeat === 'flex') {
    // A flexible goal is missed only when its weekly window closes.
    for (let i = 0; i < 7; i++) {
      const key = dateKey(addDays(monday, i));
      if (key >= goal.start && key <= end && checkInCount(checks, key, dateKey(monday))) return 'off';
    }
    if (date < todayKey && date < end && day.getDay() !== 0) return 'off';
  }
  return date < todayKey ? 'missed' : 'pending';
}
