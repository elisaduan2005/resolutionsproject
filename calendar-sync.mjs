import { createHash } from 'node:crypto';
import { addDays, dateKey, endDate, occurrenceKey, parseDate, repeatStep, weekFor } from './public/schedule.js';

const scope = 'https://www.googleapis.com/auth/calendar.app.created';
export const calendarSyncScopes = 'openid ' + scope;
const calendarApi = 'https://www.googleapis.com/calendar/v3/calendars';
const fingerprint = value => createHash('sha256').update(value).digest('hex');

function scheduleEvents({ goals }) {
  const desired = new Map();
  for (const goal of goals) {
    if (typeof goal?.id !== 'string' || typeof goal.title !== 'string' ||
        typeof goal.start !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(goal.start)) continue;
    const start = parseDate(goal.start);
    const last = endDate(goal);
    if (dateKey(start) !== goal.start || typeof last !== 'string' ||
        !/^\d{4}-\d{2}-\d{2}$/.test(last) || last < goal.start || dateKey(parseDate(last)) !== last) continue;
    const add = (part, date, interval, through = last) => {
      const key = fingerprint(JSON.stringify([goal.id, part]));
      const day = dateKey(date);
      if (day > last) return;
      const count = Math.floor((Date.parse(through) - Date.parse(day)) / 86_400_000 / interval) + 1;
      const event = {
        summary: goal.title,
        start: { date: day },
        end: { date: dateKey(addDays(date, 1)) },
        transparency: 'transparent',
        recurrence: count > 1 ? [`RRULE:FREQ=DAILY;INTERVAL=${interval};COUNT=${count}`] : [],
      };
      event.extendedProperties = { private: {
        resolveSync: '1', resolveKey: key, resolveVersion: fingerprint(JSON.stringify(event)),
      } };
      desired.set(key, event);
    };
    if (!goal.repeat || goal.repeat === 'flex') {
      const monday = weekFor(start);
      if (dateKey(monday) !== goal.start) {
        add('first', start, 7, goal.start);
        add('repeat', addDays(monday, 7), 7);
      } else add('repeat', start, 7);
    } else {
      const step = goal.repeat === 'weekly' ? 7 : repeatStep(goal);
      if (!Number.isSafeInteger(step) || step < 1) continue;
      for (let day = start; dateKey(day) <= last; day = addDays(day, 1)) {
        if (occurrenceKey(goal, day, last)) {
          add('repeat', day, step);
          break;
        }
        if (dateKey(day) === dateKey(addDays(start, 6))) break;
      }
    }
  }
  return desired;
}

