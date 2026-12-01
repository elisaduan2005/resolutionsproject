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
