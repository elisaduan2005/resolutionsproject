import test from 'node:test';
import assert from 'node:assert/strict';
import { openDatabase } from './database.mjs';
import { createFriends } from './friends.mjs';

test('editing invitations keeps check-ins, joined participants and unrelated challenges', async () => {
  const db = openDatabase(':memory:');
  await db.exec(`
    PRAGMA foreign_keys=ON;
    CREATE TABLE accounts(id INTEGER PRIMARY KEY, tracker TEXT DEFAULT '{"goals":[],"checks":{}}');
    INSERT INTO accounts(id) VALUES (1),(2),(3);
  `);
  const friends = await createFriends(db);
  await db.exec(`
    INSERT INTO friend_profiles(account,username) VALUES (1,'lily'),(2,'mira'),(3,'olivia');
    INSERT INTO friendships VALUES(1,2,1,1),(1,3,3,1);
  `);
  const goal = { id:crypto.randomUUID(), title:'Walk', start:'2026-12-14', category:'Health', duration:'week', repeat:'daily' };
  const checks = { [goal.id]: { 'day:2026-12-14':1 } };
  await friends.savePersonalTracker(1, { goals:[{ ...goal, friendsVisible:false }], checks });
  const edit = (recipients, canceled = [], sharePrivate = false) =>
    friends.update(1, 'edit-resolution', { goal, recipients, canceled, sharePrivate });
  assert.equal((await edit([2])).status,409);
  assert.equal((await edit([2],[],true)).status,200);
  const second = { ...goal, id:crypto.randomUUID(), title:'Stretch' };
  await friends.update(1,'new-resolution',{goal:second, recipients:[2]});
  const unshared = await edit([], [2]);
  assert.equal(unshared.body.tracker.goals[0].challenge,false);
  assert.deepEqual(unshared.body.shares.outgoing.map(s => s.goal),[second.id]);
  await edit([2,3]);
  await friends.update(2,'answer-resolution',{owner:1,goal:goal.id,accept:true});
  const participant = (await friends.weeklyShares(2)).body.received[0];
  assert.equal(participant.groupSize, 2);
  assert.deepEqual(participant.peers, []);
  assert.equal((await friends.weeklyShares(3)).body.received.length, 0);
  assert.equal((await edit([], [2])).status,409);
  goal.title = 'Morning walk';
  const result = await edit([], [3]);
  assert.equal(result.body.tracker.goals[0].title,goal.title);
  assert.equal(result.body.tracker.goals[0].challenge,true);
  assert.deepEqual(result.body.tracker.checks, checks);
  const joined = result.body.shares.outgoing.filter(s => s.goal === goal.id);
  assert.equal(joined.length,1);
  assert.equal(joined[0].accepted,1);
  assert.equal(joined[0].recipient,2);
  assert.equal((await friends.update(1, 'delete-resolution', { goal:goal.id })).status, 409);
  assert.equal((await friends.update(1, 'delete-resolution', { goal:second.id })).status, 200);
  assert.deepEqual((await friends.weeklyShares(2)).body.pending, []);
});

test('kudos require a check-in and credit the sender for other friends', async () => {
  const db = openDatabase(':memory:');
  await db.exec(`
    CREATE TABLE accounts(id INTEGER PRIMARY KEY, tracker TEXT DEFAULT '{"goals":[],"checks":{}}');
    INSERT INTO accounts(id) VALUES (1),(2),(3);
  `);
  const friends = await createFriends(db);
  await db.exec(`
    INSERT INTO friend_profiles(account,username) VALUES (1,'david'),(2,'elisa'),(3,'mira');
    INSERT INTO friendships VALUES(1,2,1,1),(1,3,3,1);
  `);
  const week = '2026-12-14';
  const goal = { id:crypto.randomUUID(), title:'Walk', start:week, category:'Health', duration:'week', repeat:'daily' };
  await friends.savePersonalTracker(1, { goals:[goal], checks:{ [goal.id]:{ ['day:' + week]:1 } } });
  const give = day => friends.update(2, 'kudos', { friend:1, goal:goal.id, week, day, liked:true });
  assert.equal((await give('2026-12-15')).status, 400);
  assert.equal((await give(week)).status, 200);
  assert.equal((await give(week)).body.kudos, 1);
  assert.equal((await friends.update(2, 'kudos', { friend:1, goal:goal.id, week, day:week, liked:false })).status, 400);
  const { body } = await friends.activity(3, week, week, week);
  assert.deepEqual(body.activity[0].goals[0].kudosSenders, ['elisa']);
});

