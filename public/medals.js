import { addDays, checkInCount, dateKey, parseDate, trackerStats, weekFor } from './schedule.js';

export const medals = [
  ['big-moment', 'Big Moment', 'Record a milestone that matters to you.', '🌟', '#ffd468'],
  ['first-check', 'First Check-in', 'Log your first check-in.', '✅', '#80c995'],
  ['first-week', 'First Week Done', 'Meet a resolution’s weekly check-in target.', '🗓️', '#819df1'],
  ['four-weeks', 'Four Weeks Strong', 'Meet the same resolution’s target four weeks in a row.', '🔥', '#ff956a'],
  ['fifty', '50 Check-ins', 'Log 50 check-ins.', '✨', '#fbcf67'],
  ['hundred', '100 Check-ins', 'Log 100 check-ins.', '💯', '#f189a0'],
  ['comeback', 'Back on Track', 'Meet a weekly target again after missing a scheduled week.', '🧭', '#6ec9cb'],
  ['challenge', 'Challenge Finisher', 'Meet your check-in target in a challenge that has ended.', '🏅', '#f4cb69'],
  ['team', 'Team Finish', 'Finish a group challenge where everyone who joined met their target.', '🏆', '#ffbc66'],
  ['host', 'Challenge Host', 'Host a challenge that a friend accepts.', '🎏', '#b59bea'],
  ['three', 'Three Challenges Down', 'Meet your target in three completed challenges.', '👑', '#edbe5f'],
  ['photo', 'First Photo', 'Add a photo to a completed check-in.', '📷', '#c192e9'],
  ['kudos', 'Good Teammate', 'Give kudos to five different friends.', '💛', '#f5ba7c'],
  ['well-rounded', 'Well Rounded', 'Meet weekly targets in three resolution categories in one week.', '🌈', '#97bce9'],
  ['year', 'Year in Review', 'Meet a weekly target in 12 different weeks of one calendar year.', '📚', '#93cba6'],
  ['group-check', 'First Group Check-in', 'Mark a shared check-in as a group meeting.', '🗣️', '#75bcd6'],
  ['group-finish', 'Group Challenge Finisher', 'Meet your own target in a challenge with another participant.', '🤝', '#c0a0e4'],
].map(([id, title, description, icon, color]) => ({ id, title, description, icon, color }));

export function checkInMedals(entries, today) {
  const earned = new Set();
  const completed = new Map();
  let total = 0;
  for (const { goal, checks } of entries) {
    if (!goal?.start || !checks) continue;
    const days = new Set();
    const weeks = new Set();
    for (const [key, value] of Object.entries(checks)) {
      const day = key.startsWith('day:') ? key.slice(4) : value;
      if (typeof day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(day) || day > today) continue;
      const monday = dateKey(weekFor(parseDate(day)));
      if (checkInCount(checks, day, monday)) {
        days.add(day);
        weeks.add(monday);
      }
    }
    total += days.size;
    const recorded = Object.fromEntries([...days].map(day => ['day:' + day, 1]));
    const met = [...weeks].sort().filter(week => {
      const monday = parseDate(week);
      const { done, planned } = trackerStats({ goals: [goal], checks: { [goal.id]: recorded } }, monday, addDays(monday, 6));
      return planned > 0 && done >= planned;
    });
    let streak = 0;
    let previous;
    for (const week of met) {
      if (!completed.has(week)) completed.set(week, new Set());
      if (goal.category) completed.get(week).add(goal.category);
      const monday = parseDate(week);
      if (previous) {
        const prior = addDays(monday, -7);
        if (dateKey(prior) === previous) streak++;
        else {
          const { planned } = trackerStats({ goals: [goal], checks: {} }, prior, addDays(prior, 6));
          if (planned) earned.add('comeback');
          streak = 1;
        }
      } else streak = 1;
      if (streak >= 4) earned.add('four-weeks');
      previous = week;
    }
  }
  if (total) earned.add('first-check');
  if (total >= 50) earned.add('fifty');
  if (total >= 100) earned.add('hundred');
  if (completed.size) earned.add('first-week');
  const years = new Map();
  for (const [week, categories] of completed) {
    if (categories.size >= 3) earned.add('well-rounded');
    const year = dateKey(addDays(parseDate(week), 3)).slice(0, 4);
    const count = (years.get(year) || 0) + 1;
    years.set(year, count);
    if (count >= 12) earned.add('year');
  }
  return earned;
}
