import { createHash, randomBytes } from 'node:crypto';

const day = 86_400_000;
const minute = 60_000;
const emailKey = email => createHash('sha256').update(email).digest('hex');

export async function createNotificationEmail(db, {
  apiKey, from, appUrl, fetchEmail = globalThis.fetch, now = Date.now,
} = {}) {
  const enabled = Boolean(apiKey && from && appUrl);
  const origin = enabled ? new URL(appUrl) : undefined;
  if (origin && (origin.protocol !== 'https:' || origin.href !== origin.origin + '/')) {
    throw new Error('RESOLVE_PUBLIC_URL must be an HTTPS origin.');
  }

  await db.exec(`
    CREATE TABLE IF NOT EXISTS notification_email_preferences (
      email_key TEXT PRIMARY KEY,
      token TEXT NOT NULL UNIQUE,
      unsubscribed INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS friend_request_emails (
      id TEXT PRIMARY KEY,
      sender INTEGER NOT NULL REFERENCES accounts(id),
      recipient INTEGER NOT NULL REFERENCES accounts(id),
      created_at INTEGER NOT NULL,
      retry_at INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS unread_email_reminders (
      recipient INTEGER NOT NULL REFERENCES accounts(id),
      sender INTEGER NOT NULL REFERENCES accounts(id),
      through_id INTEGER NOT NULL DEFAULT 0,
      retry_at INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (recipient, sender)
    );
    CREATE INDEX IF NOT EXISTS friend_request_emails_due ON friend_request_emails (retry_at, created_at);
    CREATE TRIGGER IF NOT EXISTS discard_withdrawn_friend_request_email
    AFTER DELETE ON friendships
    BEGIN
      DELETE FROM friend_request_emails
      WHERE sender = OLD.requester AND recipient = CASE
        WHEN OLD.requester = OLD.first_account THEN OLD.second_account ELSE OLD.first_account END;
    END;
    CREATE TRIGGER IF NOT EXISTS discard_accepted_friend_request_email
    AFTER UPDATE OF accepted ON friendships WHEN NEW.accepted = 1
    BEGIN
      DELETE FROM friend_request_emails
      WHERE sender = NEW.requester AND recipient = CASE
        WHEN NEW.requester = NEW.first_account THEN NEW.second_account ELSE NEW.first_account END;
    END;
  `);

  async function enqueueRequest(sender, recipient) {
    if (!enabled) return;
    await db.prepare('INSERT INTO friend_request_emails (id, sender, recipient, created_at) VALUES (?, ?, ?, ?)')
      .run(randomBytes(16).toString('hex'), sender, recipient, now());
  }

  const unsubscribe = db.prepare('UPDATE notification_email_preferences SET unsubscribed = 1 WHERE token = ?');
  const preferences = db.prepare('SELECT token, unsubscribed FROM notification_email_preferences WHERE email_key = ?');

  async function send(email, id, kind, isDeliverable, sender) {
    const key = emailKey(email);
    const preference = await db.transaction(async () => {
      if (!await isDeliverable()) return;
      await db.prepare(`
        INSERT INTO notification_email_preferences (email_key, token) VALUES (?, ?) ON CONFLICT(email_key) DO NOTHING
      `).run(key, randomBytes(32).toString('hex'));
      return preferences.get(key);
    });
    if (!preference || preference.unsubscribed) return;

    const destination = new URL(sender ? `/#chat=${sender}` : '/#chat', origin).href;
    const optOut = new URL('/email/unsubscribe', origin);
    optOut.searchParams.set('token', preference.token);
    const request = kind === 'request';
    const subject = request ? 'You have a friend request on Resolve' : 'You have an unread message on Resolve';
    const greeting = request ? 'Hey, you have a friend request on Resolve.' : 'Hey, you have an unread message from a friend on Resolve.';
    const callToAction = request ? 'Check your friend requests' : 'Check your messages';
    const response = await fetchEmail('https://api.resend.com/emails', {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(10_000),
      headers: {
        Authorization: 'Bearer ' + apiKey,
        'Content-Type': 'application/json',
        'Idempotency-Key': id,
      },
      body: JSON.stringify({
        from, to: [email], subject,
        text: `${greeting}\n\n${callToAction}: ${destination}\n\nUnsubscribe from Resolve emails: ${optOut.href}`,
        html: `<p>${greeting}</p><p><a href="${destination}">${callToAction}</a></p><p><a href="${optOut.href}">Unsubscribe from Resolve emails</a></p>`,
        headers: { 'List-Unsubscribe': `<${optOut.href}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' },
      }),
    });
    if (!response.ok) throw new Error(`Email provider returned HTTP ${response.status}.`);
  }

  const dueRequests = db.prepare(`
    SELECT q.id, a.email FROM friend_request_emails q JOIN accounts a ON a.id = q.recipient
    WHERE q.retry_at <= ? ORDER BY q.created_at LIMIT 10
  `);
  const unreadThreads = db.prepare(`
    SELECT m.recipient, m.sender, a.email, min(m.id) AS oldest, max(m.id) AS newest
    FROM friend_messages m
    JOIN accounts a ON a.id = m.recipient
    JOIN friendships f ON f.first_account = min(m.sender, m.recipient)
      AND f.second_account = max(m.sender, m.recipient) AND f.accepted = 1
    LEFT JOIN friend_message_reads r ON r.recipient = m.recipient AND r.sender = m.sender
    LEFT JOIN unread_email_reminders n ON n.recipient = m.recipient AND n.sender = m.sender
    WHERE m.sent_at <= ? AND m.id > max(coalesce(r.through_id, 0), coalesce(n.through_id, 0))
      AND coalesce(n.retry_at, 0) <= ?
    GROUP BY m.recipient, m.sender, a.email ORDER BY oldest LIMIT 10
  `);
  const recordReminder = db.prepare(`
    INSERT INTO unread_email_reminders (recipient, sender, through_id, retry_at) VALUES (?, ?, ?, ?)
    ON CONFLICT (recipient, sender) DO UPDATE SET
      through_id = max(through_id, excluded.through_id), retry_at = excluded.retry_at
  `);

  // Recheck pending requests and unread messages just before handing mail to the provider.
  const pendingRequest = db.prepare('SELECT 1 FROM friend_request_emails WHERE id = ?');
  const stillUnread = db.prepare(`
    SELECT 1 FROM friend_messages m
    JOIN friendships f ON f.first_account = min(m.sender, m.recipient)
      AND f.second_account = max(m.sender, m.recipient) AND f.accepted = 1
    LEFT JOIN friend_message_reads r ON r.recipient = m.recipient AND r.sender = m.sender
    LEFT JOIN unread_email_reminders n ON n.recipient = m.recipient AND n.sender = m.sender
    WHERE m.id = ? AND m.id > max(coalesce(r.through_id, 0), coalesce(n.through_id, 0))
  `);

  async function deliver() {
    const time = now();
    await db.prepare('DELETE FROM friend_request_emails WHERE created_at <= ?').run(time - 7 * day);
    for (const { id, email } of await dueRequests.all(time)) {
      try {
        await send(email, 'request/' + id, 'request', () => pendingRequest.get(id));
        await db.prepare('DELETE FROM friend_request_emails WHERE id = ?').run(id);
      } catch (error) {
        console.error('Friend request email failed:', error.message);
        await db.prepare('UPDATE friend_request_emails SET retry_at = ? WHERE id = ?').run(now() + 5 * minute, id);
      }
    }
    for (const { recipient, sender, email, oldest, newest } of await unreadThreads.all(time - day, time)) {
      let through = newest;
      let retryAt = 0;
      try {
        await send(email, 'unread/' + oldest, 'unread', () => stillUnread.get(newest), sender);
      } catch (error) {
        console.error('Unread message email failed:', error.message);
        through = 0;
        retryAt = now() + 5 * minute;
      }
      // The message may have been deleted along with one of its accounts during delivery.
      await db.transaction(async () => {
        if (await db.prepare('SELECT 1 FROM friend_messages WHERE id = ?').get(newest)) {
          await recordReminder.run(recipient, sender, through, retryAt);
        }
      });
    }
  }

  let running;
  function kick() {
    if (!enabled) return;
    running ??= deliver().catch(error => console.error('Email notifications failed:', error.message))
      .finally(() => { running = undefined; });
    return running;
  }

  if (enabled) {
    setInterval(kick, minute).unref();
    void kick();
  }
  return {
    enqueueRequest, kick,
    unsubscribe: async token => Boolean((await unsubscribe.run(token)).changes),
    forgetSubscriber: email => db.prepare('DELETE FROM notification_email_preferences WHERE email_key = ? AND unsubscribed = 0')
      .run(emailKey(email)),
  };
}
