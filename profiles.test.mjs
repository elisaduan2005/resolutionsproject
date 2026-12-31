import test from 'node:test';
import assert from 'node:assert/strict';
import { openDatabase } from './database.mjs';
import { createFriends } from './friends.mjs';

test('profiles count accepted friends in both directions and share friends and medals only with accepted friends and protect private goals', async () => {
  const db = openDatabase(':memory:');
  await db.exec(`
    PRAGMA foreign_keys=ON;
    CREATE TABLE accounts(id INTEGER PRIMARY KEY, tracker TEXT DEFAULT '{"goals":[],"checks":{}}');
    INSERT INTO accounts(id) VALUES (1);
  `);
  const friends = await createFriends(db);
  await db.exec('INSERT INTO accounts(id) VALUES (2)');
  const view = async (id, handle) => (await friends.memberProfile(id, handle, '2026-12-14')).body;
  assert.equal((await view(1)).legacy, 1);
  assert.equal((await view(2)).legacy, 0);
  for (const [id, username] of [[1,'lily'],[2,'mira']]) await friends.update(id,'username',{username});
  const goals = ['visible','private','ended','future'].map(title => ({
    id:title, title, duration:'month', friendsVisible:title !== 'private',
    start:title === 'ended' ? '2026-11-01' : title === 'future' ? '2027-01-01' : '2026-12-01',
  }));
  await db.prepare('UPDATE accounts SET tracker=? WHERE id=2').run(JSON.stringify({ goals, checks:{} }));
  assert.equal((await view(2)).goals.length, 2);
  assert.deepEqual((await view(2)).completed.map(goal => goal.title), ['ended']);
  const {key} = (await view(2)).completed[0];
  await friends.update(1, 'hide-completion', {key, today:'2026-12-14'});
  assert.equal((await view(2)).completed.length, 1);
  await friends.update(2, 'hide-completion', {key, today:'2026-12-14'});
  assert.deepEqual((await view(2)).completed, []);
  assert.deepEqual(await friends.hiddenPersonal(2), [['ended','2026-11-30']]);
  assert.deepEqual((await friends.weeklyShares(2)).body.hiddenPersonal, [['ended','2026-11-30']]);
  assert.deepEqual(await friends.hiddenPersonal(1), []);
  await friends.update(1, 'restore-completion', {key});
  assert.deepEqual((await view(2)).completed, []);
  await friends.update(2, 'restore-completion', {key});
  assert.equal((await view(2)).completed[0].key,key);
  assert.equal(JSON.parse((await db.prepare('SELECT tracker FROM accounts WHERE id=2').get()).tracker).goals.length, 4);
  await friends.update(1, 'follow', {username:'mira', follow:true});
  await friends.update(1, 'request', {username:'mira'});
  assert.equal((await view(2)).friendCount, 0);
  assert.deepEqual((await view(1)).pending, [{id:2, username:'mira', sent:true}]);
  assert.deepEqual((await view(2)).pending, [{id:1, username:'lily', sent:false}]);
  assert.deepEqual((await view(1,'mira')).pending, []);
  assert.equal((await view(2,'lily')).request, 'received');
  assert.equal((await view(1,'mira')).request, 'sent');
  assert.deepEqual((await view(1,'mira')).goals, []);
  await db.prepare('INSERT INTO account_medals(account,medal,detail) VALUES(?,?,?)').run(2,'first-check','Private detail');
  assert.deepEqual((await view(1,'mira')).medals, []);
  assert.deepEqual((await view(1,'mira')).friends, []);
  await friends.update(2, 'request', {username:'lily'});
  assert.deepEqual((await view(2)).pending, []);
  assert.deepEqual((await view(2)).friends, ['lily']);
  assert.deepEqual((await view(1)).friends, ['mira']);
  assert.equal((await view(1,'mira')).friendCount, 1);
  assert.deepEqual((await view(1,'mira')).friends, ['lily']);
  assert.deepEqual((await view(1,'mira')).medals, ['first-check']);
  await db.exec('INSERT INTO accounts(id) VALUES (3)');
  await friends.update(3,'username',{username:'lee'});
  assert.deepEqual((await view(3,'mira')).friends, []);
  assert.deepEqual((await view(3,'mira')).medals, []);
  assert.deepEqual((await view(3,'mira')).goals, []);
  assert.deepEqual((await view(1,'mira')).goals.map(goal => goal.title), ['visible']);
  assert.deepEqual((await view(1,'mira')).completed, []);
  assert.equal((await view(1,'mira')).goals.length, 1);
  assert.equal((await view(1)).friendId,undefined);
  assert.equal((await view(3,'mira')).friendId,undefined);
  const {friendId} = await view(1,'mira');
  assert.equal(friendId,2);
  assert.equal((await friends.update(1,'remove',{id:friendId, keep:true})).status,200);
  assert.equal((await view(1,'mira')).friendId,undefined);
  assert.equal((await view(2,'lily')).canView,false);
  assert.equal((await friends.update(2,'avatar',{avatar:'invalid'})).status,400);
});

