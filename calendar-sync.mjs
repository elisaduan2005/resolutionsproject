import { createHash } from 'node:crypto';
import { checkInCount, addDays, dateKey, endDate, occurrenceKey, parseDate, repeatStep, weekFor } from './public/schedule.js';

const scope = 'https://www.googleapis.com/auth/calendar.app.created';
export const calendarSyncScopes = 'openid ' + scope;
const calendarApi = 'https://www.googleapis.com/calendar/v3/calendars';
const fingerprint = value => createHash('sha256').update(value).digest('hex');

export function scheduleEvents({ goals, checks }) {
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
      if (day > through) return;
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
    // Backfill logged dates outside the recurring series without duplicating scheduled days.
    const history = checks?.[goal.id];
    for (const [field, value] of Object.entries(history || {})) {
      const day = field.startsWith('day:') ? field.slice(4) : value;
      if (typeof day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(day)) continue;
      const date = parseDate(day);
      const monday = dateKey(weekFor(date));
      if (dateKey(date) !== day || !checkInCount(history, day, monday)) continue;
      const scheduled = !goal.repeat || goal.repeat === 'flex'
        ? day >= goal.start && day <= last && (day === goal.start || day === monday)
        : occurrenceKey(goal, date, last);
      if (!scheduled) add('logged:' + day, date, 1, day);
    }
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

function isScheduledDate(event, day) {
  const rule = event.recurrence[0]?.match(/INTERVAL=(\d+);COUNT=(\d+)/);
  if (!rule) return false;
  const index = (Date.parse(day) - Date.parse(event.start.date)) / 86_400_000 / Number(rule[1]);
  return Number.isInteger(index) && index >= 0 && index < Number(rule[2]);
}

export async function createCalendarSync(db, { hiddenPersonal, exchangeGoogleToken, openCalendarToken, sealCalendarToken, enabled }) {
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
  const columns = await db.prepare('PRAGMA table_info(calendar_exports)').all();
  for (const field of ['restore_revision INTEGER', 'receipt TEXT', 'destination_email TEXT']) {
    if (!columns.some(column => column.name === field.split(' ')[0])) {
      await db.exec('ALTER TABLE calendar_exports ADD COLUMN ' + field);
    }
  }
  if (hiddenPersonal) {
    // Reconcile already-connected accounts once, and handle older open clients.
    await db.exec(`
      CREATE TABLE IF NOT EXISTS calendar_hidden_reconciled(account INTEGER PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE);
      UPDATE calendar_exports SET revision=revision+1
        WHERE enabled=1 AND account IN (SELECT account FROM hidden_completions)
        AND account NOT IN (SELECT account FROM calendar_hidden_reconciled);
      INSERT OR IGNORE INTO calendar_hidden_reconciled SELECT account FROM hidden_completions;
      CREATE TRIGGER IF NOT EXISTS calendar_hide_completed AFTER INSERT ON hidden_completions BEGIN
        UPDATE calendar_exports SET revision=revision+1 WHERE enabled=1 AND account=NEW.account;
      END;
      CREATE TRIGGER IF NOT EXISTS calendar_unhide_completed AFTER DELETE ON hidden_completions BEGIN
        UPDATE calendar_exports SET revision=revision+1 WHERE enabled=1 AND account=OLD.account;
      END;
    `);
  }
  const get = db.prepare('SELECT * FROM calendar_exports WHERE account = ?');
  let sweeping = false;

  async function status(account) {
    const job = await get.get(account);
    return {
      enabled: Boolean(job?.enabled),
      authorized: Boolean(job?.credential),
      pending: Boolean(job?.enabled && job.revision !== job.synced_revision),
      error: job?.error || '',
      receipt: job?.receipt ? JSON.parse(job.receipt) : null,
    };
  }

  async function configure(account, subject, token, destination = null) {
    await db.prepare(`
      INSERT INTO calendar_exports (account, subject, credential, destination_email) VALUES (?, ?, ?, ?)
      ON CONFLICT(account) DO UPDATE SET
      calendar_id = CASE WHEN subject = excluded.subject THEN calendar_id ELSE NULL END,
      destination_email = excluded.destination_email, subject = excluded.subject, credential = excluded.credential, enabled = 1, receipt = NULL, restore_revision = NULL,
      revision = revision + 1, retry_at = 0, error = NULL
    `).run(account, subject, sealCalendarToken(token), destination);
  }

  async function toggle(account, turnOn, restore = false) {
    if (turnOn && !(await get.get(account))?.credential) return false;
    await db.prepare(`
      UPDATE calendar_exports SET enabled = ?, receipt = NULL, restore_revision = CASE WHEN ? THEN revision + 1 END, revision = revision + 1, retry_at = 0, error = NULL WHERE account = ?
    `).run(Number(turnOn), Number(turnOn && restore), account);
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
      async function listEvents() {
        // Cancelled instances can lack private properties. Match them by their managed parent.
        const list = new URL(eventsUrl);
        list.searchParams.set('fields', 'nextPageToken,items(id,status,recurringEventId,originalStartTime,start,htmlLink,extendedProperties/private)');
        const events = [];
        let page;
        do {
          if (page) list.searchParams.set('pageToken', page);
          const response = await google(list);
          if (response.status === 404 || response.status === 410) {
            await db.prepare('UPDATE calendar_exports SET calendar_id = NULL WHERE account = ? AND calendar_id = ? AND credential = ?')
              .run(job.account, calendar, job.credential);
            throw new Error('Calendar removed');
          }
          if (!response.ok) throw new Error('Calendar listing failed');
          const result = await response.json();
          events.push(...(result.items || []));
          page = result.nextPageToken;
        } while (page);
        return events;
      }
      const remote = await listEvents();
      const tracker = JSON.parse(job.tracker);
      if (hiddenPersonal) {
        const hidden = new Map(await hiddenPersonal(job.account));
        tracker.goals = tracker.goals.filter(goal => !hidden.has(goal?.id) || hidden.get(goal.id) !== endDate(goal));
      }
      const desired = scheduleEvents(tracker);
      const expected = new Set(desired.keys());
      const parents = new Map();
      for (const event of remote) {
        if (event.recurringEventId || event.status === 'cancelled') continue;
        const properties = event.extendedProperties?.private;
        if (properties?.resolveSync !== '1') continue;
        if (!await current()) return;
        const replacement = desired.get(properties.resolveKey);
        const eventUrl = eventsUrl + '/' + encodeURIComponent(event.id);
        if (!replacement) {
          const response = await google(eventUrl, 'DELETE');
          if (!response.ok && ![404, 410].includes(response.status)) throw new Error('Event deletion failed');
        } else {
          parents.set(event.id, replacement);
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
      const missing = remote.filter(event => event.status === 'cancelled' && parents.has(event.recurringEventId));
      const restored = new Set();
      if (job.restore_revision) {
        for (const event of missing) {
          if (!await current()) return;
          const day = event.originalStartTime?.date;
          const parent = parents.get(event.recurringEventId);
          if (!day || !isScheduledDate(parent, day)) continue;
          const response = await google(eventsUrl + '/' + encodeURIComponent(event.id), 'PATCH', {
            status:'confirmed', summary:parent.summary, start:{ date:day },
            end:{ date:dateKey(addDays(parseDate(day), 1)) }, transparency:'transparent'
          });
          if (!response.ok) throw new Error('Date restoration failed');
          restored.add(event.id);
        }
      }
      const verified = await listEvents();
      const synced = verified.filter(event => !event.recurringEventId && event.status !== 'cancelled' &&
        event.extendedProperties?.private?.resolveSync === '1' && expected.has(event.extendedProperties.private.resolveKey));
      if (new Set(synced.map(event => event.extendedProperties.private.resolveKey)).size !== expected.size ||
          verified.some(event => !event.recurringEventId && event.status !== 'cancelled' &&
            event.extendedProperties?.private?.resolveSync === '1' &&
            !expected.has(event.extendedProperties.private.resolveKey)) ||
          verified.some(event => event.status === 'cancelled' && restored.has(event.id))) {
        throw new Error('Calendar verification failed');
      }
      // Select Resolve when explicitly enabled or resynced. Ordinary tracker saves
      // must respect later visibility changes in Google Calendar.
      let visibilityError = Boolean(job.receipt && JSON.parse(job.receipt).visibilityError);
      if (!job.receipt || !job.calendar_id) {
        if (!await current()) return;
        const entry = 'https://www.googleapis.com/calendar/v3/users/me/calendarList/' + encodeURIComponent(calendar);
        try {
          const response = await google(entry, 'PATCH', { selected:true, hidden:false });
          const result = response.ok && await response.json();
          visibilityError = !result || result.selected !== true || result.hidden === true;
        } catch {
          // Event verification already succeeded. Surface list errors separately.
          visibilityError = true;
        }
      }
      const receipt = JSON.stringify({ visibilityError, count:expected.size, restored:restored.size, at:Date.now(),
        link:synced.find(event => event.htmlLink?.startsWith('https://www.google.com/calendar/') ||
          event.htmlLink?.startsWith('https://calendar.google.com/'))?.htmlLink });
      await db.prepare(`
        UPDATE calendar_exports SET synced_revision = ?, retry_at = 0, error = NULL, receipt = ?,
          restore_revision = CASE WHEN restore_revision > ? THEN restore_revision END
        WHERE account = ? AND credential = ? AND enabled = 1 AND revision = ?
      `).run(job.revision, receipt, job.revision, job.account, job.credential, job.revision);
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
