import { randomBytes } from 'node:crypto';
import { dateKey, endDate, parseDate } from './public/schedule.js';

const username = value => typeof value === 'string' ? value.trim().toLowerCase().replace(/^@/, '') : '';
const validInvite = value => typeof value === 'string' && /^[a-f0-9]{48}$/.test(value);
const resolutionDate = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && dateKey(parseDate(value)) === value;
const categories = new Set(['Personal', 'Health', 'Social', 'Academic', 'Monetary', 'Work']);
const durations = new Set(['week', 'month', 'quarter', 'half', 'year', 'custom']);
const repeats = new Set(['flex', 'daily', 'alternate', 'weekly', 'custom']);

export function createFriends(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS friend_profiles (
      account INTEGER PRIMARY KEY REFERENCES accounts(id),
      username TEXT NOT NULL UNIQUE,
      invite TEXT UNIQUE,
      invite_expires INTEGER
    );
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
      PRIMARY KEY (owner, recipient, goal),
      CHECK (owner <> recipient)
    );
    CREATE TRIGGER IF NOT EXISTS remove_deleted_resolution_shares
    AFTER UPDATE OF tracker ON accounts
    BEGIN
      DELETE FROM resolution_shares WHERE owner = NEW.id AND NOT EXISTS (
        SELECT 1 FROM json_each(NEW.tracker, '$.goals') AS item
        WHERE CASE WHEN item.type = 'object' THEN json_extract(item.value, '$.id') END = resolution_shares.goal
      );
    END;
  `);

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
  const inviteOwner = token => validInvite(token) ? byInvite.get(token, Date.now()) : undefined;
  const canShare = (account, other) => Number.isSafeInteger(other) && other > 0 && account !== other &&
    relationship.get(...pair(account, other))?.accepted === 1;
  const getTracker = db.prepare('SELECT tracker FROM accounts WHERE id = ?');
  const shares = db.prepare('SELECT goal FROM resolution_shares WHERE owner = ? AND recipient = ?');
  const removeShares = db.prepare('DELETE FROM resolution_shares WHERE owner = ? AND recipient = ?');
  const addShare = db.prepare('INSERT INTO resolution_shares (owner, recipient, goal) VALUES (?, ?, ?)');

  function resolutions(account) {
    const { goals } = JSON.parse(getTracker.get(account).tracker);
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
      };
    });
  }

  function sharedResolutions(account, other) {
    if (!canShare(account, other)) return error(404, 'Choose an accepted friend.');
    const outgoing = new Set(shares.all(account, other).map(row => row.goal));
    const received = new Set(shares.all(other, account).map(row => row.goal));
    return ok({
      own: resolutions(account),
      shared: [...outgoing],
      received: received.size ? resolutions(other).filter(goal => received.has(goal.id)) : [],
    });
  }

  function shareResolutions(account, other, ids) {
    if (!canShare(account, other)) return error(404, 'Choose an accepted friend.');
    const own = new Set(resolutions(account).map(goal => goal.id));
    if (!Array.isArray(ids) || ids.some(id => !own.has(id))) {
      return error(400, 'Choose resolutions from your own list.');
    }
    db.exec('BEGIN');
    try {
      removeShares.run(account, other);
      for (const id of new Set(ids)) addShare.run(account, other, id);
      db.exec('COMMIT');
    } catch (exception) {
      db.exec('ROLLBACK');
      throw exception;
    }
    return sharedResolutions(account, other);
  }

  function newResolution(account, submitted, recipients) {
    if (!submitted || typeof submitted !== 'object') return error(400, 'Enter a valid resolution.');
    const { id, title, category, duration, start, end, repeat, weekday, interval, unit } = submitted;
    if (typeof id !== 'string' || !/^[0-9a-f-]{36}$/.test(id) ||
        typeof title !== 'string' || !title.trim() || title.trim().length > 90 ||
        !categories.has(category) || !durations.has(duration) || !repeats.has(repeat) ||
        !resolutionDate(start) || (duration === 'custom' && (!resolutionDate(end) || end < start)) ||
        (repeat === 'weekly' && !/^[0-6]$/.test(weekday)) ||
        (repeat === 'custom' && (!['days', 'weeks'].includes(unit) || !Number.isInteger(Number(interval)) ||
          Number(interval) < 1 || Number(interval) > 365))) {
      return error(400, 'Enter a valid resolution and schedule.');
    }
    if (!Array.isArray(recipients) || !recipients.length || recipients.some(other => !canShare(account, other))) {
      return error(400, 'Choose at least one accepted friend.');
    }
    const goal = { id, title: title.trim(), category, duration, start, repeat };
    if (duration === 'custom') goal.end = end;
    if (repeat === 'weekly') goal.weekday = String(weekday);
    if (repeat === 'custom') Object.assign(goal, { interval: String(interval), unit });
    db.exec('BEGIN IMMEDIATE');
    try {
      const tracker = JSON.parse(getTracker.get(account).tracker);
      const existing = tracker.goals.find(item => item?.id === id);
      if (existing) {
        const previousRecipients = db.prepare('SELECT recipient FROM resolution_shares WHERE owner = ? AND goal = ?').all(account, id);
        db.exec('COMMIT');
        const requested = new Set(recipients);
        if (JSON.stringify(existing) !== JSON.stringify(goal) || previousRecipients.length !== requested.size ||
            previousRecipients.some(row => !requested.has(row.recipient))) {
          return error(409, 'This resolution was already saved. Open it to make changes.');
        }
        return ok({ tracker });
      }
      tracker.goals.push(goal);
      const payload = JSON.stringify(tracker);
      if (payload.length > 250_000) {
        db.exec('ROLLBACK');
        return error(413, 'This tracker is too large to save.');
      }
      db.prepare('UPDATE accounts SET tracker = ? WHERE id = ?').run(payload, account);
      for (const recipient of new Set(recipients)) addShare.run(account, recipient, id);
      db.exec('COMMIT');
      return ok({ tracker });
    } catch (exception) {
      db.exec('ROLLBACK');
      throw exception;
    }
  }

  function list(account, token) {
    const rows = db.prepare(`
      SELECT friend_profiles.account AS id, friend_profiles.username, requester, accepted
      FROM friendships JOIN friend_profiles
        ON friend_profiles.account = CASE WHEN first_account = ? THEN second_account ELSE first_account END
      WHERE first_account = ? OR second_account = ? ORDER BY friend_profiles.username
    `).all(account, account, account);
    const owner = inviteOwner(token);
    return ok({
      username: profile.get(account)?.username || '',
      friends: rows.filter(row => row.accepted).map(({ id, username }) => ({ id, username })),
      incoming: rows.filter(row => !row.accepted && row.requester !== account).map(({ id, username }) => ({ id, username })),
      outgoing: rows.filter(row => !row.accepted && row.requester === account).map(({ id, username }) => ({ id, username })),
      invite: token ? owner ? { username: owner.username, own: owner.account === account } : { unavailable: true } : undefined,
    });
  }

  function update(account, action, data) {
    if (action === 'new-resolution') return newResolution(account, data.goal, data.recipients);
    if (action === 'share') return shareResolutions(account, data.friend, data.goals);
    if (action === 'username') {
      const name = username(data.username);
      if (!/^[a-z0-9_]{3,24}$/.test(name)) return error(400, 'Use 3–24 letters, numbers, or underscores.');
      const owner = byUsername.get(name);
      if (owner && owner.account !== account) return error(409, 'That username is taken.');
      db.prepare(`
        INSERT INTO friend_profiles (account, username) VALUES (?, ?)
        ON CONFLICT(account) DO UPDATE SET username = excluded.username
      `).run(account, name);
      return ok({ username: name });
    }
    if (!profile.get(account)) return error(400, 'Choose a username first.');
    if (action === 'invite') {
      const existing = db.prepare('SELECT invite FROM friend_profiles WHERE account = ? AND invite_expires > ?').get(account, Date.now());
      if (existing?.invite) return ok({ invite: existing.invite });
      const invite = randomBytes(24).toString('hex');
      db.prepare('UPDATE friend_profiles SET invite = ?, invite_expires = ? WHERE account = ?')
        .run(invite, Date.now() + 7 * 86_400_000, account);
      return ok({ invite });
    }
    if (action === 'request' || action === 'join') {
      const invite = action === 'join';
      const other = invite ? inviteOwner(data.invite) : byUsername.get(username(data.username));
      if (!other) return error(404, invite ? 'This invite link has expired or is invalid.' : 'No account has that username.');
      if (other.account === account) return error(400, 'You already own this account.');
      const accounts = pair(account, other.account);
      const current = relationship.get(...accounts);
      const accepted = invite || current?.accepted || (current && current.requester !== account);
      saveRelationship.run(...accounts, account, Number(Boolean(accepted)));
      return ok({ accepted: Boolean(accepted), alreadyFriends: Boolean(current?.accepted) });
    }
    if (!Number.isSafeInteger(data.id) || data.id <= 0 || data.id === account) return error(400, 'Choose a friend request.');
    const accounts = pair(account, data.id);
    const current = relationship.get(...accounts);
    if (!current || current.accepted) return error(404, 'This request is no longer pending.');
    if (action === 'cancel' ? current.requester !== account : current.requester === account) {
      return error(403, 'You cannot change this request.');
    }
    if (action === 'accept') {
      db.prepare('UPDATE friendships SET accepted = 1 WHERE first_account = ? AND second_account = ?').run(...accounts);
    } else {
      db.prepare('DELETE FROM friendships WHERE first_account = ? AND second_account = ?').run(...accounts);
    }
    return ok({});
  }

  return { list, update, sharedResolutions };
}
