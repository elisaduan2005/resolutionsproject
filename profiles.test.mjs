import test from 'node:test';
import assert from 'node:assert/strict';
import { openDatabase } from './database.mjs';
import { createFriends } from './friends.mjs';

test('profiles count accepted friends in both directions and protect private goals and friend lists', async () => {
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
  await friends.update(1, 'follow', {username:'mira', follow:true});
  await friends.update(1, 'request', {username:'mira'});
  assert.equal((await view(2)).friendCount, 0);
  assert.deepEqual((await view(1)).pending, [{id:2, username:'mira', sent:true}]);
  assert.deepEqual((await view(2)).pending, [{id:1, username:'lily', sent:false}]);
  assert.deepEqual((await view(1,'mira')).pending, []);
  assert.equal((await view(2,'lily')).request, 'received');
  assert.equal((await view(1,'mira')).request, 'sent');
  assert.deepEqual((await view(1,'mira')).goals, []);
  await friends.update(2, 'request', {username:'lily'});
  assert.deepEqual((await view(2)).pending, []);
  assert.deepEqual((await view(2)).friends, ['lily']);
  assert.deepEqual((await view(1)).friends, ['mira']);
  assert.equal((await view(1,'mira')).friendCount, 1);
  assert.deepEqual((await view(1,'mira')).friends, []);
  assert.deepEqual((await view(1,'mira')).goals.map(goal => goal.title), ['visible']);
  assert.deepEqual((await view(1,'mira')).completed, []);
  assert.equal((await view(1,'mira')).goals.length, 1);
  assert.equal((await friends.update(2,'avatar',{avatar:'invalid'})).status,400);
});
