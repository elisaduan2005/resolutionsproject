import test from 'node:test';
import assert from 'node:assert/strict';
import { openDatabase } from './database.mjs';
import { createFriends } from './friends.mjs';

test('profiles separate following from friendship and respect private and inactive goals', async () => {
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
  const follow = value => friends.update(1, 'follow', {username:'mira',follow:value});
  await follow(true);
  await follow(true);
  assert.deepEqual((await view(1)).following, ['mira']);
  assert.deepEqual((await view(1,'mira')).followers, ['lily']);
  assert.deepEqual((await view(1,'mira')).goals, []);
  await db.exec('INSERT INTO friendships VALUES(1,2,1,1)');
  assert.deepEqual((await view(1,'mira')).goals.map(goal => goal.title), ['visible']);
  assert.deepEqual((await view(1,'mira')).completed, []);
  await follow(false);
  assert.deepEqual((await view(2)).followers, []);
  assert.equal((await view(1,'mira')).goals.length, 1);
  assert.equal((await friends.update(2,'avatar',{avatar:'invalid'})).status,400);
});
