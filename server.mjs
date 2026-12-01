import { createServer } from 'node:http';
import { createCipheriv, createDecipheriv, createHash, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { mkdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { calendarSyncScopes, createCalendarSync } from './calendar-sync.mjs';
import { createFriends } from './friends.mjs';

const dataDir = process.env.DATA_DIR || fileURLToPath(new URL('./data/', import.meta.url));
mkdirSync(dataDir, { recursive: true });
const db = new DatabaseSync(resolve(dataDir, 'tracker.sqlite'));
db.exec(`
  PRAGMA foreign_keys = ON;
  CREATE TABLE IF NOT EXISTS accounts (id INTEGER PRIMARY KEY, email TEXT UNIQUE, salt TEXT, password TEXT, tracker TEXT DEFAULT '{"goals":[],"checks":{}}', theme TEXT NOT NULL DEFAULT 'white');
  CREATE TABLE IF NOT EXISTS google_accounts (subject TEXT PRIMARY KEY, account INTEGER UNIQUE REFERENCES accounts(id));
  CREATE TABLE IF NOT EXISTS google_flows (state TEXT PRIMARY KEY, verifier TEXT, expires INTEGER);
  CREATE TABLE IF NOT EXISTS sessions (token TEXT PRIMARY KEY, account INTEGER REFERENCES accounts(id), expires INTEGER);
  CREATE TABLE IF NOT EXISTS calendar_flows (state TEXT PRIMARY KEY, verifier TEXT, expires INTEGER, session TEXT NOT NULL, purpose TEXT NOT NULL DEFAULT 'read');
  CREATE TABLE IF NOT EXISTS calendar_connections (account INTEGER PRIMARY KEY REFERENCES accounts(id), credential TEXT NOT NULL);
`);
if (!db.prepare('PRAGMA table_info(accounts)').all().some(column => column.name === 'theme')) {
  db.exec("ALTER TABLE accounts ADD COLUMN theme TEXT NOT NULL DEFAULT 'white'");
}

if (!db.prepare('PRAGMA table_info(calendar_flows)').all().some(column => column.name === 'purpose')) {
  db.exec("ALTER TABLE calendar_flows ADD COLUMN purpose TEXT NOT NULL DEFAULT 'read'");
}

const friends = createFriends(db);
const friendActions = new Set(['username', 'invite', 'request', 'join', 'accept', 'decline', 'cancel', 'share', 'new-resolution']);
const assets = new Map([['/', ['index.html', 'text/html']], ['/style.css', ['style.css', 'text/css']], ['/app.js', ['app.js', 'text/javascript']], ['/schedule.js', ['schedule.js', 'text/javascript']], ['/friends.js', ['friends.js', 'text/javascript']]]);
const themes = new Set(['white', 'pink', 'lavender', 'mint', 'blue', 'peach']);
const accountSession = account => ({ email: account.email, tracker: JSON.parse(account.tracker), theme: account.theme });
const hash = value => createHash('sha256').update(value).digest('hex');
const lifetime = 60 * 60 * 24 * 30;
const sessionCookie = (token, age) => `resolve_session=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${age}${process.env.COOKIE_SECURE === '1' ? '; Secure' : ''}`;
const json = (res, status, data, headers = {}) => {
  res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...headers });
  res.end(JSON.stringify(data));
};

const { GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, GOOGLE_REDIRECT_URI } = process.env;
const googleRedirect = GOOGLE_REDIRECT_URI || 'http://localhost:3000/auth/google/callback';
const googleEnabled = Boolean(GOOGLE_CLIENT_ID && GOOGLE_CLIENT_SECRET);
const secure = process.env.COOKIE_SECURE === '1' ? '; Secure' : '';
const googleCookie = (state, age) => `resolve_google=${state}; Path=/auth/google; HttpOnly; SameSite=Lax; Max-Age=${age}${secure}`;
const calendarScope = 'https://www.googleapis.com/auth/calendar.events.owned.readonly';
const calendarKey = googleEnabled ? scryptSync(GOOGLE_CLIENT_SECRET, 'resolve-calendar-credentials', 32) : null;

function sealCalendarToken(token) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', calendarKey, iv);
  const encrypted = Buffer.concat([cipher.update(token, 'utf8'), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), encrypted]).toString('base64url');
}

function openCalendarToken(credential) {
  const packed = Buffer.from(credential, 'base64url');
  const cipher = createDecipheriv('aes-256-gcm', calendarKey, packed.subarray(0, 12));
  cipher.setAuthTag(packed.subarray(12, 28));
  return Buffer.concat([cipher.update(packed.subarray(28)), cipher.final()]).toString('utf8');
}

