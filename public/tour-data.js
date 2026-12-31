import { addDays, dateKey } from './schedule.js';

// The walkthrough runs in its own page. Every API call ends here, including writes.
export function tourData(today, editorial = false) {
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
  if (editorial) {
    responses['friends/activity'].received = [
      { title:'Morning walk', kudos:2, kudosSenders:['mira','lily'] },
      { title:'Practice piano', kudos:1, kudosSenders:['noah'] }
    ];
    activity[1].goals[2].state = 'off';
    const completed = ['Finish a sketchbook', 'Run a 5K'].map((title,i) => ({
      title, category:i ? 'Health' : 'Personal', key:String(i), end:dateKey(addDays(today, -14 - i*8))
    }));
    const removed = new Map();
    const hidden = new Map();
    responses.friends.friends = friends.map((friend,i) => ({
      ...friend, preview:messages[2-i].body, sentAt:messages[2-i].sentAt
    }));
    return (path, data) => {
      const [route, query] = path.split('?');
      if (route === 'friends/edit-message' || route === 'friends/delete-message') {
        const index = messages.findIndex(message => message.own && message.id === data.id);
        if (index < 0) return {};
        if (route === 'friends/delete-message') {
          messages.splice(index, 1);
          return {};
        }
        messages[index] = { ...messages[index], body:data.body, edited:true };
        return structuredClone(messages[index]);
      }
      if (route === 'tracker') responses.session.tracker = structuredClone(data);
      const tracker = responses.session.tracker;
      if (route === 'friends/restore-resolution' && hidden.has(data.undo)) {
        completed.push(hidden.get(data.undo));
        hidden.delete(data.undo);
        return {};
      }
      if (route === 'friends/restore-resolution') {
        const entry = removed.get(data.undo);
        tracker.goals.splice(entry.index, 0, entry.goal);
        if (entry.checks) tracker.checks[entry.goal.id] = entry.checks;
        return structuredClone(entry);
      }
      if (route === 'friends/delete-resolution') {
        const index = tracker.goals.findIndex(item => item.id === data.goal);
        removed.set(data.goal, {index, goal:tracker.goals[index], checks:tracker.checks[data.goal]});
        tracker.goals = tracker.goals.filter(item => item.id !== data.goal);
        delete tracker.checks[data.goal];
        return {undo:data.goal};
      }
      if (route === 'friends/new-resolution' || route === 'friends/edit-resolution') {
        const index = tracker.goals.findIndex(item => item.id === data.goal.id);
        tracker.goals[index < 0 ? tracker.goals.length : index] = data.goal;
        return structuredClone({tracker, shares:responses['friends/weekly-shares']});
      }
      if (route === 'friends/delete-completion') {
        const index = completed.findIndex(item => item.key === data.key);
        if (index >= 0) hidden.set(data.key, completed.splice(index, 1)[0]);
        return {undo:data.key};
      }
      if (route === 'friends/member') {
        const handle = new URLSearchParams(query).get('username') || username;
        return { username:handle, viewerName:username, own:handle === username, canView:true,
          friends:friends.map(f => f.username === handle ? username : f.username), friendCount:friends.length, pending:[],
          medals:responses['friends/challenge-medals'].collection.map(medal => medal.id),
          goals:tracker.goals, completed, since:Math.floor(addDays(today,-90).getTime()/1000) };
      }
      return structuredClone(responses[route] ?? {});
    };
  }
  return path => structuredClone(responses[path.split('?')[0]] ?? {});
}
