import { addDays, dateKey } from './schedule.js';

// The walkthrough runs in its own page. Every API call ends here, including writes.
export function tourData(today) {
  const start = dateKey(addDays(today, -10));
  const goals = [
    ['reading', 'Read five pages', 'Personal'],
    ['walk', 'Morning walk', 'Health'],
    ['piano', 'Practice piano', 'Personal'],
    ['study', 'Review flashcards', 'Academic'],
  ].map(([id, title, category]) => ({ id, title, category, start, repeat:'daily', duration:'month' }));
  const checks = {};
  goals.forEach(({ id }, index) => {
    checks[id] = {};
    for (let i = 0; i <= 10; i++) {
      if ((i + index) % 3) checks[id]['day:' + dateKey(addDays(today, -i))] = 1;
    }
  });
  const friends = ['mira', 'lily', 'noah'].map((username, i) => ({ username, id:i + 1 }));
  const activity = friends.map((friend, i) => ({
    ...friend, goals: goals.slice(0, 3).map((goal, j) => ({
      ...goal, state: j <= i + 1 ? 'done' : 'pending',
      kudos: j === 1 && !i ? 1 : 0, kudosSenders: j === 1 && !i ? ['lily'] : [],
    })),
  }));
  const username = 'sam_reads';
  const email = 'sam@example.com';
  const messages = ['Finished my five pages!', 'Nice! Walk after class?', 'Yes! Meet at 4? ♡'].map((body, i) =>
    ({ id:i + 1, body, own:i === 1, sentAt:Date.now() - (4 - i) * 60000 }));
  const responses = {
    session: { email, theme:'pink', tracker:{ goals, checks } },
    profile: { username, email, displayName:'Sam', passwordRequired:true },
    friends: { username, friends, groups:[], incoming:[], outgoing:[] },
    'friends/weekly-shares': { outgoing:[], received:[], pending:[] },
    'friends/activity': { activity, received:[], earliest:start, self:{ username } },
    'friends/unread-messages': { messages:[], resolutions:[], requests:[] },
    'friends/messages': { messages, clearedThrough:0, hasEarlier:false },
    'friends/challenge-medals': { collection:['first-check','first-week','host'].map(id => ({ id, celebrated:true })) },
  };
  return path => structuredClone(responses[path.split('?')[0]] ?? {});
}