function exchangeGoogleToken(parameters) {
  return fetch('https://oauth2.googleapis.com/token', {
    method: 'POST', signal: AbortSignal.timeout(10_000),
    body: new URLSearchParams({ client_id: GOOGLE_CLIENT_ID, client_secret: GOOGLE_CLIENT_SECRET, ...parameters }),
  });
}

const calendarSync = createCalendarSync(db, { exchangeGoogleToken, openCalendarToken, sealCalendarToken, enabled: googleEnabled });
const activeAccount = token => db.prepare('SELECT account FROM sessions WHERE token = ? AND expires > ?').get(token, Date.now())?.account;
const matchesAccount = (req, account) => account && encodeURIComponent(account.email) === req.headers['x-resolve-account'];

function startSession(user, previousToken) {
  const token = randomBytes(32).toString('hex');
  db.prepare('DELETE FROM sessions WHERE expires <= ? OR token = ?').run(Date.now(), previousToken ? hash(previousToken) : '');
  db.prepare('INSERT INTO sessions VALUES (?, ?, ?)').run(hash(token), user.id, Date.now() + lifetime * 1000);
  return sessionCookie(token, lifetime);
}

function redirect(res, location, cookies = []) {
  res.writeHead(303, { Location: location, 'Set-Cookie': cookies, 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' });
  res.end();
}

async function googleAuth(req, res, url, previousToken) {
  const cleared = googleCookie('', 0);
  const failure = () => redirect(res, '/?googleError=1', [cleared]);
  if (!googleEnabled) return failure();
  if (url.pathname !== '/auth/google/callback') {
    const publishing = url.pathname === '/auth/google/calendar/sync';
    const connectingCalendar = publishing || url.pathname === '/auth/google/calendar';
    const purpose = publishing ? 'sync' : 'read';
    const session = previousToken && hash(previousToken);
    if (connectingCalendar) {
      const account = session && db.prepare('SELECT email FROM accounts WHERE id = ?').get(activeAccount(session) ?? null);
      if (!matchesAccount(req, account)) return json(res, 401, { error: 'Sign in again to connect your calendar.' });
    }
    const state = randomBytes(32).toString('hex');
    const verifier = randomBytes(32).toString('base64url');
    db.prepare('DELETE FROM google_flows WHERE expires <= ?').run(Date.now());
    if (connectingCalendar) {
      db.prepare('DELETE FROM calendar_flows WHERE expires <= ? OR (session = ? AND purpose = ?)').run(Date.now(), session, purpose);
      db.prepare('INSERT INTO calendar_flows (state, verifier, expires, session, purpose) VALUES (?, ?, ?, ?, ?)')
        .run(hash(state), verifier, Date.now() + 600_000, session, purpose);
    } else {
      db.prepare('INSERT INTO google_flows VALUES (?, ?, ?)').run(hash(state), verifier, Date.now() + 600_000);
    }
    const authorize = new URL('https://accounts.google.com/o/oauth2/v2/auth');
    authorize.search = new URLSearchParams({
      client_id: GOOGLE_CLIENT_ID, redirect_uri: googleRedirect, response_type: 'code',
      scope: publishing ? calendarSyncScopes : connectingCalendar ? calendarScope : 'openid email',
      state, prompt: connectingCalendar ? 'consent select_account' : 'select_account', code_challenge_method: 'S256',
      code_challenge: createHash('sha256').update(verifier).digest('base64url'),
    });
    if (connectingCalendar) {
      authorize.searchParams.set('access_type', 'offline');
      return json(res, 200, { url: authorize.href }, { 'Set-Cookie': googleCookie(state, 600) });
    }
    return redirect(res, authorize.href, [googleCookie(state, 600)]);
  }
  const state = /(?:^|;\s*)resolve_google=([a-f0-9]{64})(?:;|$)/.exec(req.headers.cookie || '')?.[1];
  if (!state || state !== url.searchParams.get('state')) return failure();
  const calendarFlow = db.prepare('SELECT * FROM calendar_flows WHERE state = ?').get(hash(state));
  if (calendarFlow) return connectCalendar(res, url, calendarFlow, previousToken, cleared);
  const flow = db.prepare('DELETE FROM google_flows WHERE state = ? RETURNING verifier, expires').get(hash(state));
  const code = url.searchParams.get('code');
  if (!flow || flow.expires <= Date.now() || !code) return failure();
  try {
    const tokenReply = await exchangeGoogleToken({
      code, redirect_uri: googleRedirect, grant_type: 'authorization_code', code_verifier: flow.verifier,
    });
    if (!tokenReply.ok) return failure();
    const { access_token: accessToken } = await tokenReply.json();
    if (typeof accessToken !== 'string' || !accessToken) return failure();
    const profileReply = await fetch('https://openidconnect.googleapis.com/v1/userinfo', {
      headers: { Authorization: 'Bearer ' + accessToken }, signal: AbortSignal.timeout(10_000),
    });
    if (!profileReply.ok) return failure();
    const profile = await profileReply.json();
    if (profile.email_verified !== true || typeof profile.email !== 'string' || typeof profile.sub !== 'string') return failure();
    const email = profile.email.toLowerCase();
    let user = db.prepare('SELECT accounts.* FROM google_accounts JOIN accounts ON accounts.id = google_accounts.account WHERE subject = ?').get(profile.sub);
    if (!user) {
      if (db.prepare('SELECT id FROM accounts WHERE email = ?').get(email)) {
        return redirect(res, '/?googleError=existing', [cleared]);
      }
      db.exec('BEGIN');
      try {
        user = db.prepare('INSERT INTO accounts (email) VALUES (?) RETURNING id').get(email);
        db.prepare('INSERT INTO google_accounts VALUES (?, ?)').run(profile.sub, user.id);
        db.exec('COMMIT');
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
    }
    return redirect(res, '/', [cleared, startSession(user, previousToken)]);
  } catch {
    return failure();
  }
}

async function connectCalendar(res, url, flow, previousToken, cleared) {
  const publishing = flow.purpose === 'sync';
  const failure = () => redirect(res, publishing ? '/?calendarSyncError=1' : '/?calendarError=1', [cleared]);
  const code = url.searchParams.get('code');
  if (!code || flow.expires <= Date.now() || !activeAccount(flow.session) ||
      (previousToken && hash(previousToken) !== flow.session)) return failure();
  try {
    const reply = await exchangeGoogleToken({
      code, redirect_uri: googleRedirect, grant_type: 'authorization_code', code_verifier: flow.verifier,
    });
    if (!reply.ok) return failure();
    const { refresh_token: token, access_token: accessToken, scope } = await reply.json();
    const required = publishing ? calendarSyncScopes : calendarScope;
    if (typeof token !== 'string' || !token || !required.split(' ').every(value => scope?.split(' ').includes(value))) return failure();
    let subject;
    if (publishing) {
      if (!accessToken) return failure();
      const profile = await fetch('https://openidconnect.googleapis.com/v1/userinfo', {
        headers: { Authorization: 'Bearer ' + accessToken }, signal: AbortSignal.timeout(10_000),
      });
      if (!profile.ok) return failure();
      ({ sub: subject } = await profile.json());
      if (typeof subject !== 'string' || !subject) return failure();
    }
    const account = activeAccount(flow.session);
    if (!account) return failure();
    if (!db.prepare('DELETE FROM calendar_flows WHERE state = ?').run(flow.state).changes) return failure();
    if (publishing) calendarSync.configure(account, subject, token);
    else {
      db.prepare('INSERT INTO calendar_connections VALUES (?, ?) ON CONFLICT(account) DO UPDATE SET credential = excluded.credential')
        .run(account, sealCalendarToken(token));
    }
    return redirect(res, '/?calendar=1', [cleared]);
  } catch {
    return failure();
  }
}

async function calendarEvents(res, account, session, timeMin, timeMax) {
  const connection = db.prepare('SELECT credential FROM calendar_connections WHERE account = ?');
  const credential = connection.get(account.id)?.credential;
  if (!googleEnabled || !credential) return json(res, 200, { connected: false });
  const reconnect = () => {
    db.prepare('DELETE FROM calendar_connections WHERE account = ? AND credential = ?').run(account.id, credential);
    return json(res, 200, { connected: false, expired: true });
  };
  const unavailable = () => json(res, 502, { error: 'Google Calendar could not refresh. Resolve will try again.' });
  try {
    let refreshToken;
    try { refreshToken = openCalendarToken(credential); }
    catch { return reconnect(); }
    const reply = await exchangeGoogleToken({ grant_type: 'refresh_token', refresh_token: refreshToken });
    const grant = await reply.json();
    if (grant.error === 'invalid_grant') return reconnect();
    if (!reply.ok || !grant.access_token) return unavailable();

    const url = new URL('https://www.googleapis.com/calendar/v3/calendars/primary/events');
    url.search = new URLSearchParams({
      timeMin, timeMax,
      singleEvents: 'true', orderBy: 'startTime', maxResults: '50',
      fields: 'nextPageToken,items(summary,start(date,dateTime),end(date,dateTime))',
    });
    const signal = AbortSignal.timeout(10_000);
    const events = [];
    let page;
    do {
      if (page) url.searchParams.set('pageToken', page);
      const result = await fetch(url, { headers: { Authorization: 'Bearer ' + grant.access_token }, signal });
      if (!result.ok) return unavailable();
      const { items = [], nextPageToken } = await result.json();
      events.push(...items);
      page = nextPageToken;
    } while (page && events.length < 50);
    if (activeAccount(session) !== account.id || connection.get(account.id)?.credential !== credential) {
      return json(res, 409, { error: 'The calendar connection changed. Resolve will try again.' });
    }
    return json(res, 200, { connected: true, events: events.slice(0, 50), more: Boolean(page || events.length > 50) });
  } catch {
    return unavailable();
  }
}

createServer(async (req, res) => {
  const path = req.url.split('?')[0];
  const asset = assets.get(path);
  if (req.method === 'GET' && asset) {
    res.writeHead(200, { 'Content-Type': asset[1] + '; charset=utf-8', 'X-Content-Type-Options': 'nosniff' });
    return res.end(readFileSync(new URL('./public/' + asset[0], import.meta.url)));
  }
  try {
    const token = /(?:^|;\s*)resolve_session=([a-f0-9]{64})(?:;|$)/.exec(req.headers.cookie || '')?.[1];
    if (req.method === 'GET' && ['/auth/google', '/auth/google/callback', '/auth/google/calendar', '/auth/google/calendar/sync'].includes(path)) {
      return await googleAuth(req, res, new URL(req.url, 'http://localhost'), token);
    }
    const account = token && db.prepare('SELECT accounts.* FROM sessions JOIN accounts ON accounts.id = sessions.account WHERE token = ? AND expires > ?').get(hash(token), Date.now());
    const friendAction = path.startsWith('/api/friends/') ? path.slice('/api/friends/'.length) : '';
    if (req.method === 'GET' && path === '/api/friends') {
      if (!matchesAccount(req, account)) return json(res, 401, { error: 'Sign in to see your friends.' });
      const invite = req.headers['x-resolve-friend-invite'];
      const { status, body } = friends.list(account.id, invite);
      return json(res, status, body);
    }
    if (req.method === 'GET' && path === '/api/friends/resolutions') {
      if (!matchesAccount(req, account)) return json(res, 401, { error: 'Sign in to see shared resolutions.' });
      const friend = new URL(req.url, 'http://localhost').searchParams.get('friend');
      const { status, body } = friends.sharedResolutions(account.id, Number(friend));
      return json(res, status, body);
    }
    if (req.method === 'GET' && path === '/api/session') {
      return json(res, 200, { googleEnabled, ...(account ? accountSession(account) : {}) });
    }
    if (req.method === 'GET' && path === '/api/calendar/sync') {
      if (!matchesAccount(req, account)) return json(res, 401, { error: 'Sign in again to manage calendar sync.' });
      return json(res, 200, calendarSync.status(account.id));
    }
    if (req.method === 'GET' && path === '/api/calendar') {
      if (!matchesAccount(req, account)) {
        return json(res, 401, { error: 'Sign in again to view your calendar.' });
      }
      const parameters = new URL(req.url, 'http://localhost').searchParams;
      const start = Date.parse(parameters.get('start'));
      const end = Date.parse(parameters.get('end'));
      const days = (end - start) / 86_400_000;
      if (!(days >= 6 && days <= 8)) return json(res, 400, { error: 'Choose a valid calendar week.' });
      return await calendarEvents(res, account, hash(token), new Date(start).toISOString(), new Date(end).toISOString());
    }
    if (req.method !== 'POST' || (!friendActions.has(friendAction) &&
        !['/api/register', '/api/login', '/api/logout', '/api/tracker', '/api/theme', '/api/calendar/disconnect', '/api/calendar/sync'].includes(path))) {
      return json(res, 404, { error: 'Page not found.' });
    }
    if (req.headers['content-type']?.split(';')[0] !== 'application/json' || req.headers['sec-fetch-site'] === 'cross-site') return json(res, 415, { error: 'Expected a JSON request.' });
    let body = '';
    for await (const chunk of req) {
      body += chunk;
      if (body.length > 250_000) return json(res, 413, { error: 'This tracker is too large to save.' });
    }
    let data;
    try { data = JSON.parse(body); } catch { return json(res, 400, { error: 'Invalid request.' }); }
    if (!data || typeof data !== 'object') return json(res, 400, { error: 'Invalid request.' });
    if (friendActions.has(friendAction)) {
      if (!matchesAccount(req, account) || activeAccount(hash(token)) !== account.id) {
        return json(res, 401, { error: 'Sign in again to add friends.' });
      }
      const { status, body } = friends.update(account.id, friendAction, data);
      if (friendAction === 'new-resolution' && status === 200) calendarSync.kick();
      return json(res, status, body);
    }
    if (path === '/api/calendar/sync') {
      if (!matchesAccount(req, account) || activeAccount(hash(token)) !== account.id) {
        return json(res, 401, { error: 'Sign in again to manage calendar sync.' });
      }
      if (!googleEnabled || typeof data.enabled !== 'boolean') return json(res, 400, { error: 'Calendar sync is unavailable.' });
      if (!data.enabled) {
        db.prepare("DELETE FROM calendar_flows WHERE purpose = 'sync' AND session IN (SELECT token FROM sessions WHERE account = ?)").run(account.id);
      }
      if (!calendarSync.toggle(account.id, data.enabled)) return json(res, 200, { needsConsent: true });
      return json(res, 200, calendarSync.status(account.id));
    }
    if (path === '/api/calendar/disconnect') {
      if (!account || account.email !== data.email || activeAccount(hash(token)) !== account.id) {
        return json(res, 401, { error: 'Sign in again to disconnect your calendar.' });
      }
      db.prepare('DELETE FROM calendar_connections WHERE account = ?').run(account.id);
      db.prepare("DELETE FROM calendar_flows WHERE purpose = 'read' AND session IN (SELECT token FROM sessions WHERE account = ?)").run(account.id);
      return json(res, 200, {});
    }
    if (path === '/api/logout') {
      if (token) db.prepare('DELETE FROM sessions WHERE token = ?').run(hash(token));
      return json(res, 200, {}, { 'Set-Cookie': sessionCookie('', 0) });
    }
    if (path === '/api/theme') {
      if (!account || account.email !== data.email) return json(res, 401, { error: 'Sign in to this account again to save its theme.' });
      if (!themes.has(data.theme)) return json(res, 400, { error: 'Invalid theme.' });
      db.prepare('UPDATE accounts SET theme = ? WHERE id = ?').run(data.theme, account.id);
      return json(res, 200, {});
    }
    if (path === '/api/tracker') {
      if (!account || activeAccount(hash(token)) !== account.id ||
          (req.headers['x-resolve-account'] && !matchesAccount(req, account))) {
        return json(res, 401, { error: 'Please sign in again to save.' });
      }
      if (!Array.isArray(data.goals) || !data.checks || typeof data.checks !== 'object') return json(res, 400, { error: 'Invalid tracker.' });
      db.prepare('UPDATE accounts SET tracker = ? WHERE id = ?').run(JSON.stringify(data), account.id);
      calendarSync.kick();
      return json(res, 200, {});
    }
    const email = typeof data.email === 'string' ? data.email.trim().toLowerCase() : '';
    const password = data.password;
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254 || typeof password !== 'string' || password.length < 8 || password.length > 128) {
      return json(res, 400, { error: 'Enter a valid email and a password with 8–128 characters.' });
    }
    let user = db.prepare('SELECT * FROM accounts WHERE email = ?').get(email);
    if (path === '/api/register') {
      if (user) return json(res, 409, { error: 'An account with this email already exists.' });
      const salt = randomBytes(16).toString('hex');
      db.prepare('INSERT INTO accounts (email, salt, password) VALUES (?, ?, ?)').run(email, salt, scryptSync(password, salt, 64).toString('hex'));
      user = db.prepare('SELECT * FROM accounts WHERE email = ?').get(email);
    } else {
      const digest = scryptSync(password, user?.salt || 'missing-account', 64);
      if (!user?.password || !timingSafeEqual(digest, Buffer.from(user.password, 'hex'))) return json(res, 401, { error: 'Email or password is incorrect.' });
    }
    return json(res, 200, accountSession(user), { 'Set-Cookie': startSession(user, token) });
  } catch (error) {
    console.error(error);
    return json(res, 500, { error: 'Something went wrong. Please try again.' });
  }
}).listen(Number(process.env.PORT || 3000), process.env.HOST || '127.0.0.1', function () {
  console.log(`Resolve is running at http://localhost:${this.address().port}`);
});
