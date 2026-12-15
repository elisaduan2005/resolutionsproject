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
});