test('challenge chats start on first send and include only the reviewed participants', async () => {
  const db = openDatabase(':memory:');
  await db.exec(`
    PRAGMA foreign_keys=ON;
    CREATE TABLE accounts(id INTEGER PRIMARY KEY, tracker TEXT DEFAULT '{"goals":[],"checks":{}}');
    INSERT INTO accounts(id) VALUES (1),(2),(3),(4);
  `);
  const friends = await createFriends(db);
  await db.exec(`
    INSERT INTO friend_profiles(account,username) VALUES (1,'lily'),(2,'mira'),(3,'olivia'),(4,'sam');
    INSERT INTO friendships VALUES(1,2,1,1),(1,3,1,1),(1,4,1,1);
  `);
  const goal = { id:crypto.randomUUID(), title:'Walk', start:'2026-12-14', category:'Health', duration:'week', repeat:'daily' };
  await friends.update(1, 'new-resolution', { goal, recipients:[2,3,4] });
  const accept = account => friends.update(account,'answer-resolution',{owner:1,goal:goal.id,accept:true});
  const chat = (account, data) => friends.update(account,'challenge-chat',{ owner:1, goal:goal.id, ...data });
  const groups = async account => (await friends.list(account)).body.groups;
  await accept(2);
  const first = (await chat(2,{preview:true})).body;
  assert.deepEqual(first.recipients,['lily']);
  assert.equal(first.id,null);
  assert.equal((await chat(3,{preview:true})).status,403);
  assert.deepEqual(await groups(1),[]);
  const msg = { audience:first.audience, key:crypto.randomUUID(), body:'Ready?' };
  assert.equal((await chat(2,{...msg,body:' '})).status,400);
  assert.deepEqual(await groups(2),[]);
  await accept(3);
  assert.equal((await chat(2,msg)).status,409);
  assert.deepEqual(await groups(1),[]);
  msg.audience = (await chat(2,{preview:true})).body.audience;
  const { id } = (await chat(2,msg)).body;
  assert.ok(id < 0);
  assert.equal((await chat(2,msg)).body.id,id);
  assert.equal((await chat(1,{preview:true})).body.id,id);
  assert.equal((await groups(3)).length,1);
  assert.deepEqual(await groups(4),[]);
  assert.deepEqual((await friends.messages(3,id)).body.messages.map(row=>row.body),['Ready?']);
  const previews = async account => (await friends.list(account, undefined, true)).body.groups;
  assert.match((await previews(3))[0].preview, /Ready\?$/);
  assert.deepEqual(await previews(4),[]);
  await friends.update(3,'clear-messages',{friend:id});
  assert.equal((await previews(3))[0].preview,undefined);
  assert.equal((await previews(2))[0].preview,'You: Ready?');
  const rename = account => friends.update(account,'rename-group',{friend:id,name:'Morning walks'});
  assert.equal((await rename(4)).status,404);
  assert.equal((await rename(2)).status,200);
  await rename(2);
  const events = (await friends.messages(3,id)).body.messages;
  assert.equal(events.length,1);
  const event = events[0];
  assert.equal(event.event,'rename');
  assert.equal(event.username,'mira');
  assert.match(event.body,/Morning walks/);
  assert.equal((await friends.update(2,'delete-message',{friend:id,id:event.id})).status,404);
  assert.equal((await friends.update(2,'edit-message',{friend:id,id:event.id,body:'replacement'})).status,404);
  assert.match((await previews(3))[0].preview,/Morning walks/);
  await accept(4);
  assert.equal((await chat(4,{preview:true})).body.id,null);
  assert.equal((await friends.messages(4,id)).status,404);
  const photo = Buffer.from([255,216,255,217,255,217]).toString('base64');
  const sent = await friends.update(2,'messages',{friend:id,photo,key:crypto.randomUUID()});
  const image = sent.body.messages.at(-1);
  assert.ok(image.hasPhoto);
  assert.equal((await friends.messagePhoto(3,image.id,true)).toString('base64'),photo);
  assert.equal(await friends.messagePhoto(4,image.id,true),undefined);
  await friends.update(3,'clear-messages',{friend:id});
  assert.equal(await friends.messagePhoto(3,image.id,true),undefined);
});

test('startup check-ins preserve other goals and reject outdated selections', async () => {
  const db = openDatabase(':memory:');
  await db.exec('CREATE TABLE accounts(id INTEGER PRIMARY KEY, tracker TEXT); INSERT INTO accounts(id) VALUES (1)');
  const friends = await createFriends(db);
  const goals = ['walk','stretch'].map(id => ({ id, title:id, start:'2026-12-14', duration:'week', repeat:'daily' }));
  const checks = { stretch:{ 'day:2026-12-14':1 } };
  await friends.savePersonalTracker(1,{ goals, checks });
  const check = (checked,day='2026-12-14') => friends.update(1,'daily-check',{goal:'walk',day,checked});
  assert.equal((await check(true)).status,200);
  assert.equal((await check(true,'2027-01-01')).status,409);
  const read = async () => JSON.parse((await db.prepare('SELECT tracker FROM accounts WHERE id=1').get()).tracker);
  assert.deepEqual((await read()).checks,{ ...checks, walk:{'day:2026-12-14':1} });
  assert.equal((await check(false)).status,200);
  assert.deepEqual((await read()).checks,{ ...checks, walk:{} });
});
