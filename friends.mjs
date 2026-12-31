import { checkInMedals, medals as medalCatalog } from './public/medals.js';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { containsSlur } from './message-moderation.mjs';
import { addDays, setCheckInCount, checkInCount, dateKey, endDate, parseDate, resolutionStatus, trackerStats, weekFor } from './public/schedule.js';

const username = value => typeof value === 'string' ? value.trim().toLowerCase().replace(/^@/, '') : '';
const validInvite = value => typeof value === 'string' && /^[a-f0-9]{48}$/.test(value);
const resolutionDate = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && dateKey(parseDate(value)) === value;
const categories = new Set(['Personal', 'Health', 'Social', 'Academic', 'Monetary', 'Work']);
const durations = new Set(['week', 'month', 'quarter', 'half', 'year', 'custom']);
const repeats = new Set(['flex', 'daily', 'alternate', 'weekly', 'custom']);
const firstActivityWeek = '2026-11-30';

export async function createFriends(db, { enqueueFriendRequestEmail } = {}) {
  await db.exec(`
    CREATE TABLE IF NOT EXISTS hidden_completions (
      account INTEGER REFERENCES accounts(id) ON DELETE CASCADE,
      item TEXT NOT NULL,
      PRIMARY KEY(account, item)
    );
    CREATE TABLE IF NOT EXISTS friend_profiles (
      account INTEGER PRIMARY KEY REFERENCES accounts(id),
      username TEXT NOT NULL UNIQUE,
      invite TEXT UNIQUE,
      invite_expires INTEGER
    );
    CREATE TABLE IF NOT EXISTS memberships (
      account INTEGER PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
      since INTEGER NOT NULL DEFAULT (unixepoch()),
      legacy INTEGER NOT NULL DEFAULT 0,
      avatar TEXT
    );
    CREATE TRIGGER IF NOT EXISTS record_membership AFTER INSERT ON accounts
    BEGIN
      INSERT INTO memberships(account) VALUES (NEW.id);
    END;
    INSERT OR IGNORE INTO memberships(account,legacy) SELECT id,1 FROM accounts;
    CREATE TABLE IF NOT EXISTS follows (
      follower INTEGER REFERENCES friend_profiles(account) ON DELETE CASCADE,
      followed INTEGER REFERENCES friend_profiles(account) ON DELETE CASCADE,
      PRIMARY KEY(follower,followed), CHECK(follower <> followed)
    );
    CREATE INDEX IF NOT EXISTS follows_target ON follows(followed);
    CREATE TABLE IF NOT EXISTS friendships (
      first_account INTEGER REFERENCES friend_profiles(account),
      second_account INTEGER REFERENCES friend_profiles(account),
      requester INTEGER NOT NULL REFERENCES friend_profiles(account),
      accepted INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (first_account, second_account),
      CHECK (first_account < second_account)
    );
    CREATE INDEX IF NOT EXISTS friendships_second_account ON friendships (second_account);
    CREATE TABLE IF NOT EXISTS resolution_shares (
      owner INTEGER NOT NULL REFERENCES friend_profiles(account),
      recipient INTEGER NOT NULL REFERENCES friend_profiles(account),
      goal TEXT NOT NULL,
      accepted INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (owner, recipient, goal),
      CHECK (owner <> recipient)
    );
    CREATE INDEX IF NOT EXISTS resolution_shares_recipient ON resolution_shares (recipient);
    CREATE TABLE IF NOT EXISTS challenge_check_ins (
      owner INTEGER NOT NULL,
      recipient INTEGER NOT NULL,
      goal TEXT NOT NULL,
      day TEXT NOT NULL,
      PRIMARY KEY (owner, recipient, goal, day),
      FOREIGN KEY (owner, recipient, goal) REFERENCES resolution_shares(owner, recipient, goal) ON DELETE CASCADE
    );
    CREATE TABLE IF NOT EXISTS account_medals (
      account INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
      medal TEXT NOT NULL,
      detail TEXT NOT NULL DEFAULT '',
      celebrated INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (account, medal)
    );
    CREATE TABLE IF NOT EXISTS challenge_medals (
      account INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
      owner INTEGER NOT NULL,
      goal TEXT NOT NULL,
      title TEXT NOT NULL,
      ended TEXT NOT NULL,
      PRIMARY KEY (account, owner, goal)
    );
    CREATE TABLE IF NOT EXISTS personal_resolution_changes (
      account INTEGER NOT NULL REFERENCES accounts(id),
      goal TEXT NOT NULL,
      removed INTEGER NOT NULL,
      PRIMARY KEY (account, goal)
    );
    CREATE TABLE IF NOT EXISTS chat_groups (
      id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS challenge_chats (
      host INTEGER NOT NULL REFERENCES friend_profiles(account) ON DELETE CASCADE,
      goal TEXT NOT NULL,
      room INTEGER NOT NULL UNIQUE REFERENCES chat_groups(id) ON DELETE CASCADE,
      PRIMARY KEY(host,goal)
    );
    CREATE TABLE IF NOT EXISTS chat_members (
      room INTEGER REFERENCES chat_groups(id) ON DELETE CASCADE,
      account INTEGER REFERENCES friend_profiles(account) ON DELETE CASCADE,
      cleared INTEGER NOT NULL DEFAULT 0, seen INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY(room,account)
    );
    CREATE INDEX IF NOT EXISTS chat_members_account ON chat_members(account);
    CREATE TABLE IF NOT EXISTS group_messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT, sender INTEGER REFERENCES friend_profiles(account) ON DELETE CASCADE,
      recipient INTEGER REFERENCES chat_groups(id) ON DELETE CASCADE, client_key TEXT NOT NULL,
      body TEXT NOT NULL, sent_at INTEGER NOT NULL, edited INTEGER NOT NULL DEFAULT 0,
      UNIQUE(sender,client_key)
    );
    CREATE INDEX IF NOT EXISTS group_thread ON group_messages(recipient,id);
    CREATE TRIGGER IF NOT EXISTS empty_chat AFTER DELETE ON chat_members
      WHEN NOT EXISTS (SELECT 1 FROM chat_members WHERE room=OLD.room)
      BEGIN DELETE FROM chat_groups WHERE id=OLD.room; END;
    CREATE TABLE IF NOT EXISTS friend_messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      sender INTEGER NOT NULL REFERENCES friend_profiles(account),
      recipient INTEGER NOT NULL REFERENCES friend_profiles(account),
      client_key TEXT NOT NULL,
      body TEXT NOT NULL,
      sent_at INTEGER NOT NULL,
      edited INTEGER NOT NULL DEFAULT 0,
      UNIQUE (sender, client_key),
      CHECK (sender <> recipient)
    );
    CREATE INDEX IF NOT EXISTS friend_messages_thread ON friend_messages (sender, recipient, id);
    CREATE TABLE IF NOT EXISTS friend_message_reads (
      recipient INTEGER NOT NULL REFERENCES friend_profiles(account),
      sender INTEGER NOT NULL REFERENCES friend_profiles(account),
      through_id INTEGER NOT NULL,
      cleared_through INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (recipient, sender)
    );
    CREATE INDEX IF NOT EXISTS friend_messages_inbox ON friend_messages (recipient, sender, id);
    CREATE INDEX IF NOT EXISTS friend_messages_rate ON friend_messages (sender, sent_at);
    CREATE TABLE IF NOT EXISTS resolution_kudos (
      owner INTEGER NOT NULL REFERENCES accounts(id),
      goal TEXT NOT NULL,
      week TEXT NOT NULL,
      sender INTEGER NOT NULL REFERENCES accounts(id),
      PRIMARY KEY (owner, goal, week, sender),
      CHECK (owner <> sender)
    );
    CREATE INDEX IF NOT EXISTS resolution_kudos_sender ON resolution_kudos (sender, owner);
    CREATE TABLE IF NOT EXISTS challenge_kudos (
      host INTEGER NOT NULL,
      recipient INTEGER NOT NULL,
      goal TEXT NOT NULL,
      week TEXT NOT NULL,
      sender INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
      PRIMARY KEY (host, recipient, goal, week, sender),
      FOREIGN KEY (host, recipient, goal) REFERENCES resolution_shares(owner, recipient, goal) ON DELETE CASCADE,
      CHECK (recipient <> sender)
    );
    CREATE INDEX IF NOT EXISTS challenge_kudos_sender ON challenge_kudos (sender, recipient);
    CREATE INDEX IF NOT EXISTS challenge_kudos_recipient ON challenge_kudos (recipient);
    CREATE TRIGGER IF NOT EXISTS remove_deleted_resolution_kudos
    AFTER UPDATE OF tracker ON accounts
    BEGIN
      DELETE FROM resolution_kudos WHERE owner = NEW.id AND NOT EXISTS (
        SELECT 1 FROM json_each(NEW.tracker, '$.goals') AS item
        WHERE CASE WHEN item.type = 'object' THEN json_extract(item.value, '$.id') END = resolution_kudos.goal
      );
    END;
    CREATE TRIGGER IF NOT EXISTS remove_deleted_resolution_shares
    AFTER UPDATE OF tracker ON accounts
    BEGIN
      DELETE FROM resolution_shares WHERE owner = NEW.id AND NOT EXISTS (
        SELECT 1 FROM json_each(NEW.tracker, '$.goals') AS item
        WHERE CASE WHEN item.type = 'object' THEN json_extract(item.value, '$.id') END = resolution_shares.goal
      );
    END;
  `);
  for (const table of ['friend_messages', 'group_messages']) {
    if (!(await db.prepare(`PRAGMA table_info(${table})`).all()).some(column => column.name === 'photo')) {
      await db.exec(`ALTER TABLE ${table} ADD COLUMN photo TEXT`);
    }
  }
  if (!(await db.prepare('PRAGMA table_info(group_messages)').all()).some(column => column.name === 'event')) {
    await db.exec('ALTER TABLE group_messages ADD COLUMN event TEXT');
  }
  if (!(await db.prepare('PRAGMA table_info(chat_groups)').all()).some(column => column.name === 'creator')) {
    await db.exec('ALTER TABLE chat_groups ADD COLUMN creator INTEGER REFERENCES accounts(id) ON DELETE SET NULL');
  }
  if (!(await db.prepare('PRAGMA table_info(resolution_shares)').all()).some(column => column.name === 'accepted')) {
    await db.exec('ALTER TABLE resolution_shares ADD COLUMN accepted INTEGER NOT NULL DEFAULT 0');
  }
  if (!(await db.prepare('PRAGMA table_info(friend_message_reads)').all()).some(column => column.name === 'cleared_through')) {
    await db.exec('ALTER TABLE friend_message_reads ADD COLUMN cleared_through INTEGER NOT NULL DEFAULT 0');
  }

  if (!(await db.prepare('PRAGMA table_info(friend_messages)').all()).some(column => column.name === 'edited')) {
    await db.exec('ALTER TABLE friend_messages ADD COLUMN edited INTEGER NOT NULL DEFAULT 0');
  }

  const profile = db.prepare('SELECT username FROM friend_profiles WHERE account = ?');
  const byUsername = db.prepare('SELECT account FROM friend_profiles WHERE username = ?');
  const byInvite = db.prepare('SELECT account, username FROM friend_profiles WHERE invite = ? AND invite_expires > ?');
  const relationship = db.prepare('SELECT requester, accepted FROM friendships WHERE first_account = ? AND second_account = ?');
  const saveRelationship = db.prepare(`
    INSERT INTO friendships (first_account, second_account, requester, accepted) VALUES (?, ?, ?, ?)
    ON CONFLICT (first_account, second_account) DO UPDATE SET accepted = excluded.accepted
  `);
  const error = (status, message) => ({ status, body: { error: message } });
  const ok = body => ({ status: 200, body });
  const pair = (account, other) => [Math.min(account, other), Math.max(account, other)];
  const inviteOwner = async token => validInvite(token) ? byInvite.get(token, Date.now()) : undefined;
  const canShare = async (account, other) => Number.isSafeInteger(other) && other > 0 && account !== other &&
    (await relationship.get(...pair(account, other)))?.accepted === 1;
  const getTracker = db.prepare('SELECT tracker FROM accounts WHERE id = ?');
  const shares = db.prepare('SELECT goal, accepted FROM resolution_shares WHERE owner = ? AND recipient = ?');
  const removeShare = db.prepare('DELETE FROM resolution_shares WHERE owner = ? AND recipient = ? AND goal = ?');
  const addShare = db.prepare(`
    INSERT INTO resolution_shares (owner, recipient, goal) VALUES (?, ?, ?)
    ON CONFLICT (owner, recipient, goal) DO NOTHING
  `);
  const outgoingShares = db.prepare(`
    SELECT s.goal, s.accepted, s.recipient, p.username FROM resolution_shares s
    JOIN friend_profiles p ON p.account = s.recipient
    JOIN friendships f ON f.first_account = min(s.owner, s.recipient) AND f.second_account = max(s.owner, s.recipient)
    WHERE s.owner = ? AND f.accepted = 1 ORDER BY p.username
  `);
  const incomingShares = db.prepare(`
    SELECT s.owner, s.goal, s.accepted, p.username FROM resolution_shares s
    JOIN friend_profiles p ON p.account = s.owner
    JOIN friendships f ON f.first_account = min(s.owner, s.recipient) AND f.second_account = max(s.owner, s.recipient)
    WHERE s.recipient = ? AND f.accepted = 1 AND (? = 0 OR s.accepted = 0)
    ORDER BY p.username, s.goal
  `);

  // Negative conversation IDs identify groups. Database keys stay positive.
  const member = db.prepare('SELECT cleared FROM chat_members WHERE room = ? AND account = ?');
  const canChat = (account, id) => Number.isSafeInteger(id) && id < 0
    ? member.get(-id, account) : canShare(account, id);

  async function createGroup(account, data) {
    const name = typeof data.name === 'string' ? data.name.trim() : '';
    const ids = Array.isArray(data.members) ? [...new Set(data.members)] : [];
    if (!name || name.length > 60 || containsSlur(name)) return error(400, 'Choose a different group name.');
    if (ids.length < 2 || ids.length > 30) return error(400, 'Choose 2–30 friends.');
    for (const id of ids) {
      if (!await canShare(account, id)) return error(403, 'Only accepted friends can be added.');
    }
    return ok({ id: await insertGroup(account, name, [account, ...ids]) });
  }

  async function insertGroup(account, name, members) {
    const { id } = await db.prepare('INSERT INTO chat_groups(name,creator) VALUES (?,?) RETURNING id').get(name,account);
    for (const person of members) {
      await db.prepare('INSERT INTO chat_members(room,account) VALUES (?,?)').run(id, person);
    }
    return -id;
  }

  // A preview only reads membership. The first send and room creation share one transaction.
  async function challengeChat(account, { owner = account, goal, preview, audience, body, key }) {
    if (!Number.isSafeInteger(owner) || owner <= 0 || typeof goal !== 'string') return error(400, 'Choose a challenge.');
    const participants = await challengeGroupMembers(owner, goal);
    const ids = [owner, ...participants.map(row => row.recipient)].sort((a,b) => a - b);
    if (ids.length < 2 || !ids.includes(account)) return error(403, 'This group is no longer available.');
    const challenge = visibleTracker(await trackerFor(owner)).goals.find(item => item?.id === goal);
    if (!challenge) return error(404, 'This challenge is no longer available.');
    const users = await db.prepare(`
      SELECT account, username FROM friend_profiles WHERE account IN (SELECT value FROM json_each(?)) ORDER BY account
    `).all(JSON.stringify(ids));
    const fingerprint = createHash('sha256').update(JSON.stringify(users)).digest('hex');
    // Never deliver to a stale roster or expose earlier messages to someone new.
    const linked = await db.prepare('SELECT room FROM challenge_chats WHERE host=? AND goal=?').get(owner, goal);
    const members = linked && await db.prepare('SELECT account FROM chat_members WHERE room=? ORDER BY account').all(linked.room);
    const existing = members && members.length === ids.length && members.every((row, i) => row.account === ids[i]);
    if (preview === true) {
      return ok({ id: existing ? -linked.room : null, audience: fingerprint,
        recipients: users.filter(user => user.account !== account).map(user => user.username) });
    }
    if (audience !== fingerprint) return error(409, 'Participants changed. Reopen the group to review who will receive your message.');
    if (typeof key !== 'string' || typeof body !== 'string' || !body.trim()) return error(400, 'Enter a message.');
    if (!existing) {
      const prior = await db.prepare('SELECT 1 FROM group_messages WHERE sender=? AND client_key=?').get(account, key);
      if (prior) return error(409, 'This message was already sent.');
    }
    const name = containsSlur(challenge.title) ? 'Challenge chat' : Array.from(challenge.title).slice(0, 60).join('');
    const friend = existing ? -linked.room : await insertGroup(account, name, ids);
    const result = await sendMessage(account, { friend, body, key });
    if (result.status !== 200) {
      if (!existing) await db.prepare('DELETE FROM chat_groups WHERE id=?').run(-friend);
      return result;
    }
    if (!existing) await db.prepare(`
      INSERT INTO challenge_chats(host,goal,room) VALUES(?,?,?)
      ON CONFLICT(host,goal) DO UPDATE SET room=excluded.room
    `).run(owner, goal, -friend);
    return ok({ id: friend });
  }

  async function groupsFor(account) {
    const rows = await db.prepare(`
      SELECT -g.id AS id, g.name, g.creator=mine.account AS isCreator, group_concat(p.username, ', ') AS members,
        EXISTS(SELECT 1 FROM group_messages m WHERE m.recipient=g.id AND m.sender<>mine.account
          AND m.id>mine.seen AND (m.body<>'' OR m.photo IS NOT NULL)) AS unread
      FROM chat_members mine JOIN chat_groups g ON g.id=mine.room
      JOIN chat_members other ON other.room=g.id JOIN friend_profiles p ON p.account=other.account
      WHERE mine.account=? GROUP BY g.id ORDER BY g.name
    `).all(account);
    return rows;
  }

  async function messages(account, other, before) {
    if (!await canChat(account, other)) return error(404, 'Conversation unavailable.');
    if (before !== undefined && (!Number.isSafeInteger(before) || before <= 0)) return error(400, 'Invalid message cursor.');
    if (other < 0) {
      const { cleared } = await member.get(-other, account);
      const rows = await db.prepare(`
        SELECT m.id, m.sender = ? AS own, p.username, body, sent_at AS sentAt, edited, photo IS NOT NULL AS hasPhoto, m.event
        FROM group_messages m JOIN friend_profiles p ON p.account=m.sender
        WHERE recipient=? AND m.id>? AND m.id<? AND (body<>'' OR photo IS NOT NULL)
        ORDER BY m.id DESC LIMIT 51
      `).all(account, -other, cleared, before ?? Number.MAX_SAFE_INTEGER);
      return ok({ messages: rows.slice(0, 50).reverse(), hasEarlier: rows.length > 50, clearedThrough: cleared });
    }
    const history = await db.prepare('SELECT cleared_through FROM friend_message_reads WHERE recipient = ? AND sender = ?')
      .get(account, other);
    const clearedThrough = history?.cleared_through ?? 0;
    const rows = await db.prepare(`
      SELECT id, sender = ? AS own, body, sent_at AS sentAt, edited, photo IS NOT NULL AS hasPhoto
      FROM friend_messages
      WHERE ((sender = ? AND recipient = ?) OR (sender = ? AND recipient = ?)) AND id > ? AND id < ? AND (body<>'' OR photo IS NOT NULL)
      ORDER BY id DESC LIMIT 51
    `).all(account, account, other, other, account, clearedThrough, before ?? Number.MAX_SAFE_INTEGER);
    return ok({ messages: rows.slice(0, 50).reverse(), hasEarlier: rows.length > 50, clearedThrough });
  }

  async function clearMessages(account, { friend }) {
    if (Number.isSafeInteger(friend) && friend < 0 && await member.get(-friend, account)) {
      const { last } = await db.prepare('SELECT coalesce(max(id),0) AS last FROM group_messages WHERE recipient=?').get(-friend);
      await db.prepare('UPDATE chat_members SET cleared=?, seen=? WHERE room=? AND account=?').run(last,last,-friend,account);
      return messages(account, friend);
    }
    if (!await canShare(account, friend)) return error(404, 'Choose an accepted friend.');
    const { through } = await db.prepare(`
      SELECT coalesce(max(id), 0) AS through FROM friend_messages
      WHERE (sender = ? AND recipient = ?) OR (sender = ? AND recipient = ?)
    `).get(account, friend, friend, account);
    await db.prepare(`
      INSERT INTO friend_message_reads (recipient, sender, through_id, cleared_through) VALUES (?, ?, ?, ?)
      ON CONFLICT (recipient, sender) DO UPDATE SET
        through_id = max(through_id, excluded.through_id),
        cleared_through = max(cleared_through, excluded.cleared_through)
    `).run(account, friend, through, through);
    return messages(account, friend);
  }

  const unreadMessages = db.prepare(`
    SELECT max(m.id) AS id, m.sender AS sender, p.username
    FROM friend_messages AS m
    JOIN friendships AS f ON f.first_account = min(m.sender, m.recipient)
      AND f.second_account = max(m.sender, m.recipient) AND f.accepted = 1
    JOIN friend_profiles AS p ON p.account = m.sender
    LEFT JOIN friend_message_reads AS r ON r.recipient = m.recipient AND r.sender = m.sender
    WHERE m.recipient = ? AND (m.body<>'' OR m.photo IS NOT NULL) AND m.id > coalesce(r.through_id, 0)
    GROUP BY m.sender, p.username ORDER BY id DESC
  `);

  async function unread(account, week) {
    const messages = await unreadMessages.all(account);
    const groups = await db.prepare(`
      SELECT max(m.id) AS id, -g.id AS sender, g.name AS groupName
      FROM chat_members c JOIN chat_groups g ON g.id=c.room JOIN group_messages m ON m.recipient=c.room
      WHERE c.account=? AND m.sender<>c.account AND m.id>c.seen AND (m.body<>'' OR m.photo IS NOT NULL)
      GROUP BY g.id
    `).all(account);
    messages.push(...groups);
    const requests = await db.prepare(`
      SELECT p.account AS sender, p.username FROM friendships AS f
      JOIN friend_profiles AS p ON p.account = f.requester
      WHERE (f.first_account = ? OR f.second_account = ?) AND f.accepted = 0 AND f.requester <> ?
    `).all(account, account, account);
    const { pending: resolutions } = await resolutionInvites(account, true);
    const kudos = week && validWeek(week) ? await receivedKudosSenders.all(account, week, account, week) : [];
    return ok({ unread: Boolean(messages.length), messages, requests, resolutions, kudos, week });
  }

  async function markMessagesRead(account, { friend, through }) {
    if (Number.isSafeInteger(friend) && friend < 0 && Number.isSafeInteger(through)) {
      await db.prepare(`UPDATE chat_members SET seen=max(seen,?) WHERE room=? AND account=?
        AND EXISTS(SELECT 1 FROM group_messages WHERE recipient=? AND id=?)`).run(through,-friend,account,-friend,through);
      return ok({});
    }
    if (!await canShare(account, friend)) return error(404, 'Choose an accepted friend.');
    if (!Number.isSafeInteger(through) || through <= 0 ||
        !await db.prepare('SELECT 1 FROM friend_messages WHERE id = ? AND sender = ? AND recipient = ?').get(through, friend, account)) {
      return error(400, 'Choose a message from this conversation.');
    }
    await db.prepare(`
      INSERT INTO friend_message_reads (recipient, sender, through_id) VALUES (?, ?, ?)
      ON CONFLICT (recipient, sender) DO UPDATE SET through_id = max(through_id, excluded.through_id)
    `).run(account, friend, through);
    return ok({});
  }

  function validPhoto(photo) {
    if (typeof photo !== 'string' || photo.length > 230_000 ||
        !/^[A-Za-z0-9+/]+={0,2}$/.test(photo) || photo.length % 4 !== 0) return false;
    const bytes = Buffer.from(photo, 'base64');
    return bytes.length >= 5 && bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255 &&
      bytes.at(-2) === 255 && bytes.at(-1) === 217;
  }

  async function sendMessage(account, data) {
    const { friend, key, photo = null } = data;
    const body = typeof data.body === 'string' ? data.body.trim() : '';
    if (!await canChat(account, friend)) return error(404, 'Conversation unavailable.');
    const table = friend < 0 ? 'group_messages' : 'friend_messages';
    const recipient = Math.abs(friend);
    if ((!body && photo === null) || body.length > 1000 || typeof key !== 'string' || !/^[a-f0-9-]{36}$/.test(key)) {
      return error(400, 'Enter a message of 1–1,000 characters.');
    }
    if (photo !== null && !validPhoto(photo)) return error(400, 'Choose a valid, smaller photo.');
    const existing = await db.prepare(`SELECT recipient, body, photo FROM ${table} WHERE sender = ? AND client_key = ?`).get(account, key);
    if (existing) {
      if (existing.recipient !== recipient || existing.body !== body || existing.photo !== photo) return error(409, 'This message was already sent.');
      return messages(account, friend);
    }
    if (containsSlur(body)) {
      return {
        status: 422,
        body: { code: 'message_flagged', error: 'Message flagged for a slur. Edit it before sending.' },
      };
    }
    const now = Date.now();
    if ((await db.prepare(`SELECT count(*) AS count FROM ${table} WHERE sender = ? AND sent_at > ?`).get(account, now - 60_000)).count >= 30) {
      return error(429, 'Too many messages. Try again in a minute.');
    }
    await db.prepare(`INSERT INTO ${table} (sender, recipient, client_key, body, sent_at, photo) VALUES (?, ?, ?, ?, ?, ?)`)
      .run(account, recipient, key, body, now, photo);
    return messages(account, friend);
  }

  async function messagePhoto(account, id, group) {
    if (group) {
      const row = await db.prepare(`SELECT photo FROM group_messages m JOIN chat_members c ON c.room=m.recipient
        WHERE m.id=? AND c.account=? AND m.id>c.cleared`).get(id,account);
      return row?.photo ? Buffer.from(row.photo,'base64') : undefined;
    }
    if (!Number.isSafeInteger(id) || id <= 0) return;
    const row = await db.prepare(`
      SELECT m.photo, CASE WHEN m.sender = ? THEN m.recipient ELSE m.sender END AS friend
      FROM friend_messages m
      WHERE m.id = ? AND m.photo IS NOT NULL AND (m.sender = ? OR m.recipient = ?)
    `).get(account, id, account, account);
    if (!row || !await canShare(account, row.friend)) return;
    const history = await db.prepare('SELECT cleared_through FROM friend_message_reads WHERE recipient = ? AND sender = ?')
      .get(account, row.friend);
    if (id > (history?.cleared_through ?? 0)) return Buffer.from(row.photo, 'base64');
  }

  async function changeMessage(account, { friend, id, body }, deleting) {
    if (!await canChat(account, friend)) return error(404, 'Conversation unavailable.');
    const table = friend < 0 ? 'group_messages' : 'friend_messages';
    const recipient = Math.abs(friend);
    if (!Number.isSafeInteger(id) || id <= 0) return error(400, 'Choose a message.');
    const replacement = typeof body === 'string' ? body.trim() : '';
    const message = await db.prepare(`
      SELECT photo IS NOT NULL AS hasPhoto FROM ${table}
      WHERE ${friend < 0 ? 'event IS NULL AND' : ''} id = ? AND sender = ? AND recipient = ? AND (body<>'' OR photo IS NOT NULL)
    `).get(id, account, recipient);
    if (!message) return error(404, 'This sent message is no longer available.');
    if (!deleting && ((!replacement && !message.hasPhoto) || replacement.length > 1000)) {
      return error(400, 'Enter a message of 1–1,000 characters.');
    }
    if (!deleting && containsSlur(replacement)) {
      return { status: 422, body: { code: 'message_flagged', error: 'Message flagged for a slur. Edit it before saving.' } };
    }
    const changed = await db.prepare(`
      UPDATE ${table} SET body = ?, edited = 1, photo = CASE WHEN ? THEN NULL ELSE photo END
      WHERE id = ? AND sender = ? AND recipient = ? AND (body<>'' OR photo IS NOT NULL)
    `).run(deleting ? '' : replacement, Number(deleting), id, account, recipient);
    if (!changed.changes) return error(404, 'This sent message is no longer available.');
    return ok({ id, body: deleting ? '' : replacement, edited: 1 });
  }

  async function trackerFor(account) {
    return JSON.parse((await getTracker.get(account)).tracker);
  }

  function resolutions({ goals }) {
    return goals.filter(goal => typeof goal?.id === 'string' && typeof goal.title === 'string').map(goal => {
      const date = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : '';
      const start = date(goal.start);
      const calculatedEnd = start ? date(endDate(goal)) : '';
      return {
        id: goal.id,
        title: goal.title,
        category: typeof goal.category === 'string' ? goal.category : '',
        start,
        end: calculatedEnd >= start ? calculatedEnd : '',
        duration: durations.has(goal.duration) ? goal.duration : 'custom',
        repeat: repeats.has(goal.repeat) ? goal.repeat : 'flex',
        weekday: /^[0-6]$/.test(goal.weekday) ? String(goal.weekday) : '1',
        interval: Number.isInteger(Number(goal.interval)) && Number(goal.interval) >= 1 && Number(goal.interval) <= 365 ? Number(goal.interval) : 1,
        unit: goal.unit === 'weeks' ? 'weeks' : 'days',
      };
    });
  }

  const visibleTracker = tracker => ({
    goals: tracker.goals.filter(goal => goal?.friendsVisible !== false),
    checks: tracker.checks,
  });

  const validWeek = week => resolutionDate(week) && parseDate(week).getDay() === 1;
  const kudosCounts = db.prepare(`
    SELECT goal, sum(week = ?) AS kudos, max(week = ? AND sender = ?) AS liked, min(week) AS earliest_kudos
    FROM resolution_kudos WHERE owner = ? GROUP BY goal
  `);
  const challengeKudosCounts = db.prepare(`
    SELECT host, goal, sum(week = ?) AS kudos, max(week = ? AND sender = ?) AS liked, min(week) AS earliest_kudos
    FROM challenge_kudos WHERE recipient = ? GROUP BY host, goal
  `);

  const hasCheckIn = (checks, day) => checkInCount(checks, day, dateKey(weekFor(parseDate(day))));

  async function activityGoals(viewer, owner, week, day, today) {
    const start = parseDate(week);
    const end = addDays(start, 6);
    const tracker = visibleTracker(await trackerFor(owner));
    const reactions = new Map((await kudosCounts.all(week, week, viewer, owner)).map(row => [row.goal, row]));
    const joinedReactions = await challengeKudosCounts.all(week, week, viewer, owner);
    const joined = (await resolutionInvites(owner, false, false)).received;
    const own = tracker.goals.filter(goal => typeof goal?.id === 'string' && typeof goal.title === 'string').map(goal => ({
      goal, checks: tracker.checks[goal.id], reaction: reactions.get(goal.id),
    }));
    const challenges = joined.map(({ goal, checks, owner: host }) => ({
      goal, checks, host, reaction: joinedReactions.find(row => row.goal === goal.id && row.host === host),
    }));
    const goals = [...own, ...challenges].map(({ goal, checks, host, reaction }) => {
      const { planned, done, logged } = trackerStats({ goals: [goal], checks: { [goal.id]: checks } }, start, end);
      const state = day ? resolutionStatus(parseDate(day), goal, checks, today) : undefined;
      return { id: goal.id, host, start: goal.start, title: goal.title, state, planned, done, logged, kudos: reaction?.kudos ?? 0,
        liked: Boolean(reaction?.liked), earliestKudos: reaction?.earliest_kudos };
    });
    const received = goals.filter(goal => goal.kudos);
    if (received.length) {
      const senders = new Map();
      for (const { host, goal, username } of await receivedKudosSenders.all(owner, week, owner, week)) {
        const key = JSON.stringify([host, goal]);
        if (!senders.has(key)) senders.set(key, []);
        senders.get(key).push(username);
      }
      for (const goal of received) {
        goal.kudosSenders = senders.get(JSON.stringify([goal.host ?? null, goal.id])) ?? [];
      }
    }
    return goals;
  }

  const receivedKudosSenders = db.prepare(`
    SELECT reaction.host, reaction.goal, reaction.sender, p.username
    FROM (
      SELECT NULL AS host, goal, sender FROM resolution_kudos WHERE owner = ? AND week = ?
      UNION ALL
      SELECT host, goal, sender FROM challenge_kudos WHERE recipient = ? AND week = ?
    ) reaction
    JOIN friend_profiles p ON p.account = reaction.sender
    ORDER BY p.username
  `);

  async function activity(account, week, day, today) {
    if (day && (!resolutionDate(day) || !resolutionDate(today) || dateKey(weekFor(parseDate(day))) !== week)) {
      return error(400, 'Choose a valid day.');
    }
    if (!validWeek(week)) return error(400, 'Choose a valid week.');
    const { body } = await list(account);
    const pictures = await db.prepare(`
      SELECT account FROM memberships WHERE avatar IS NOT NULL AND (account = ? OR account IN (
        SELECT CASE WHEN first_account = ? THEN second_account ELSE first_account END
        FROM friendships WHERE accepted AND (first_account = ? OR second_account = ?)
      ))
    `).all(account, account, account, account);
    const avatars = new Set(pictures.map(row => row.account));
    const activity = [];
    for (const { id, username } of body.friends) {
      activity.push({ id, username, hasAvatar: avatars.has(id), goals: await activityGoals(account, id, week, day, today) });
    }
    const own = await activityGoals(account, account, week);
    const received = own.filter(goal => goal.kudos);
    const starts = [...activity.flatMap(friend => friend.goals).flatMap(goal => [goal.start, goal.earliestKudos]),
      ...own.map(goal => goal.earliestKudos)].filter(resolutionDate);
    const earliest = starts.reduce((first, day) => day < first ? day : first, week < firstActivityWeek ? week : firstActivityWeek);
    const ownLogged = own.reduce((sum, goal) => sum + goal.logged, 0);
    return ok({ activity, received, ownLogged, self: { username: body.username, hasAvatar: avatars.has(account) }, earliest: dateKey(weekFor(parseDate(earliest))) });
  }

  async function setKudos(account, { friend, goal, week, day, liked, host }) {
    if (!validWeek(week) || typeof goal !== 'string' || liked !== true ||
        (host !== undefined && (!Number.isSafeInteger(host) || host <= 0))) {
      return error(400, 'Choose a resolution and week.');
    }
    const source = host ?? friend;
    if (!await canShare(account, friend) ||
        (host !== undefined && (!await canShare(host, friend) ||
          !(await shares.all(host, friend)).some(row => row.goal === goal && row.accepted))) ||
        !visibleTracker(await trackerFor(source)).goals.some(item => item?.id === goal && typeof item.title === 'string')) {
      return error(404, 'This resolution is no longer visible.');
    }
    if (!resolutionDate(day) || dateKey(weekFor(parseDate(day))) !== week) {
      return error(400, 'Choose a day in this week.');
    }
    const goals = await activityGoals(account, friend, week, day, day);
    if (!goals.some(item => item.id === goal && item.host === host && item.state === 'done')) {
      return error(400, 'Kudos are available after a check-in.');
    }
    if (host !== undefined) {
      await db.prepare('INSERT INTO challenge_kudos VALUES (?, ?, ?, ?, ?) ON CONFLICT DO NOTHING')
        .run(host, friend, goal, week, account);
      const { kudos } = await db.prepare('SELECT count(*) AS kudos FROM challenge_kudos WHERE host = ? AND recipient = ? AND goal = ? AND week = ?')
        .get(host, friend, goal, week);
      return ok({ kudos, liked });
    }
    await db.prepare('INSERT INTO resolution_kudos (owner, goal, week, sender) VALUES (?, ?, ?, ?) ON CONFLICT DO NOTHING')
      .run(friend, goal, week, account);
    const { kudos } = await db.prepare('SELECT count(*) AS kudos FROM resolution_kudos WHERE owner = ? AND goal = ? AND week = ?')
      .get(friend, goal, week);
    return ok({ kudos, liked });
  }

  async function sharedResolutions(account, other, week) {
    if (!await canShare(account, other)) return error(404, 'Choose an accepted friend.');
    const outgoing = await shares.all(account, other);
    const received = new Set((await shares.all(other, account)).filter(row => row.accepted).map(row => row.goal));
    const ownTracker = await trackerFor(account);
    const friendTracker = received.size ? visibleTracker(await trackerFor(other)) : { goals: [] };
    let progress;
    if (week != null) {
      if (!resolutionDate(week) || parseDate(week).getDay() !== 1) return error(400, 'Choose a valid week.');
      const start = parseDate(week);
      const end = addDays(start, 6);
      const accepted = new Set(outgoing.filter(row => row.accepted).map(row => row.goal));
      const summarize = (tracker, selected) => {
        const { planned, done, logged } = trackerStats({
          goals: tracker.goals.filter(goal => selected.has(goal?.id)),
          checks: tracker.checks,
        }, start, end);
        return { planned, done, logged };
      };
      progress = {
        own: summarize(ownTracker, accepted),
        friend: summarize(friendTracker, received),
      };
    }
    return ok({
      progress,
      own: resolutions(ownTracker),
      shared: outgoing.map(row => row.goal),
      pending: outgoing.filter(row => !row.accepted).map(row => row.goal),
      received: resolutions(friendTracker).filter(goal => received.has(goal.id)),
    });
  }

  async function resolutionInvites(account, pendingOnly = false, includePeers = true) {
    const received = [];
    const pending = [];
    const goalsByOwner = new Map();
    const checksByOwner = new Map();
    for (const row of await incomingShares.all(account, Number(pendingOnly))) {
      if (!goalsByOwner.has(row.owner)) {
        const tracker = visibleTracker(await trackerFor(row.owner));
        goalsByOwner.set(row.owner, new Map(resolutions(tracker).map(goal => [goal.id, goal])));
        checksByOwner.set(row.owner, tracker.checks);
      }
      const goal = goalsByOwner.get(row.owner).get(row.goal);
      if (!goal) continue;
      if (row.accepted) {
        const group = includePeers ? await challengeGroup(row.owner, goal.id, account) : {};
        received.push({ owner: row.owner, username: row.username, goal,
          checks: await challengeChecks(row.owner, account, goal.id), hostChecks: checksByOwner.get(row.owner)?.[goal.id] || {}, ...group });
      } else pending.push({ owner: row.owner, username: row.username, id: goal.id, title: goal.title });
    }
    return { received, pending };
  }

  async function challengeMedals(account, { timeZone, meeting }) {
    let today;
    try {
      if (typeof timeZone !== 'string' || timeZone.length > 100) throw new Error();
      const parts = new Intl.DateTimeFormat('en-US', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' })
        .formatToParts(new Date());
      const date = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
      today = date.year + '-' + date.month + '-' + date.day;
    } catch {
      return error(400, 'Choose a valid time zone.');
    }
    const tracker = await trackerFor(account);
    const outgoing = await outgoingShares.all(account);
    const shared = new Set(outgoing.filter(share => share.accepted).map(share => share.goal));
    const hosted = tracker.goals.filter(goal => shared.has(goal?.id))
      .map(goal => ({ owner: account, goal, checks: tracker.checks[goal.id] }));
    const { received } = await resolutionInvites(account, false, false);
    const challengeAwards = db.prepare('SELECT owner, goal, title, ended FROM challenge_medals WHERE account = ? ORDER BY ended DESC, title');
    const earned = new Set((await challengeAwards.all(account)).map(row => JSON.stringify([row.owner, row.goal])));
    const award = db.prepare(`
      INSERT INTO challenge_medals (account, owner, goal, title, ended) VALUES (?, ?, ?, ?, ?)
      ON CONFLICT (account, owner, goal) DO NOTHING
    `);
    const event = db.prepare('INSERT INTO account_medals (account, medal, detail) VALUES (?, ?, ?) ON CONFLICT DO NOTHING');
    if (meeting !== undefined) {
      const { owner = account, goal, day } = meeting || {};
      if (!Number.isSafeInteger(owner) || !resolutionDate(day)) return error(400, 'Choose a shared check-in.');
      const challenge = [...hosted, ...received].find(entry => entry.owner === owner && entry.goal.id === goal);
      if (!challenge || !hasCheckIn(challenge.checks, day) || day > today ||
          !(await challengeGroupMembers(owner, goal)).length) return error(409, 'Check off a day in a joined group challenge first.');
      await event.run(account, 'group-check', challenge.goal.title);
    }
    const progressMedals = checkInMedals([
      ...tracker.goals.filter(Boolean).map(goal => ({ goal, checks: tracker.checks[goal.id] })), ...received,
    ], today);
    if (shared.size) progressMedals.add('host');
    const kudos = await db.prepare(`
      SELECT count(*) AS total FROM (
        SELECT owner AS friend FROM resolution_kudos WHERE sender = ?
        UNION SELECT recipient AS friend FROM challenge_kudos WHERE sender = ?
      )
    `).get(account, account);
    if (kudos.total >= 5) progressMedals.add('kudos');
    for (const { owner, goal, checks } of [...hosted, ...received]) {
      if (!resolutionDate(goal.start)) continue;
      const end = endDate(goal);
      if (!resolutionDate(end) || end >= today || end < goal.start) continue;
      const { done, planned } = trackerStats({ goals: [goal], checks: { [goal.id]: checks } },
        parseDate(goal.start), parseDate(end));
      const alreadyEarned = earned.has(JSON.stringify([owner, goal.id]));
      if (!alreadyEarned && planned > 0 && done === planned) await award.run(account, owner, goal.id, goal.title, end);
      if (!alreadyEarned && (!planned || done !== planned)) continue;
      const members = await challengeGroupMembers(owner, goal.id);
      if (!members.length) continue;
      progressMedals.add('group-finish');
      const hostChecks = owner === account ? tracker.checks[goal.id] : (await trackerFor(owner)).checks[goal.id];
      const groupChecks = [hostChecks];
      for (const { recipient } of members) groupChecks.push(await challengeChecks(owner, recipient, goal.id));
      if (groupChecks.every(memberChecks => {
        const progress = trackerStats({ goals: [goal], checks: { [goal.id]: memberChecks } }, parseDate(goal.start), parseDate(end));
        return progress.planned > 0 && progress.done === progress.planned;
      })) progressMedals.add('team');
    }
    const completed = await challengeAwards.all(account);
    if (completed.length) progressMedals.add('challenge');
    if (completed.length >= 3) progressMedals.add('three');
    for (const id of progressMedals) await event.run(account, id, '');
    const collection = (await db.prepare('SELECT medal AS id, detail, celebrated FROM account_medals WHERE account = ?').all(account))
      .filter(row => medalCatalog.some(medal => medal.id === row.id));
    return ok({ medals: completed, collection });
  }

  async function acknowledgeMedals(account, { ids }) {
    if (!Array.isArray(ids) || ids.length > medalCatalog.length) return error(400, 'Choose earned medals.');
    const acknowledge = db.prepare('UPDATE account_medals SET celebrated = 1 WHERE account = ? AND medal = ? AND celebrated = 0');
    const newlyCelebrated = [];
    for (const medal of medalCatalog) {
      if (ids.includes(medal.id) && (await acknowledge.run(account, medal.id)).changes) newlyCelebrated.push(medal.id);
    }
    return ok({ newlyCelebrated });
  }

  // Earlier profile deletes stored [owner, goal id, end date] without removing history.
  async function hiddenPersonal(account) {
    const items = await db.prepare('SELECT item FROM hidden_completions WHERE account=?').all(account);
    return items.map(row => JSON.parse(row.item)).filter(([owner]) => owner === account)
      .map(([,id,end]) => [id,end]);
  }

  async function weeklyShares(account) {
    const { received, pending } = await resolutionInvites(account);
    const changes = await personalChanges.all(account);
    const retained = new Set(changes.filter(row => !row.removed).map(row => row.goal));
    const tracker = retained.size ? await trackerFor(account) : undefined;
    const outgoing = await outgoingShares.all(account);
    for (const share of outgoing) {
      if (share.accepted) share.checks = await challengeChecks(account, share.recipient, share.goal);
    }
    return ok({
      outgoing, received, pending, hiddenPersonal:await hiddenPersonal(account),
      retained: tracker ? tracker.goals.filter(goal => retained.has(goal?.id)) : [],
      retainedChecks: tracker ? Object.fromEntries([...retained].filter(id => tracker.checks[id]).map(id => [id, tracker.checks[id]])) : {},
      removed: changes.filter(row => row.removed).map(row => row.goal),
    });
  }

  const participantChecks = db.prepare('SELECT day FROM challenge_check_ins WHERE owner = ? AND recipient = ? AND goal = ?');

  async function challengeChecks(owner, recipient, goal) {
    return Object.fromEntries((await participantChecks.all(owner, recipient, goal)).map(({ day }) => ['day:' + day, 1]));
  }

  async function challengeGroupMembers(owner, goal) {
    return db.prepare(`
      SELECT s.recipient FROM resolution_shares s
      JOIN friendships f ON f.first_account = min(s.owner, s.recipient) AND f.second_account = max(s.owner, s.recipient)
      WHERE s.owner = ? AND s.goal = ? AND s.accepted = 1 AND f.accepted = 1
    `).all(owner, goal);
  }

  async function challengeGroup(owner, goal, account) {
    const rows = await db.prepare(`
      SELECT s.recipient, p.username, s.accepted FROM resolution_shares s
      JOIN friend_profiles p ON p.account = s.recipient
      JOIN friendships f ON f.first_account = min(s.owner, s.recipient) AND f.second_account = max(s.owner, s.recipient)
      WHERE s.owner = ? AND s.goal = ? AND s.recipient <> ? AND f.accepted = 1
      ORDER BY p.username
    `).all(owner, goal, account);
    const peers = await Promise.all(rows.filter(row => row.accepted)
      .map(async ({ recipient, username }) => ({ username, checks: await challengeChecks(owner, recipient, goal) })));
    return { peers, groupSize: peers.length + 2 };
  }

  async function setChallengeCheck(account, { owner, goal, day, checked }) {
    if (typeof goal !== 'string' || !resolutionDate(day) || typeof checked !== 'boolean') {
      return error(400, 'Choose a challenge and a date.');
    }
    if (!await canShare(account, owner) || !(await shares.all(owner, account)).some(row => row.goal === goal && row.accepted)) {
      return error(404, 'This challenge is no longer available.');
    }
    const resolution = visibleTracker(await trackerFor(owner)).goals.find(item => item?.id === goal);
    if (!resolution) return error(404, 'This challenge is no longer available.');
    if (checked) {
      await db.prepare('INSERT INTO challenge_check_ins VALUES (?, ?, ?, ?) ON CONFLICT DO NOTHING').run(owner, account, goal, day);
    } else {
      await db.prepare('DELETE FROM challenge_check_ins WHERE owner = ? AND recipient = ? AND goal = ? AND day = ?').run(owner, account, goal, day);
    }
    return weeklyShares(account);
  }

  async function answerShare(account, data) {
    const { owner, goal, accept } = data;
    if (!await canShare(account, owner) || typeof goal !== 'string' || typeof accept !== 'boolean' ||
        !visibleTracker(await trackerFor(owner)).goals.some(item => item?.id === goal)) {
      return error(404, 'This resolution invitation is no longer available.');
    }
    const changed = accept
      ? await db.prepare('UPDATE resolution_shares SET accepted = 1 WHERE owner = ? AND recipient = ? AND goal = ?').run(owner, account, goal)
      : await db.prepare('DELETE FROM resolution_shares WHERE owner = ? AND recipient = ? AND goal = ? AND accepted = 0').run(owner, account, goal);
    if (!changed.changes) return error(404, 'This resolution invitation is no longer available.');
    return weeklyShares(account);
  }

  const saveTracker = db.prepare('UPDATE accounts SET tracker = ? WHERE id = ?');
  const personalChanges = db.prepare('SELECT goal, removed FROM personal_resolution_changes WHERE account = ?');
  const recordChange = db.prepare(`
    INSERT INTO personal_resolution_changes (account, goal, removed) VALUES (?, ?, ?)
    ON CONFLICT (account, goal) DO UPDATE SET removed = excluded.removed
  `);
  const sharesForGoal = db.prepare('SELECT recipient, accepted FROM resolution_shares WHERE owner = ? AND goal = ?');

  async function preserveResolutions(sharesToPreserve) {
    const originals = new Map();
    const updates = new Map();
    const copies = [];
    for (const { owner, recipient, goal } of sharesToPreserve) {
      if (!originals.has(owner)) originals.set(owner, await trackerFor(owner));
      const source = originals.get(owner).goals.find(item => item?.id === goal);
      if (!source || source.friendsVisible === false) continue;
      if (!updates.has(recipient)) updates.set(recipient, await trackerFor(recipient));
      const id = randomUUID();
      updates.get(recipient).goals.push({ ...source, id, challenge: false });
      const checks = await challengeChecks(owner, recipient, goal);
      if (Object.keys(checks).length) updates.get(recipient).checks[id] = checks;
      copies.push({ owner, goal, recipient, id });
    }
    const payloads = [...updates].map(([recipient, tracker]) => [recipient, JSON.stringify(tracker)]);
    if (payloads.some(([, payload]) => payload.length > 250_000)) {
      return error(409, 'A participant’s tracker has no room for a copy of the shared resolution.');
    }
    for (const [recipient, payload] of payloads) await saveTracker.run(payload, recipient);
    for (const { owner, goal, recipient, id } of copies) {
      await db.prepare(`
        INSERT INTO resolution_kudos (owner, goal, week, sender)
        SELECT recipient, ?, week, sender FROM challenge_kudos
        WHERE host = ? AND recipient = ? AND goal = ?
      `).run(id, owner, recipient, goal);
      await recordChange.run(recipient, id, 0);
    }
  }

  async function makeUnsharedPersonal(owner, goals, keep = true) {
    if (!goals.length) return;
    const tracker = await trackerFor(owner);
    const moved = [];
    const discarded = [];
    for (const goal of tracker.goals) {
      if (!goals.includes(goal?.id) || (await sharesForGoal.all(owner, goal.id)).length) continue;
      if (!keep && goal.challenge) discarded.push(goal.id);
      else {
        goal.challenge = false;
        moved.push(goal.id);
      }
    }
    for (const id of discarded) await removePersonalResolution(owner, id, tracker);
    if (!moved.length) return;
    await saveTracker.run(JSON.stringify(tracker), owner);
    for (const id of moved) await recordChange.run(owner, id, 0);
  }

  async function leaveResolution(account, { owner = account, goal, keep = true }) {
    if (!Number.isSafeInteger(owner) || typeof goal !== 'string' || typeof keep !== 'boolean') return error(400, 'Choose a shared resolution.');
    if (account !== owner) {
      if (!(await shares.all(owner, account)).some(row => row.goal === goal && row.accepted)) {
        return error(404, 'This shared resolution is no longer available.');
      }
      if (keep) {
        const failure = await preserveResolutions([{ owner, recipient: account, goal }]);
        if (failure) return failure;
      }
      await removeShare.run(owner, account, goal);
      await makeUnsharedPersonal(owner, [goal]);
      return weeklyShares(account);
    }
    const participants = await sharesForGoal.all(account, goal);
    const tracker = await trackerFor(account);
    if (!participants.length && !tracker.goals.some(item => item?.id === goal && item.challenge)) {
      return error(404, 'This shared resolution is no longer available.');
    }
    const failure = await preserveResolutions(participants.filter(row => row.accepted)
      .map(({ recipient }) => ({ owner, recipient, goal })));
    if (failure) return failure;
    await db.prepare('DELETE FROM resolution_shares WHERE owner = ? AND goal = ?').run(account, goal);
    if (keep) await makeUnsharedPersonal(account, [goal]);
    else await removePersonalResolution(account, goal, tracker);
    return weeklyShares(account);
  }

  async function removePersonalResolution(account, goal, tracker) {
    tracker.goals = tracker.goals.filter(item => item?.id !== goal);
    delete tracker.checks[goal];
    await saveTracker.run(JSON.stringify(tracker), account);
    await recordChange.run(account, goal, 1);
    return ok({});
  }

  // Only the deleting account can use this short-lived, single-use receipt.
  const receipts = new Map();
  async function restoreResolution(account, token) {
    const entry = receipts.get(token);
    if (!entry || entry.account !== account || entry.expires < Date.now())
      return error(409, 'The undo window has expired.');
    const tracker = await trackerFor(account);
    const { goal, index, checks } = entry;
    if (tracker.goals.some(item => item?.id === goal.id)) return error(409, 'Already restored.');
    tracker.goals.splice(index, 0, goal);
    if (checks) tracker.checks[goal.id] = checks;
    const payload = JSON.stringify(tracker);
    if (payload.length > 250_000) return error(413, 'This tracker is too large to restore.');
    await saveTracker.run(payload, account);
    await recordChange.run(account, goal.id, 0);
    receipts.delete(token);
    return ok({ goal, index, checks });
  }

  async function deletePersonalResolution(account, goal) {
    if (typeof goal !== 'string') return error(400, 'Choose a resolution.');
    if ((await sharesForGoal.all(account, goal)).some(row => row.accepted)) {
      return error(409, 'Use Leave shared resolution to remove a shared goal.');
    }
    const tracker = await trackerFor(account);
    const index = tracker.goals.findIndex(item => item?.id === goal);
    if (index < 0) return ok({});
    const entry = { account, index, goal:tracker.goals[index], checks:tracker.checks[goal], expires:Date.now()+30000 };
    await db.prepare('DELETE FROM resolution_shares WHERE owner=? AND goal=? AND accepted=0').run(account, goal);
    await removePersonalResolution(account, goal, tracker);
    const undo = randomUUID();
    receipts.set(undo, entry);
    setTimeout(() => receipts.delete(undo), 30000).unref();
    return ok({ undo });
  }

  async function savePersonalTracker(account, tracker) {
    return db.transaction(async () => {
      const ids = new Set(tracker.goals.map(goal => goal?.id));
      const shared = await db.prepare('SELECT DISTINCT goal FROM resolution_shares WHERE owner = ?').all(account);
      if (shared.some(({ goal }) => !ids.has(goal))) {
        return error(409, 'Use Leave shared resolution to remove a shared goal.');
      }
      const changes = await personalChanges.all(account);
      const removed = new Set(changes.filter(row => row.removed).map(row => row.goal));
      const retain = new Set(changes.filter(row => !row.removed).map(row => row.goal));
      tracker.goals = tracker.goals.filter(goal => !removed.has(goal?.id));
      for (const id of removed) delete tracker.checks[id];
      if (retain.size) {
        const previous = await trackerFor(account);
        for (const goal of previous.goals.filter(goal => retain.has(goal?.id))) {
          const id = goal.id;
          if (ids.has(id)) {
            if (goal.challenge === false) tracker.goals.find(item => item?.id === id).challenge = false;
            continue;
          }
          tracker.goals.push(goal);
          if (previous.checks[id]) tracker.checks[id] = previous.checks[id];
        }
      }
      const payload = JSON.stringify(tracker);
      if (payload.length > 250_000) return error(413, 'This tracker is too large to save.');
      await saveTracker.run(payload, account);
      return ok({});
    });
  }

  async function shareResolutions(account, other, ids) {
    if (!await canShare(account, other)) return error(404, 'Choose an accepted friend.');
    const own = new Set(resolutions(await trackerFor(account)).map(goal => goal.id));
    if (!Array.isArray(ids) || ids.some(id => !own.has(id))) {
      return error(400, 'Choose resolutions from your own list.');
    }
    const selected = new Set(ids);
    for (const row of await shares.all(account, other)) {
      if (!row.accepted && !selected.has(row.goal)) await removeShare.run(account, other, row.goal);
    }
    for (const id of selected) await addShare.run(account, other, id);
    return sharedResolutions(account, other);
  }

  async function saveChallenge(account, { goal: submitted, recipients, canceled = [], sharePrivate }, editing) {
    if (!submitted || typeof submitted !== 'object') return error(400, 'Enter a valid resolution.');
    const { id, title, category, duration, start, end, repeat, weekday, interval, unit } = submitted;
    if (typeof id !== 'string' || (!editing && !/^[0-9a-f-]{36}$/.test(id)) ||
        typeof title !== 'string' || !title.trim() || title.trim().length > 90 ||
        !categories.has(category) || !durations.has(duration) || !repeats.has(repeat) ||
        !resolutionDate(start) || (duration === 'custom' && (!resolutionDate(end) || end < start)) ||
        (repeat === 'weekly' && !/^[0-6]$/.test(weekday)) ||
        (repeat === 'custom' && (!['days', 'weeks'].includes(unit) || !Number.isInteger(Number(interval)) ||
          Number(interval) < 1 || Number(interval) > 365))) {
      return error(400, 'Enter a valid resolution and schedule.');
    }
    if (!Array.isArray(recipients) || !Array.isArray(canceled) ||
        (!editing && (!recipients.length || canceled.length)) ||
        canceled.some(other => !Number.isSafeInteger(other) || recipients.includes(other))) {
      return error(400, 'Check the selected friends.');
    }
    for (const other of new Set(recipients)) {
      if (!await canShare(account, other)) return error(400, 'Choose at least one accepted friend.');
    }
    const goal = { id, title: title.trim(), category, duration, start, repeat, friendsVisible: true, challenge: true };
    if (duration === 'custom') goal.end = end;
    if (repeat === 'weekly') goal.weekday = String(weekday);
    if (repeat === 'custom') Object.assign(goal, { interval: String(interval), unit });
    const tracker = JSON.parse((await getTracker.get(account)).tracker);
    const existing = tracker.goals.find(item => item?.id === id);
    if (editing) {
      if (!existing) return error(404, 'This resolution is no longer available.');
      if (existing.friendsVisible === false && recipients.length && sharePrivate !== true) {
        return error(409, 'Confirm sharing this private resolution before inviting friends.');
      }
      const current = await sharesForGoal.all(account, id);
      if (current.some(row => row.accepted && canceled.includes(row.recipient))) {
        return error(409, 'A friend has already joined. Reopen the resolution to refresh the list.');
      }
      goal.challenge = recipients.length > 0 || current.some(row => !canceled.includes(row.recipient));
      goal.friendsVisible = existing.friendsVisible !== false || recipients.length > 0;
      tracker.goals[tracker.goals.indexOf(existing)] = goal;
    } else if (existing) {
      const previousRecipients = await sharesForGoal.all(account, id);
      const requested = new Set(recipients);
      if (JSON.stringify(existing) !== JSON.stringify(goal) || previousRecipients.length !== requested.size ||
          previousRecipients.some(row => !requested.has(row.recipient))) {
        return error(409, 'This resolution was already saved. Open it to make changes.');
      }
      return ok({ tracker });
    }
    if (!editing) tracker.goals.push(goal);
    const payload = JSON.stringify(tracker);
    if (payload.length > 250_000) {
      return error(413, 'This tracker is too large to save.');
    }
    await saveTracker.run(payload, account);
    for (const recipient of new Set(canceled)) await removeShare.run(account, recipient, id);
    for (const recipient of new Set(recipients)) await addShare.run(account, recipient, id);
    return ok({ tracker, shares: (await weeklyShares(account)).body });
  }

  const friendRows = db.prepare(`
      SELECT friend_profiles.account AS id, friend_profiles.username, requester, accepted
      FROM friendships JOIN friend_profiles
        ON friend_profiles.account = CASE WHEN first_account = ? THEN second_account ELSE first_account END
      WHERE first_account = ? OR second_account = ? ORDER BY friend_profiles.username
  `);

  // Fetch only the latest visible message per conversation, without marking it read.
  const conversationRows = db.prepare(`
    WITH peers AS (
      SELECT CASE WHEN first_account=? THEN second_account ELSE first_account END AS peer
      FROM friendships WHERE accepted=1 AND (first_account=? OR second_account=?)
    )
    SELECT peer AS id, a.avatar IS NOT NULL AS hasAvatar, m.sent_at AS sentAt,
      CASE WHEN m.body='' THEN 'Photo' ELSE substr(m.body,1,120) END AS body, m.sender=? AS own, NULL AS author
    FROM peers LEFT JOIN memberships a ON a.account=peer
    LEFT JOIN friend_message_reads r ON r.recipient=? AND r.sender=peer
    LEFT JOIN friend_messages m ON m.id=max(
      coalesce((SELECT id FROM friend_messages WHERE sender=? AND recipient=peer
        AND id>coalesce(r.cleared_through,0) AND (body<>'' OR photo IS NOT NULL) ORDER BY id DESC LIMIT 1),0),
      coalesce((SELECT id FROM friend_messages WHERE sender=peer AND recipient=?
        AND id>coalesce(r.cleared_through,0) AND (body<>'' OR photo IS NOT NULL) ORDER BY id DESC LIMIT 1),0))
    UNION ALL
    SELECT -c.room, 0, m.sent_at, CASE WHEN m.body='' THEN 'Photo' ELSE substr(m.body,1,120) END, m.sender=c.account, p.username
    FROM chat_members c JOIN group_messages m ON m.id=(
      SELECT g.id FROM group_messages g JOIN friend_profiles f ON f.account=g.sender
      WHERE g.recipient=c.room AND g.id>c.cleared AND (g.body<>'' OR g.photo IS NOT NULL) ORDER BY g.id DESC LIMIT 1)
    JOIN friend_profiles p ON p.account=m.sender WHERE c.account=?
  `);

  async function list(account, token, includeChats = false) {
    const rows = await friendRows.all(account, account, account);
    const owner = await inviteOwner(token);
    const chats = includeChats ? await conversationRows.all(...Array(8).fill(account)) : [];
    const byId = new Map(chats.map(row => [row.id, row]));
    const decorate = item => {
      const latest = byId.get(item.id);
      if (latest?.hasAvatar) item.hasAvatar = true;
      if (latest?.sentAt) {
        item.sentAt = latest.sentAt;
        item.preview = (latest.own ? 'You: ' : latest.author ? latest.author + ': ' : '') + latest.body;
      }
      return item;
    };
    return ok({
      username: (await profile.get(account))?.username || '',
      groups: (await groupsFor(account)).map(decorate),
      friends: rows.filter(row => row.accepted).map(({ id, username }) => decorate({ id, username })),
      incoming: rows.filter(row => !row.accepted && row.requester !== account).map(({ id, username }) => ({ id, username })),
      outgoing: rows.filter(row => !row.accepted && row.requester === account).map(({ id, username }) => ({ id, username })),
      invite: token ? owner ? { username: owner.username, own: owner.account === account } : { unavailable: true } : undefined,
    });
  }

  async function memberProfile(viewer, handle, today) {
    if (!resolutionDate(today)) return error(400, 'Choose a valid date.');
    const id = handle ? (await byUsername.get(username(handle)))?.account : viewer;
    if (!id) return error(404, 'Profile unavailable.');
    const own = id === viewer;
    const memberInfo = await db.prepare(`
      SELECT since, legacy, avatar IS NOT NULL AS hasAvatar, username
      FROM memberships LEFT JOIN friend_profiles USING(account) WHERE account=?
    `).get(id);
    if (!memberInfo) return error(404, 'Profile unavailable.');
    const rows = await friendRows.all(id, id, id);
    const friends = rows.filter(row => row.accepted);
    const pending = own ? rows.filter(row => !row.accepted).map(row => ({
      id: row.id, username: row.username, sent: row.requester === id,
    })) : [];
    const connection = rows.find(row => row.id === viewer);
    const viewerName = (await profile.get(viewer))?.username;
    const canView = own || Boolean(connection?.accepted);
    const request = connection && !connection.accepted ? (connection.requester === viewer ? 'sent' : 'received') : null;
    const goals = [];
    const completed = [];
    if (canView) {
      const tracker = await trackerFor(id);
      const current = resolutions(own ? tracker : visibleTracker(tracker));
      const { received } = await resolutionInvites(id, false, false);
      const hidden = new Set(own ? (await db.prepare('SELECT item FROM hidden_completions WHERE account=?').all(id)).map(row => row.item) : []);
      for (const {goal, owner} of [...current.map(goal => ({goal, owner:id})), ...received]) {
        const key = JSON.stringify([owner, goal.id, goal.end]);
        if (goal.start <= today && today <= goal.end) goals.push({ title: goal.title, category: goal.category });
        if (own && goal.end && goal.end < today && !hidden.has(key)) completed.push({ key, title: goal.title, category: goal.category, end: goal.end });
      }
    }
    completed.sort((a, b) => b.end.localeCompare(a.end));
    // Share earned badges without award details or private challenge names.
    const medals = canView
      ? (await db.prepare('SELECT medal FROM account_medals WHERE account=?').all(id)).map(row => row.medal)
      : [];
    return ok({ ...memberInfo, own, canView, friendId:connection?.accepted ? id : undefined, goals, completed, viewerName, medals,
      request, pending, friendCount: friends.length, friends: canView ? friends.map(row => row.username) : [] });
  }

  async function update(account, action, data) {
    if (action === 'restore-resolution') return restoreResolution(account, data.undo);
    if (action === 'restore-completion') {
      if (typeof data.key !== 'string') return error(400, 'Choose a completion.');
      await db.prepare('DELETE FROM hidden_completions WHERE account=? AND item=?').run(account, data.key);
      return ok({});
    }
    if (action === 'delete-completion') {
      const profile = await memberProfile(account, '', data.today);
      if (!profile.body.completed?.some(item => item.key === data.key)) {
        return error(409, 'This completed resolution is no longer available.');
      }
      const [owner, goal] = JSON.parse(data.key);
      if (owner !== account || (await sharesForGoal.all(account, goal)).some(row => row.accepted)) {
        const result = await leaveResolution(account, {owner, goal, keep:false});
        return result.status === 200 ? ok({shares:result.body}) : result;
      }
      const result = await deletePersonalResolution(account, goal);
      if (result.status !== 200) return result;
      return ok({undo:result.body.undo, shares:(await weeklyShares(account)).body});
    }
    if (action === 'hide-completion') {
      const result = await memberProfile(account, '', data.today);
      if (!result.body.completed?.some(goal => goal.key === data.key)) return error(400, 'Completion unavailable.');
      await db.prepare('INSERT OR IGNORE INTO hidden_completions VALUES (?,?)').run(account, data.key);
      return ok({});
    }
    if (action === 'avatar') {
      const { avatar } = data;
      if (avatar !== null) {
        if (typeof avatar !== 'string' || avatar.length > 180000 || !/^[a-zA-Z0-9+/]+={0,2}$/.test(avatar))
          return error(400, 'Choose a smaller picture.');
        const bytes = Buffer.from(avatar, 'base64');
        if (bytes[0] !== 255 || bytes[1] !== 216 || bytes[2] !== 255 || bytes.at(-2) !== 255 || bytes.at(-1) !== 217)
          return error(400, 'Choose a valid picture.');
      }
      await db.prepare('UPDATE memberships SET avatar=? WHERE account=?').run(avatar, account);
      return ok({});
    }
    if (action === 'follow') {
      if (!await profile.get(account)) return error(400, 'Choose a username first.');
      const other = (await byUsername.get(username(data.username)))?.account;
      if (!other || other === account || typeof data.follow !== 'boolean') return error(400, 'Profile unavailable.');
      await db.prepare(data.follow ? 'INSERT OR IGNORE INTO follows VALUES (?,?)'
        : 'DELETE FROM follows WHERE follower=? AND followed=?').run(account, other);
      return ok({});
    }
    if (action === 'create-group') return createGroup(account, data);
    if (action === 'challenge-chat') return challengeChat(account, data);
    if (action === 'rename-group' || action === 'delete-group') {
      const id = data.friend;
      if (!Number.isSafeInteger(id) || id >= 0 || !await member.get(-id, account)) {
        return error(404, 'Group unavailable.');
      }
      if (action === 'delete-group') {
        const removed = await db.prepare('DELETE FROM chat_groups WHERE id=? AND creator=?').run(-id, account);
        if (!removed.changes) return error(403, 'Only the group creator can delete this chat.');
      } else {
        const name = typeof data.name === 'string' ? data.name.trim() : '';
        if (!name || name.length > 60 || containsSlur(name)) return error(400, 'Choose a different group name.');
        const renamed = await db.prepare('UPDATE chat_groups SET name=? WHERE id=? AND name<>?').run(name, -id, name);
        if (renamed.changes) {
          await db.prepare(`INSERT INTO group_messages(sender, recipient, client_key, body, sent_at, event)
            VALUES(?,?,?,?,?,'rename')`).run(account, -id, randomUUID(), 'changed the group name to “' + name + '”', Date.now());
        }
      }
      return ok({ id });
    }
    if (action === 'leave-group' && Number.isSafeInteger(data.friend) && data.friend < 0) {
      await db.prepare('DELETE FROM chat_members WHERE room=? AND account=?').run(-data.friend,account);
      return ok({});
    }
    if (action === 'clear-messages') return clearMessages(account, data);
    if (action === 'ack-medals') return acknowledgeMedals(account, data);
    if (action === 'challenge-medals') return challengeMedals(account, data);
    // Apply one check inside the existing write transaction, never a stale tab's full tracker.
    if (action === 'daily-check') {
      const { goal, day, checked } = data;
      if (!resolutionDate(day) || typeof goal !== 'string' || typeof checked !== 'boolean') {
        return error(400, 'Choose a resolution and date.');
      }
      const tracker = await trackerFor(account);
      const item = tracker.goals.find(entry => entry?.id === goal);
      if (!item || resolutionStatus(parseDate(day), item, tracker.checks[goal], day) === 'off') {
        return error(409, 'This goal is no longer due. Refresh to update.');
      }
      setCheckInCount(tracker.checks[goal] ??= {}, day, dateKey(weekFor(parseDate(day))), Number(checked));
      const payload = JSON.stringify(tracker);
      if (payload.length > 250000) return error(413, 'This tracker is too large to save.');
      await saveTracker.run(payload, account);
      return ok({});
    }
    if (action === 'challenge-check') return setChallengeCheck(account, data);
    if (action === 'kudos') return setKudos(account, data);
    if (action === 'messages') return sendMessage(account, data);
    if (action === 'edit-message' || action === 'delete-message') return changeMessage(account, data, action === 'delete-message');
    if (action === 'read-messages') return markMessagesRead(account, data);
    if (action === 'answer-resolution') return answerShare(account, data);
    if (action === 'delete-resolution') return deletePersonalResolution(account, data.goal);
    if (action === 'leave-resolution') return leaveResolution(account, data);
    if (action === 'new-resolution' || action === 'edit-resolution') return saveChallenge(account, data, action === 'edit-resolution');
    if (action === 'share') return shareResolutions(account, data.friend, data.goals);
    if (action === 'username') {
      const name = username(data.username);
      if (!/^[a-z0-9_]{3,24}$/.test(name)) return error(400, 'Use 3–24 letters, numbers, or underscores.');
      const owner = await byUsername.get(name);
      if (owner && owner.account !== account) return error(409, 'That username is taken.');
      await db.prepare(`
        INSERT INTO friend_profiles (account, username) VALUES (?, ?)
        ON CONFLICT(account) DO UPDATE SET username = excluded.username
      `).run(account, name);
      return ok({ username: name });
    }
    if (!await profile.get(account)) return error(400, 'Choose a username first.');
    if (action === 'invite') {
      const existing = await db.prepare('SELECT invite FROM friend_profiles WHERE account = ? AND invite_expires > ?').get(account, Date.now());
      if (existing?.invite) return ok({ invite: existing.invite });
      const invite = randomBytes(24).toString('hex');
      await db.prepare('UPDATE friend_profiles SET invite = ?, invite_expires = ? WHERE account = ?')
        .run(invite, Date.now() + 7 * 86_400_000, account);
      return ok({ invite });
    }
    if (action === 'request' || action === 'join') {
      const invite = action === 'join';
      const other = invite ? await inviteOwner(data.invite) : await byUsername.get(username(data.username));
      if (!other) return error(404, invite ? 'This invite link has expired or is invalid.' : 'No account has that username.');
      if (other.account === account) return error(400, 'You already own this account.');
      const accounts = pair(account, other.account);
      const current = await relationship.get(...accounts);
      const accepted = invite || current?.accepted || (current && current.requester !== account);
      await saveRelationship.run(...accounts, account, Number(Boolean(accepted)));
      if (!current && !accepted) await enqueueFriendRequestEmail?.(account, other.account);
      return ok({ accepted: Boolean(accepted), alreadyFriends: Boolean(current?.accepted) });
    }
    if (action === 'remove') {
      const { id: other, keep = true } = data;
      let affected = [];
      if (!Number.isSafeInteger(other) || other <= 0 || other === account || typeof keep !== 'boolean') return error(400, 'Choose a friend.');
      if (await canShare(account, other)) {
        affected = await db.prepare(`
          SELECT owner, recipient, goal, accepted FROM resolution_shares
          WHERE (owner = ? AND recipient = ?) OR (owner = ? AND recipient = ?)
        `).all(account, other, other, account);
        const failure = await preserveResolutions(affected.filter(row => row.accepted && (row.recipient !== account || keep)));
        if (failure) return failure;
      }
      const removed = await db.prepare('DELETE FROM friendships WHERE first_account = ? AND second_account = ? AND accepted = 1')
        .run(...pair(account, other));
      if (removed.changes) {
        await db.prepare('DELETE FROM resolution_kudos WHERE (owner = ? AND sender = ?) OR (owner = ? AND sender = ?)')
          .run(account, other, other, account);
        await db.prepare('DELETE FROM challenge_kudos WHERE (recipient = ? AND sender = ?) OR (recipient = ? AND sender = ?)')
          .run(account, other, other, account);
        await db.prepare('DELETE FROM resolution_shares WHERE (owner = ? AND recipient = ?) OR (owner = ? AND recipient = ?)')
          .run(account, other, other, account);
        for (const owner of [account, other]) {
          await makeUnsharedPersonal(owner, affected.filter(row => row.owner === owner).map(row => row.goal), owner !== account || keep);
        }
      }
      return ok({});
    }
    if (!Number.isSafeInteger(data.id) || data.id <= 0 || data.id === account) return error(400, 'Choose a friend request.');
    const accounts = pair(account, data.id);
    const current = await relationship.get(...accounts);
    if (!current || current.accepted) return error(404, 'This request is no longer pending.');
    if (action === 'cancel' ? current.requester !== account : current.requester === account) {
      return error(403, 'You cannot change this request.');
    }
    if (action === 'accept') {
      await db.prepare('UPDATE friendships SET accepted = 1 WHERE first_account = ? AND second_account = ?').run(...accounts);
    } else {
      await db.prepare('DELETE FROM friendships WHERE first_account = ? AND second_account = ?').run(...accounts);
    }
    return ok({});
  }

  return {
    memberProfile: (...args) => db.transaction(() => memberProfile(...args), 'read'),
    list: (...args) => db.transaction(() => list(...args), 'read'),
    activity: (...args) => db.transaction(() => activity(...args), 'read'),
    update: (...args) => db.transaction(() => update(...args)),
    sharedResolutions: (...args) => db.transaction(() => sharedResolutions(...args), 'read'),
    weeklyShares: (...args) => db.transaction(() => weeklyShares(...args), 'read'),
    messagePhoto: (...args) => db.transaction(() => messagePhoto(...args), 'read'),
    messages: (...args) => db.transaction(() => messages(...args), 'read'),
    unread: (...args) => db.transaction(() => unread(...args), 'read'),
    hiddenPersonal, savePersonalTracker,
  };
}