export async function createCalendarSync(db, { exchangeGoogleToken, openCalendarToken, sealCalendarToken, enabled }) {
  await db.exec(`
    CREATE TABLE IF NOT EXISTS calendar_exports (
      account INTEGER PRIMARY KEY REFERENCES accounts(id),
      subject TEXT NOT NULL,
      credential TEXT,
      calendar_id TEXT,
      enabled INTEGER NOT NULL DEFAULT 1,
      revision INTEGER NOT NULL DEFAULT 1,
      synced_revision INTEGER NOT NULL DEFAULT 0,
      retry_at INTEGER NOT NULL DEFAULT 0,
      error TEXT
    );
    CREATE TRIGGER IF NOT EXISTS calendar_exports_tracker_changed
    AFTER UPDATE OF tracker ON accounts WHEN OLD.tracker <> NEW.tracker
    BEGIN
      UPDATE calendar_exports SET revision = revision + 1 WHERE account = NEW.id AND enabled = 1;
    END;
  `);
  const get = db.prepare('SELECT * FROM calendar_exports WHERE account = ?');
  let sweeping = false;

  async function status(account) {
    const job = await get.get(account);
    return {
      enabled: Boolean(job?.enabled),
      authorized: Boolean(job?.credential),
      pending: Boolean(job?.enabled && job.revision !== job.synced_revision),
      error: job?.error || '',
    };
  }

  async function configure(account, subject, token) {
    await db.prepare(`
      INSERT INTO calendar_exports (account, subject, credential) VALUES (?, ?, ?)
      ON CONFLICT(account) DO UPDATE SET
      calendar_id = CASE WHEN subject = excluded.subject THEN calendar_id ELSE NULL END,
      subject = excluded.subject, credential = excluded.credential, enabled = 1,
      revision = revision + 1, retry_at = 0, error = NULL
    `).run(account, subject, sealCalendarToken(token));
    kick();
  }

  async function toggle(account, turnOn) {
    if (turnOn && !(await get.get(account))?.credential) return false;
    await db.prepare(`
      UPDATE calendar_exports SET enabled = ?, revision = revision + 1, retry_at = 0, error = NULL WHERE account = ?
    `).run(Number(turnOn), account);
    if (turnOn) kick();
    return true;
  }

  async function sync(job) {
    const current = async () => {
      const latest = await get.get(job.account);
      return latest?.enabled && latest.credential === job.credential;
    };
    const expire = async () => {
      await db.prepare(`
        UPDATE calendar_exports SET credential = NULL, enabled = 0, error = ?
        WHERE account = ? AND credential = ? AND enabled = 1
      `).run('Google access expired. Turn sync on to reconnect.', job.account, job.credential);
    };
    try {
      let refreshToken;
      try { refreshToken = openCalendarToken(job.credential); }
      catch { await expire(); return; }
      const reply = await exchangeGoogleToken({ grant_type: 'refresh_token', refresh_token: refreshToken });
      const grant = await reply.json();
      if (grant.error === 'invalid_grant') { await expire(); return; }
      if (!reply.ok || !grant.access_token || (grant.scope && !grant.scope.split(' ').includes(scope))) {
        throw new Error('Token exchange failed');
      }
      const google = (url, method = 'GET', body) => fetch(url, {
        method, redirect: 'error', signal: AbortSignal.timeout(10_000),
        headers: { Authorization: 'Bearer ' + grant.access_token, 'Content-Type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body),
      });

      if (!await current()) return;
      let calendar = job.calendar_id;
      if (!calendar) {
        const response = await google(calendarApi, 'POST', { summary: 'Resolve' });
        if (!response.ok) throw new Error('Calendar creation failed');
        const created = await response.json();
        if (!created.id) throw new Error('Calendar ID missing');
        calendar = created.id;
        await db.prepare('UPDATE calendar_exports SET calendar_id = ? WHERE account = ? AND subject = ? AND calendar_id IS NULL')
          .run(calendar, job.account, job.subject);
      }

      const eventsUrl = calendarApi + '/' + encodeURIComponent(calendar) + '/events';
      const list = new URL(eventsUrl);
      list.searchParams.set('privateExtendedProperty', 'resolveSync=1');
      list.searchParams.set('fields', 'nextPageToken,items(id,extendedProperties/private)');
      const remote = [];
      let page;
      do {
        if (!await current()) return;
        if (page) list.searchParams.set('pageToken', page);
        const response = await google(list);
        if (response.status === 404 || response.status === 410) {
          await db.prepare('UPDATE calendar_exports SET calendar_id = NULL WHERE account = ? AND calendar_id = ? AND credential = ?')
            .run(job.account, calendar, job.credential);
          throw new Error('Calendar removed');
        }
        if (!response.ok) throw new Error('Calendar listing failed');
        const result = await response.json();
        remote.push(...(result.items || []));
        page = result.nextPageToken;
      } while (page);

      const desired = scheduleEvents(JSON.parse(job.tracker));
      for (const event of remote) {
        const properties = event.extendedProperties?.private;
        if (properties?.resolveSync !== '1') continue;
        if (!await current()) return;
        const replacement = desired.get(properties.resolveKey);
        const eventUrl = eventsUrl + '/' + encodeURIComponent(event.id);
        if (!replacement) {
          const response = await google(eventUrl, 'DELETE');
          if (!response.ok && ![404, 410].includes(response.status)) throw new Error('Event deletion failed');
        } else {
          if (properties.resolveVersion !== replacement.extendedProperties.private.resolveVersion) {
            const response = await google(eventUrl, 'PATCH', replacement);
            if (!response.ok) throw new Error('Event update failed');
          }
          desired.delete(properties.resolveKey);
        }
      }
      for (const event of desired.values()) {
        if (!await current()) return;
        const response = await google(eventsUrl, 'POST', event);
        if (!response.ok) throw new Error('Event creation failed');
      }
      await db.prepare(`
        UPDATE calendar_exports SET synced_revision = ?, retry_at = 0, error = NULL
        WHERE account = ? AND credential = ? AND enabled = 1
      `).run(job.revision, job.account, job.credential);
    } catch {
      await db.prepare(`
        UPDATE calendar_exports SET retry_at = ?, error = ?
        WHERE account = ? AND credential = ? AND enabled = 1
      `).run(Date.now() + 60_000, 'Google Calendar sync paused after an error. Resolve will retry.', job.account, job.credential);
    }
  }

  async function sweep() {
    if (sweeping) return;
    sweeping = true;
    try {
      const jobs = await db.prepare(`
        SELECT calendar_exports.*, accounts.tracker FROM calendar_exports JOIN accounts ON accounts.id = calendar_exports.account
        WHERE enabled = 1 AND credential IS NOT NULL AND revision <> synced_revision AND retry_at <= ?
      `).all(Date.now());
      for (const job of jobs) await sync(job);
    } catch (error) {
      console.error('Calendar sync queue failed:', error.message);
    } finally {
      sweeping = false;
    }
  }

  let pending;
  function kick() {
    if (!enabled || pending) return;
    pending = setTimeout(() => {
      pending = undefined;
      void sweep();
    }, 100);
    pending.unref();
  }
  if (enabled) {
    setInterval(sweep, 30_000).unref();
    kick();
  }
  return { status, configure, toggle, kick };
}