test('conversation previews follow edits, deletion, membership and per-account clearing', async () => {
  const db = openDatabase(':memory:');
  await db.exec(`
    CREATE TABLE accounts(id INTEGER PRIMARY KEY, tracker TEXT DEFAULT '{"goals":[],"checks":{}}');
    INSERT INTO accounts(id) VALUES (1),(2),(3);
  `);
  const friends = await createFriends(db);
  await db.exec(`
    INSERT INTO friend_profiles(account,username) VALUES (1,'mia'),(2,'sam'),(3,'lee');
    INSERT INTO friendships VALUES(1,2,1,1),(1,3,1,0);
    UPDATE memberships SET avatar='sample' WHERE account=2;
  `);
  const chats = async id => (await friends.list(id, undefined, true)).body.friends;
  const send = (from,friend,body) => friends.update(from,'messages',{friend,body,key:crypto.randomUUID()});
  const photo = Buffer.from([255,216,255,217,255,217]).toString('base64');
  const sent = await friends.update(1,'messages',{friend:2,photo,key:crypto.randomUUID()});
  const image = sent.body.messages.at(-1);
  assert.ok(image.hasPhoto);
  assert.equal((await chats(2))[0].preview,'Photo');
  assert.equal((await friends.messagePhoto(2,image.id)).toString('base64'),photo);
  assert.equal(await friends.messagePhoto(3,image.id),undefined);
  await friends.update(1,'delete-message',{friend:2,id:image.id});
  assert.equal(await friends.messagePhoto(2,image.id),undefined);
  await send(2,1,'Hello');
  const result = await send(1,2,'Good morning');
  const id = result.body.messages.at(-1).id;
  assert.equal((await chats(1))[0].preview,'You: Good morning');
  assert.equal((await chats(1))[0].hasAvatar,true);
  assert.equal((await chats(2))[0].preview,'Good morning');
  assert.equal((await friends.list(1)).body.friends[0].preview,undefined);
  assert.deepEqual(await chats(3),[]);
  await friends.update(1,'edit-message',{friend:2,id,body:'Edited'});
  assert.equal((await chats(2))[0].preview,'Edited');
  await friends.update(1,'delete-message',{friend:2,id});
  assert.equal((await chats(1))[0].preview,'Hello');
  await friends.update(1,'clear-messages',{friend:2});
  assert.equal((await chats(1))[0].preview,undefined);
  assert.equal((await chats(2))[0].preview,'You: Hello');
});

test('resolution undo restores check-ins once for the correct account and keeps newer goals', async () => {
  const db = openDatabase(':memory:');
  await db.exec(`
    CREATE TABLE accounts(id INTEGER PRIMARY KEY, tracker TEXT DEFAULT '{"goals":[],"checks":{}}');
    INSERT INTO accounts(id) VALUES(1),(2);
  `);
  const friends = await createFriends(db);
  const goal = { id:'walk', title:'Walk', start:'2026-12-14', duration:'week', repeat:'daily' };
  const checks = { walk:{ 'day:2026-12-14':1 } };
  await friends.savePersonalTracker(1,{goals:[goal],checks});
  const {undo} = (await friends.update(1,'delete-resolution',{goal:goal.id})).body;
  await friends.savePersonalTracker(1,{goals:[{...goal,id:'book'}],checks:{}});
  const restore = account => friends.update(account,'restore-resolution',{undo});
  assert.equal((await restore(2)).status,409);
  assert.equal((await restore(1)).status,200);
  assert.equal((await restore(1)).status,409);
  const tracker = JSON.parse((await db.prepare('SELECT tracker FROM accounts WHERE id=1').get()).tracker);
  assert.deepEqual(tracker.checks,checks);
  assert.deepEqual(tracker.goals.map(g=>g.id),['walk','book']);
});

test('invite links preview without adding friends, accept once and expire', async () => {
  const db = openDatabase(':memory:');
  await db.exec("CREATE TABLE accounts(id INTEGER PRIMARY KEY, tracker TEXT DEFAULT '{}'); INSERT INTO accounts(id) VALUES (1),(2)");
  const friends = await createFriends(db);
  await friends.update(1, 'username', {username:'mira'});
  await friends.update(2, 'username', {username:'rose'});
  const { invite } = (await friends.update(1, 'invite', {})).body;
  assert.match(invite, /^[a-f0-9]{48}$/);
  assert.equal((await friends.list(1, invite)).body.invite.own, true);
  const preview = (await friends.list(2, invite)).body;
  assert.equal(preview.invite.username, 'mira');
  assert.equal(preview.friends.length, 0);
  assert.equal((await friends.update(1,'join',{invite})).status,400);
  assert.equal((await friends.update(2,'join',{invite})).body.accepted,true);
  assert.equal((await friends.update(2,'join',{invite})).body.alreadyFriends,true);
  assert.equal((await friends.list(1)).body.friends.length,1);
  await db.exec('UPDATE friend_profiles SET invite_expires=0');
  assert.equal((await friends.list(2, invite)).body.invite.unavailable,true);
  assert.equal((await friends.update(2,'join',{invite})).status,404);
});

test('completed deletion removes check-ins and survives stale saves, with personal undo', async () => {
  const db = openDatabase(':memory:');
  await db.exec('CREATE TABLE accounts(id INTEGER PRIMARY KEY, tracker TEXT); INSERT INTO accounts VALUES(1,NULL),(2,NULL)');
  const friends = await createFriends(db);
  const goal = {id:'run',title:'Run',start:'2026-01-01',duration:'week',repeat:'daily'};
  const tracker = {goals:[goal],checks:{run:{'day:2026-01-02':1}}};
  await friends.savePersonalTracker(1,structuredClone(tracker));
  await friends.savePersonalTracker(2,{goals:[],checks:{}});
  const today = '2026-02-01';
  const [item] = (await friends.memberProfile(1,'',today)).body.completed;
  const data = {key:item.key,today};
  assert.equal((await friends.update(2,'delete-completion',data)).status,409);
  const {undo,shares} = (await friends.update(1,'delete-completion',data)).body;
  assert.deepEqual(shares.removed,['run']);
  await friends.savePersonalTracker(1,structuredClone(tracker));
  const read = async () => JSON.parse((await db.prepare('SELECT tracker FROM accounts WHERE id=1').get()).tracker);
  assert.deepEqual(await read(),{goals:[],checks:{}});
  await friends.update(1,'restore-resolution',{undo});
  assert.deepEqual(await read(),tracker);
});
