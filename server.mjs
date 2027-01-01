import { createServer } from 'node:http';
import { createCipheriv, createDecipheriv, createHash, randomBytes, scrypt, scryptSync, timingSafeEqual } from 'node:crypto';
import { mkdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openDatabase } from './database.mjs';
import { promisify } from 'node:util';
import { calendarSyncScopes, createCalendarSync } from './calendar-sync.mjs';
import { createFriends } from './friends.mjs';
import { createNotificationEmail } from './notification-email.mjs';
import { browserHeaders, clientAddress, createRateLimiter, hexCookie, oauthRedirect, sameOriginRequest } from './security.mjs';

const { GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, GOOGLE_REDIRECT_URI } = process.env;
const onRender = process.env.RENDER === 'true';
const googleEnabled = Boolean(GOOGLE_CLIENT_ID && GOOGLE_CLIENT_SECRET);
const requireHttps = onRender || process.env.COOKIE_SECURE === '1';
const googleRedirect = googleEnabled
  ? oauthRedirect(GOOGLE_REDIRECT_URI || new URL('/auth/google/callback', process.env.RENDER_EXTERNAL_URL || 'http://localhost:3000').href, requireHttps).href
  : '';
const secure = requireHttps || googleRedirect.startsWith('https:');
const securityHeaders = browserHeaders(secure);
const authAttempts = createRateLimiter(15 * 60_000);
const identities = createRateLimiter(15 * 60_000);
const derivePassword = promisify(scrypt);
const dummySalt = randomBytes(16).toString('hex');
let passwordJobs = 0;

const dataDir = process.env.DATA_DIR || fileURLToPath(new URL('./data/', import.meta.url));
const { TURSO_DATABASE_URL: url, TURSO_AUTH_TOKEN: authToken } = process.env;
if (process.env.TURSO_REQUIRED === '1' && (!url || !authToken)) {
  throw new Error('Turso is required. Set TURSO_DATABASE_URL and TURSO_AUTH_TOKEN.');
}
if (!url) mkdirSync(dataDir, { recursive: true });
const db = openDatabase(resolve(dataDir, 'tracker.sqlite'), { url, authToken });
await db.exec(`
  PRAGMA foreign_keys = ON;
  CREATE TABLE IF NOT EXISTS accounts (id INTEGER PRIMARY KEY, email TEXT UNIQUE, salt TEXT, password TEXT, tracker TEXT DEFAULT '{"goals":[],"checks":{}}', theme TEXT NOT NULL DEFAULT 'white');
  CREATE TABLE IF NOT EXISTS feedback_owner (
    account INTEGER PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE
  );
  CREATE TABLE IF NOT EXISTS feedback (
    id INTEGER PRIMARY KEY, message TEXT NOT NULL, reply TEXT, created INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS google_accounts (subject TEXT PRIMARY KEY, account INTEGER UNIQUE REFERENCES accounts(id));
  CREATE TABLE IF NOT EXISTS google_links (
    token TEXT PRIMARY KEY, account INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
    email TEXT NOT NULL, subject TEXT NOT NULL, expires INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS google_flows (state TEXT PRIMARY KEY, verifier TEXT, expires INTEGER, session TEXT);
  CREATE TABLE IF NOT EXISTS sessions (token TEXT PRIMARY KEY, account INTEGER REFERENCES accounts(id), expires INTEGER);
  CREATE TABLE IF NOT EXISTS calendar_flows (state TEXT PRIMARY KEY, verifier TEXT, expires INTEGER, session TEXT NOT NULL, purpose TEXT NOT NULL DEFAULT 'read');
  CREATE TABLE IF NOT EXISTS calendar_connections (account INTEGER PRIMARY KEY REFERENCES accounts(id), credential TEXT NOT NULL);
`);
if (!(await db.prepare('PRAGMA table_info(accounts)').all()).some(column => column.name === 'appearance')) {
  await db.exec("ALTER TABLE accounts ADD COLUMN appearance TEXT NOT NULL DEFAULT 'light'");
}
if (!(await db.prepare('PRAGMA table_info(accounts)').all()).some(column => column.name === 'flower')) {
  await db.exec("ALTER TABLE accounts ADD COLUMN flower TEXT NOT NULL DEFAULT 'Cosmos'");
}
if (!(await db.prepare('PRAGMA table_info(accounts)').all()).some(column => column.name === 'theme')) {
  await db.exec("ALTER TABLE accounts ADD COLUMN theme TEXT NOT NULL DEFAULT 'white'");
}

if (!(await db.prepare('PRAGMA table_info(calendar_flows)').all()).some(column => column.name === 'purpose')) {
  await db.exec("ALTER TABLE calendar_flows ADD COLUMN purpose TEXT NOT NULL DEFAULT 'read'");
}
if (!(await db.prepare('PRAGMA table_info(google_flows)').all()).some(column => column.name === 'session')) {
  await db.exec('ALTER TABLE google_flows ADD COLUMN session TEXT');
}

if (!(await db.prepare('PRAGMA table_info(accounts)').all()).some(column => column.name === 'display_name')) {
  await db.exec("ALTER TABLE accounts ADD COLUMN display_name TEXT NOT NULL DEFAULT ''");
}

const friends = await createFriends(db, {
  enqueueFriendRequestEmail: (sender, recipient) => notificationEmail.enqueueRequest(sender, recipient),
});
const notificationEmail = await createNotificationEmail(db, {
  apiKey: process.env.RESEND_API_KEY,
  from: process.env.RESOLVE_EMAIL_FROM,
  appUrl: process.env.RESOLVE_PUBLIC_URL,
});
const friendActions = new Set(['follow', 'restore-completion', 'restore-resolution', 'hide-completion', 'avatar', 'create-group', 'challenge-chat', 'rename-group', 'delete-group', 'leave-group', 'username', 'invite', 'request', 'join', 'accept', 'decline', 'cancel', 'remove', 'share', 'new-resolution', 'edit-resolution', 'leave-resolution', 'delete-resolution', 'delete-completion', 'answer-resolution', 'messages', 'edit-message', 'delete-message', 'read-messages', 'clear-messages', 'kudos', 'daily-check', 'challenge-check', 'challenge-medals', 'ack-medals']);
const assets = new Map([['/flowers.js', ['flowers.js', 'text/javascript']], ['/ui.js', ['ui.js', 'text/javascript']], ['/flower.svg', ['flower.svg', 'image/svg+xml']], ['/flower-unread.svg', ['flower-unread.svg', 'image/svg+xml']], ['/tour-data.js', ['tour-data.js', 'text/javascript']], ['/profiles.js', ['profiles.js', 'text/javascript']], ['/', ['index.html', 'text/html']], ['/favicon.png', ['favicon.png', 'image/png']], ['/favicon-unread.png', ['favicon-unread.png', 'image/png']], ['/style.css', ['style.css', 'text/css']], ['/app.js', ['app.js', 'text/javascript']], ['/schedule.js', ['schedule.js', 'text/javascript']], ['/medals.js', ['medals.js', 'text/javascript']], ['/friends.js', ['friends.js', 'text/javascript']], ['/friend-messages.js', ['friend-messages.js', 'text/javascript']]]);
assets.set('/privacy', ['privacy.html', 'text/html']);
assets.set('/new-tab-preview.jpg', ['new-tab-preview.jpg', 'image/jpeg']);
assets.set('/support', ['support.html', 'text/html']);
assets.set('/help.css', ['help.css', 'text/css']);
for (const icon of 'maps play youtube googleg gmail drive calendar translate docs sheets meet photos'.split(' ')) {
  assets.set('/google/' + icon + '.png', ['google/' + icon + '.png', 'image/png']);
}
assets.set('/start', ['start.html', 'text/html']);
for (const [file, type] of Object.entries({
  'dm.woff2': 'font/woff2', 'DM-Sans-LICENSE.txt':'text/plain',
  'start.css': 'text/css', 'start.js': 'text/javascript',
  'alpine.jpg': 'image/jpeg', 'coast.jpg': 'image/jpeg', 'lake.jpg': 'image/jpeg',
  'village.jpg':'image/jpeg', 'cabin.jpg':'image/jpeg', 'tulips.jpg':'image/jpeg', 'meadow.jpg':'image/jpeg',
  'city.jpg':'image/jpeg', 'forest.jpg':'image/jpeg', 'flowers.jpg':'image/jpeg',
  'beach.jpg':'image/jpeg', 'paris.jpg':'image/jpeg',
})) assets.set('/' + file, [file, type]);
// Public Chrome Web Store ID. A local unpacked build can override it for testing.
const extensionId = process.env.RESOLVE_EXTENSION_ID ?? 'flindgjejejdnjmdcjloffdnpjemgkno';
const chromeStore = {id:extensionId, published:process.env.RESOLVE_STORE_PUBLISHED !== '0'};
assets.set('/exceljs.js', ['../node_modules/exceljs/dist/exceljs.min.js', 'text/javascript']);
assets.set('/workbook.js', ['workbook.js', 'text/javascript']);
assets.set('/report.css', ['report.css', 'text/css']);
const flowerNames = new Set(['Cosmos','Forget-me-not','Sunflower','Rose','Aster','Lily']);
const themes = new Set(['white', 'pink', 'lavender', 'mint', 'blue', 'peach']);
const feedbackLimit = createRateLimiter(15 * 60_000);
const ownsInbox = async id => Boolean(await db.prepare('SELECT 1 FROM feedback_owner WHERE account=?').get(id));
const accountSession = async account => ({
  hiddenPersonal: await friends.hiddenPersonal(account.id),
  feedbackOwner: await ownsInbox(account.id),
  username: (await db.prepare('SELECT username FROM friend_profiles WHERE account=?').get(account.id))?.username || '',
  hasAvatar: Boolean((await db.prepare('SELECT avatar IS NOT NULL AS present FROM memberships WHERE account=?').get(account.id))?.present),
  email: account.email, tracker: JSON.parse(account.tracker), theme: account.theme, appearance: account.appearance, flower: account.flower === 'Poppy' ? 'Rose' : ['Daisy','Cornflower'].includes(account.flower) ? 'Forget-me-not' : account.flower });
const hash = value => createHash('sha256').update(value).digest('hex');
const lifetime = 60 * 60 * 24 * 30;
const cookiePrefix = secure ? '__Host-' : '';
const secureAttribute = secure ? '; Secure' : '';
const sessionCookieName = cookiePrefix + 'resolve_session';
const sessionCookie = (token, age) => `${sessionCookieName}=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${age}${secureAttribute}`;
const oauthPurposes = ['login', 'read', 'sync'];
const oauthCookieName = purpose => cookiePrefix + 'resolve_oauth_' + purpose;
const googleCookie = (purpose, state, age) => `${oauthCookieName(purpose)}=${state}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${age}${secureAttribute}`;
const json = (res, status, data, headers = {}) => {
  res.writeHead(status, { ...securityHeaders, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers });
  res.end(JSON.stringify(data));
};

const limited = (res, seconds) => json(res, 429, { error: 'Too many sign-in attempts. Try again later.' }, { 'Retry-After': String(seconds) });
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
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(10_000),
    body: new URLSearchParams({ client_id: GOOGLE_CLIENT_ID, client_secret: GOOGLE_CLIENT_SECRET, ...parameters }),
  });
}

const calendarSync = await createCalendarSync(db, { hiddenPersonal:friends.hiddenPersonal, exchangeGoogleToken, openCalendarToken, sealCalendarToken, enabled: googleEnabled });
const activeAccount = async token => (await db.prepare('SELECT account FROM sessions WHERE token = ? AND expires > ?').get(token, Date.now()))?.account;
const matchesAccount = (req, account) => account && encodeURIComponent(account.email) === req.headers['x-resolve-account'];

async function startSession(user, previousSession, linkToken) {
  const token = randomBytes(32).toString('hex');
  return db.transaction(async () => {
    const current = await db.prepare('SELECT 1 FROM accounts WHERE id = ? AND email = ? AND password IS ?')
      .get(user.id, user.email, user.password);
    if (!current) return;
    if (linkToken) {
      const link = await db.prepare('DELETE FROM google_links WHERE token=? AND account=? AND email=? AND expires>? RETURNING subject')
        .get(hash(linkToken), user.id, user.email, Date.now());
      if (!link || !(await db.prepare('INSERT INTO google_accounts VALUES (?, ?) ON CONFLICT DO NOTHING').run(link.subject, user.id)).changes) return;
    }
    await db.prepare('DELETE FROM sessions WHERE expires <= ? OR token = ?').run(Date.now(), previousSession || '');
    await db.prepare('INSERT INTO sessions VALUES (?, ?, ?)').run(hash(token), user.id, Date.now() + lifetime * 1000);
    return sessionCookie(token, lifetime);
  });
}

async function clearOAuthFlows(req) {
  for (const purpose of oauthPurposes) {
    const state = hexCookie(req, oauthCookieName(purpose));
    if (!state) continue;
    if (purpose === 'login') await db.prepare('DELETE FROM google_flows WHERE state = ?').run(hash(state));
    else await db.prepare('DELETE FROM calendar_flows WHERE state = ? AND purpose = ?').run(hash(state), purpose);
  }
  const pending = hexCookie(req, oauthCookieName('link'));
  if (pending) await db.prepare('DELETE FROM google_links WHERE token=?').run(hash(pending));
  return [...oauthPurposes, 'link'].map(purpose => googleCookie(purpose, '', 0));
}

async function deleteAccount(req, account, token) {
  return db.transaction(async () => {
    if (await activeAccount(hash(token)) !== account.id) return;
    const { id } = account;
    for (const [sql, ...args] of [
      ['DELETE FROM google_flows WHERE session IN (SELECT token FROM sessions WHERE account = ?)', id],
      ['DELETE FROM calendar_flows WHERE session IN (SELECT token FROM sessions WHERE account = ?)', id],
      ['DELETE FROM sessions WHERE account = ?', id],
      ['DELETE FROM google_accounts WHERE account = ?', id],
      ['DELETE FROM calendar_connections WHERE account = ?', id],
      ['DELETE FROM calendar_exports WHERE account = ?', id],
      ['DELETE FROM friend_request_emails WHERE sender = ? OR recipient = ?', id, id],
      ['DELETE FROM unread_email_reminders WHERE sender = ? OR recipient = ?', id, id],
      ['DELETE FROM friend_message_reads WHERE sender = ? OR recipient = ?', id, id],
      ['DELETE FROM friend_messages WHERE sender = ? OR recipient = ?', id, id],
      ['DELETE FROM resolution_kudos WHERE sender = ? OR owner = ?', id, id],
      ['DELETE FROM resolution_shares WHERE owner = ? OR recipient = ?', id, id],
      ['DELETE FROM friendships WHERE first_account = ? OR second_account = ? OR requester = ?', id, id, id],
      ['DELETE FROM friend_profiles WHERE account = ?', id],
      ['DELETE FROM personal_resolution_changes WHERE account = ?', id],
      ['DELETE FROM accounts WHERE id = ?', id],
    ]) {
      await db.prepare(sql).run(...args);
    }
    await notificationEmail.forgetSubscriber(account.email);
    return [sessionCookie('', 0), ...(await clearOAuthFlows(req))];
  });
}

function redirect(res, location, cookies = []) {
  res.writeHead(303, { ...securityHeaders, Location: location, 'Set-Cookie': cookies, 'Cache-Control': 'no-store' });
  res.end();
}

async function emailUnsubscribe(req, res) {
  const token = new URL(req.url, 'http://localhost').searchParams.get('token');
  const valid = /^[a-f0-9]{64}$/.test(token || '');
  const done = req.method === 'POST';
  const ok = valid && (!done || await notificationEmail.unsubscribe(token));
  const heading = !ok ? 'Invalid unsubscribe link' : done ? 'You’re unsubscribed' : 'Unsubscribe from Resolve emails';
  const content = !ok ? '<p>This unsubscribe link is unavailable.</p>'
    : done ? '<p>Resolve will stop sending friend request and unread message emails to this address.</p>'
    : `<p>Turn off friend request and unread message emails.</p><form method="post" action="/email/unsubscribe?token=${token}"><button class="button primary">Unsubscribe</button></form>`;
  res.writeHead(ok ? 200 : 404, {
    ...securityHeaders, 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store',
  });
  res.end(`<!doctype html><html lang="en" data-theme="pink"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${heading}</title><link rel="stylesheet" href="/style.css"><main class="layout"><h1>${heading}</h1>${content}</main></html>`);
}

async function googleAuth(req, res, url, previousToken) {
  if (!googleEnabled) return redirect(res, '/?googleError=1');
  const session = previousToken && hash(previousToken);
  if (url.pathname !== '/auth/google/callback') {
    if (!sameOriginRequest(req, secure)) return json(res, 403, { error: 'Open Google sign-in from Resolve.' });
    const retry = authAttempts.consume('oauth:' + clientAddress(req, onRender), 60);
    if (retry) return limited(res, retry);
    const publishing = url.pathname === '/auth/google/calendar/sync';
    const connectingCalendar = publishing || url.pathname === '/auth/google/calendar';
    const purpose = publishing ? 'sync' : connectingCalendar ? 'read' : 'login';
    if (connectingCalendar) {
      const account = session && await db.prepare('SELECT email FROM accounts WHERE id = ?').get(await activeAccount(session) ?? null);
      if (!matchesAccount(req, account)) return json(res, 401, { error: 'Sign in again to connect your calendar.' });
    }
    const state = randomBytes(32).toString('hex');
    const verifier = randomBytes(32).toString('base64url');
    await db.prepare('DELETE FROM google_flows WHERE expires <= ?').run(Date.now());
    if (connectingCalendar) {
      await db.prepare('DELETE FROM calendar_flows WHERE expires <= ? OR (session = ? AND purpose = ?)').run(Date.now(), session, purpose);
      await db.prepare('INSERT INTO calendar_flows (state, verifier, expires, session, purpose) VALUES (?, ?, ?, ?, ?)')
        .run(hash(state), verifier, Date.now() + 600_000, session, purpose);
    } else {
      const replaced = hexCookie(req, oauthCookieName('login'));
      if (replaced) await db.prepare('DELETE FROM google_flows WHERE state = ?').run(hash(replaced));
      await db.prepare('INSERT INTO google_flows (state, verifier, expires, session) VALUES (?, ?, ?, ?)')
        .run(hash(state), verifier, Date.now() + 600_000, session && await activeAccount(session) ? session : null);
    }
    const authorize = new URL('https://accounts.google.com/o/oauth2/v2/auth');
    authorize.search = new URLSearchParams({
      client_id: GOOGLE_CLIENT_ID, redirect_uri: googleRedirect, response_type: 'code',
      scope: publishing ? calendarSyncScopes + ' email' : connectingCalendar ? calendarScope : 'openid email',
      state, prompt: connectingCalendar ? 'consent select_account' : 'select_account', code_challenge_method: 'S256',
      code_challenge: createHash('sha256').update(verifier).digest('base64url'),
    });
    if (connectingCalendar) {
      authorize.searchParams.set('access_type', 'offline');
      return json(res, 200, { url: authorize.href }, { 'Set-Cookie': googleCookie(purpose, state, 600) });
    }
    return redirect(res, authorize.href, [googleCookie(purpose, state, 600)]);
  }
  const [state, ...duplicateStates] = url.searchParams.getAll('state');
  const purpose = state && !duplicateStates.length && oauthPurposes.find(value => hexCookie(req, oauthCookieName(value)) === state);
  if (!purpose) return redirect(res, '/?googleError=1');
  const cleared = googleCookie(purpose, '', 0);
  const failure = () => redirect(res, '/?googleError=1', [cleared]);
  const [code, ...duplicateCodes] = url.searchParams.getAll('code');
  const issuer = url.searchParams.get('iss');
  const authorizationCode = !duplicateCodes.length && code?.length <= 4096 && !url.searchParams.has('error') &&
    (!issuer || issuer === 'https://accounts.google.com') ? code : undefined;
  if (purpose !== 'login') {
    const flow = await db.prepare('SELECT * FROM calendar_flows WHERE state = ? AND purpose = ?').get(hash(state), purpose);
    if (!flow) return redirect(res, purpose === 'sync' ? '/?calendarSyncError=1' : '/?calendarError=1', [cleared]);
    return connectCalendar(res, authorizationCode, flow, previousToken, cleared);
  }
  const key = hash(state);
  const flow = await db.prepare('SELECT verifier, expires, session FROM google_flows WHERE state = ?').get(key);
  if (!flow || flow.expires <= Date.now() || !authorizationCode ||
      (flow.session && !await activeAccount(flow.session)) ||
      (session && await activeAccount(session) && session !== flow.session)) {
    await db.prepare('DELETE FROM google_flows WHERE state = ?').run(key);
    return failure();
  }
  try {
    const tokenReply = await exchangeGoogleToken({
      code: authorizationCode, redirect_uri: googleRedirect, grant_type: 'authorization_code', code_verifier: flow.verifier,
    });
    if (!tokenReply.ok) return failure();
    const { access_token: accessToken } = await tokenReply.json();
    if (typeof accessToken !== 'string' || !accessToken) return failure();
    const profileReply = await fetch('https://openidconnect.googleapis.com/v1/userinfo', {
      headers: { Authorization: 'Bearer ' + accessToken }, redirect: 'error', signal: AbortSignal.timeout(10_000),
    });
    if (!profileReply.ok) return failure();
    const profile = await profileReply.json();
    if (profile.email_verified !== true || typeof profile.email !== 'string' || typeof profile.sub !== 'string' || !profile.sub) return failure();
    if (flow.expires <= Date.now() || (flow.session && !await activeAccount(flow.session)) ||
        !(await db.prepare('DELETE FROM google_flows WHERE state = ?').run(key)).changes) return failure();
    const email = profile.email.toLowerCase();
    let user = await db.prepare('SELECT accounts.* FROM google_accounts JOIN accounts ON accounts.id = google_accounts.account WHERE subject = ?').get(profile.sub);
    if (!user) {
      const existing = await db.prepare('SELECT id, password FROM accounts WHERE email = ?').get(email);
      if (existing) {
        if (!existing.password || await db.prepare('SELECT 1 FROM google_accounts WHERE account=?').get(existing.id)) {
          return redirect(res, '/?googleError=other', [cleared]);
        }
        // Prove control of both credentials before attaching a new sign-in method.
        const link = randomBytes(32).toString('hex');
        await db.prepare('DELETE FROM google_links WHERE expires<=?').run(Date.now());
        await db.prepare('INSERT INTO google_links VALUES (?, ?, ?, ?, ?)')
          .run(hash(link), existing.id, email, profile.sub, Date.now() + 600_000);
        return redirect(res, '/?linkGoogle=1', [cleared, googleCookie('link', link, 600)]);
      }
      user = await db.transaction(async () => {
        const account = await db.prepare('INSERT INTO accounts (email) VALUES (?) RETURNING *').get(email);
        await db.prepare('INSERT INTO google_accounts VALUES (?, ?)').run(profile.sub, account.id);
        return account;
      });
    }
    const cookie = await startSession(user, flow.session);
    if (!cookie) return failure();
    return redirect(res, '/', [...(await clearOAuthFlows(req)), cookie]);
  } catch {
    return failure();
  } finally {
    await db.prepare('DELETE FROM google_flows WHERE state = ?').run(key);
  }
}

async function connectCalendar(res, code, flow, previousToken, cleared) {
  const publishing = flow.purpose === 'sync';
  const failure = () => redirect(res, publishing ? '/?calendarSyncError=1' : '/?calendarError=1', [cleared]);
  try {
    if (!code || flow.expires <= Date.now() || !await activeAccount(flow.session) ||
        (previousToken && hash(previousToken) !== flow.session)) return failure();
    const reply = await exchangeGoogleToken({
      code, redirect_uri: googleRedirect, grant_type: 'authorization_code', code_verifier: flow.verifier,
    });
    if (!reply.ok) return failure();
    const { refresh_token: token, access_token: accessToken, scope } = await reply.json();
    const required = publishing ? calendarSyncScopes : calendarScope;
    if (typeof token !== 'string' || !token || !required.split(' ').every(value => scope?.split(' ').includes(value))) return failure();
    let subject, destination;
    if (publishing) {
      if (!accessToken) return failure();
      const profile = await fetch('https://openidconnect.googleapis.com/v1/userinfo', {
        headers: { Authorization: 'Bearer ' + accessToken }, redirect: 'error', signal: AbortSignal.timeout(10_000),
      });
      if (!profile.ok) return failure();
      const identity = await profile.json();
      subject = identity.sub;
      if (identity.email_verified === true && typeof identity.email === 'string') destination = identity.email;
      if (typeof subject !== 'string' || !subject) return failure();
    }
    const connected = await db.transaction(async () => {
      const account = await activeAccount(flow.session);
      if (!account || flow.expires <= Date.now()) return false;
      if (!(await db.prepare('DELETE FROM calendar_flows WHERE state = ?').run(flow.state)).changes) return false;
      if (publishing) await calendarSync.configure(account, subject, token, destination);
      else await db.prepare('INSERT INTO calendar_connections VALUES (?, ?) ON CONFLICT(account) DO UPDATE SET credential = excluded.credential')
        .run(account, sealCalendarToken(token));
      return true;
    });
    if (!connected) return failure();
    if (publishing) calendarSync.kick();
    return redirect(res, '/?calendar=1', [cleared]);
  } catch {
    return failure();
  } finally {
    await db.prepare('DELETE FROM calendar_flows WHERE state = ?').run(flow.state);
  }
}

const calendarConnection = db.prepare('SELECT credential FROM calendar_connections WHERE account = ?');

function calendarDestination(account) {
  // Legacy connections only have a subject. Never infer the destination from an unrelated login.
  return db.prepare(`
    SELECT e.calendar_id, coalesce(e.destination_email, a.email) AS destination
    FROM calendar_exports e
    LEFT JOIN google_accounts g ON g.account=e.account AND g.subject=e.subject
    LEFT JOIN accounts a ON a.id=g.account
    WHERE e.account=?
  `).get(account);
}

async function calendarIntegrationStatus(account) {
  const target = await calendarDestination(account);
  const link = new URL('https://calendar.google.com/calendar/');
  if (target?.destination) link.searchParams.set('authuser', target.destination);
  if (target?.calendar_id) link.searchParams.set('cid', target.calendar_id);
  return {
    calendarUrl:link.href,
    ...await calendarSync.status(account),
    destination:target?.destination,
    hasCalendar:Boolean(target?.calendar_id),
    connected: Boolean(await calendarConnection.get(account)),
  };
}

async function calendarEvents(res, account, session, timeMin, timeMax) {
  const credential = (await calendarConnection.get(account.id))?.credential;
  if (!googleEnabled || !credential) return json(res, 200, { connected: false });
  const reconnect = async () => {
    await db.prepare('DELETE FROM calendar_connections WHERE account = ? AND credential = ?').run(account.id, credential);
    return json(res, 200, { connected: false, expired: true });
  };
  const unavailable = () => json(res, 502, { error: 'Google Calendar could not refresh. Resolve will try again.' });
  try {
    let refreshToken;
    try { refreshToken = openCalendarToken(credential); }
    catch { return await reconnect(); }
    const reply = await exchangeGoogleToken({ grant_type: 'refresh_token', refresh_token: refreshToken });
    const grant = await reply.json();
    if (grant.error === 'invalid_grant') return await reconnect();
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
      const result = await fetch(url, { headers: { Authorization: 'Bearer ' + grant.access_token }, redirect: 'error', signal });
      if (!result.ok) return unavailable();
      const { items = [], nextPageToken } = await result.json();
      events.push(...items);
      page = nextPageToken;
    } while (page && events.length < 50);
    if (await activeAccount(session) !== account.id || (await calendarConnection.get(account.id))?.credential !== credential) {
      return json(res, 409, { error: 'The calendar connection changed. Resolve will try again.' });
    }
    return json(res, 200, { connected: true, events: events.slice(0, 50), more: Boolean(page || events.length > 50) });
  } catch {
    return unavailable();
  }
}

createServer(async (req, res) => {
  if (!req.url?.startsWith('/') || req.url.startsWith('//') || req.url.split('?')[0].includes('\\')) {
    return json(res, 400, { error: 'Invalid request path.' });
  }
  const path = req.url.split('?')[0];
  const asset = assets.get(path);
  if (req.method === 'GET' && asset) {
    const headers = ['/start','/support','/privacy'].includes(path) ? {
      ...securityHeaders,
      'Content-Security-Policy': securityHeaders['Content-Security-Policy'].replace('font-src ', "font-src 'self' "),
    } : securityHeaders;
    res.writeHead(200, { ...headers, 'Content-Type': /^(image|font)\//.test(asset[1]) ? asset[1] : asset[1] + '; charset=utf-8', 'Cache-Control': 'no-cache' });
    return res.end(readFileSync(new URL('./public/' + asset[0], import.meta.url)));
  }
  try {
    if (path === '/email/unsubscribe' && (req.method === 'GET' || req.method === 'POST')) {
      return await emailUnsubscribe(req, res);
    }
    const token = hexCookie(req, sessionCookieName);
    if (req.method === 'GET' && ['/auth/google', '/auth/google/callback', '/auth/google/calendar', '/auth/google/calendar/sync'].includes(path)) {
      return await googleAuth(req, res, new URL(req.url, 'http://localhost'), token);
    }
    const account = token && await db.prepare('SELECT accounts.* FROM sessions JOIN accounts ON accounts.id = sessions.account WHERE token = ? AND expires > ?').get(hash(token), Date.now());
    const friendAction = path.startsWith('/api/friends/') ? path.slice('/api/friends/'.length) : '';
    if (req.method === 'GET' && path === '/api/friends/member') {
      if (!matchesAccount(req, account)) return json(res, 401, { error: 'Sign in to see profiles.' });
      const params = new URL(req.url, 'http://localhost').searchParams;
      const result = await friends.memberProfile(account.id, params.get('username'), params.get('today'));
      return json(res, result.status, result.body);
    }
    if (req.method === 'GET' && path === '/api/friends/avatar') {
      if (!account) return json(res, 401, { error: 'Sign in to see profiles.' });
      const handle = new URL(req.url, 'http://localhost').searchParams.get('username');
      const row = handle
        ? await db.prepare('SELECT avatar FROM memberships JOIN friend_profiles USING(account) WHERE username=?').get(handle)
        : await db.prepare('SELECT avatar FROM memberships WHERE account=?').get(account.id);
      if (!row?.avatar) return json(res, 404, { error: 'Picture unavailable.' });
      res.writeHead(200, { ...securityHeaders, 'Content-Type': 'image/jpeg', 'Cache-Control': 'no-store' });
      return res.end(Buffer.from(row.avatar, 'base64'));
    }
    if (req.method === 'GET' && path === '/api/friends') {
      if (!matchesAccount(req, account)) return json(res, 401, { error: 'Sign in to see your friends.' });
      const invite = req.headers['x-resolve-friend-invite'];
      const { status, body } = await friends.list(account.id, invite,
        new URL(req.url, 'http://localhost').searchParams.get('chats') === '1');
      return json(res, status, body);
    }
    if (req.method === 'GET' && path === '/api/friends/activity') {
      if (!matchesAccount(req, account)) return json(res, 401, { error: 'Sign in to see your friends’ activity.' });
      const params = new URL(req.url, 'http://localhost').searchParams;
      const { status, body } = await friends.activity(account.id, params.get('week'), params.get('day'), params.get('today'));
      return json(res, status, body);
    }
    if (req.method === 'GET' && path === '/api/friends/resolutions') {
      if (!matchesAccount(req, account)) return json(res, 401, { error: 'Sign in to see shared resolutions.' });
      const parameters = new URL(req.url, 'http://localhost').searchParams;
      const { status, body } = await friends.sharedResolutions(account.id, Number(parameters.get('friend')), parameters.get('week'));
      return json(res, status, body);
    }
    if (req.method === 'GET' && path === '/api/friends/weekly-shares') {
      if (!matchesAccount(req, account)) return json(res, 401, { error: 'Sign in to see resolution invitations.' });
      const { status, body } = await friends.weeklyShares(account.id);
      return json(res, status, body);
    }
    if (req.method === 'GET' && path === '/api/friends/unread-messages') {
      if (!matchesAccount(req, account)) return json(res, 401, { error: 'Sign in to see unread messages.' });
      const { status, body } = await friends.unread(account.id, new URL(req.url, 'http://localhost').searchParams.get('week'));
      return json(res, status, body);
    }
    if (req.method === 'GET' && path === '/api/friends/message-photo') {
      const id = Number(new URL(req.url, 'http://localhost').searchParams.get('id'));
      const photo = account && await friends.messagePhoto(account.id, id, new URL(req.url, 'http://localhost').searchParams.has('group'));
      if (!photo) return json(res, 404, { error: 'Photo not found.' });
      res.writeHead(200, { ...securityHeaders, 'Content-Type': 'image/jpeg', 'Cache-Control': 'private, no-store' });
      return res.end(photo);
    }
    if (req.method === 'GET' && path === '/api/friends/messages') {
      if (!matchesAccount(req, account)) return json(res, 401, { error: 'Sign in to see messages.' });
      const parameters = new URL(req.url, 'http://localhost').searchParams;
      const before = parameters.has('before') ? Number(parameters.get('before')) : undefined;
      const { status, body } = await friends.messages(account.id, Number(parameters.get('friend')), before);
      return json(res, status, body);
    }
    if (req.method === 'GET' && path === '/api/profile') {
      if (!matchesAccount(req, account)) return json(res, 401, { error: 'Sign in to view your profile.' });
      const profile = await db.prepare('SELECT username FROM friend_profiles WHERE account = ?').get(account.id);
      return json(res, 200, {
        displayName: account.display_name, email: account.email, username: profile?.username || '',
        passwordRequired: Boolean(account.password),
      });
    }
    if (req.method === 'GET' && path === '/api/feedback') {
      if (!matchesAccount(req, account) || !await ownsInbox(account.id)) return json(res, 403, { error: 'Private inbox.' });
      const before = Number(new URL(req.url, 'http://localhost').searchParams.get('before') || Number.MAX_SAFE_INTEGER);
      if (!Number.isSafeInteger(before) || before < 1) return json(res, 400, { error: 'Invalid page.' });
      const rows = await db.prepare('SELECT id, message, reply, created FROM feedback WHERE id < ? ORDER BY id DESC LIMIT 21').all(before);
      return json(res, 200, { entries: rows.slice(0, 20), more: rows.length > 20 });
    }
    if (req.method === 'GET' && path === '/api/session') {
      if (account) {
        const now = Date.now();
        const renewed = await db.prepare('UPDATE sessions SET expires=? WHERE token=? AND expires>?')
          .run(now + lifetime * 1000, hash(token), now);
        if (renewed.changes) return json(res, 200, { googleEnabled, chromeStore, ...await accountSession(account) },
          { 'Set-Cookie': sessionCookie(token, lifetime) });
      }
      const pending = hexCookie(req, oauthCookieName('link'));
      const link = pending && await db.prepare('SELECT email FROM google_links WHERE token=? AND expires>?').get(hash(pending), Date.now());
      return json(res, 200, { googleEnabled, chromeStore, linkEmail: link?.email });
    }
    if (req.method === 'GET' && path === '/calendar/resolve') {
      const target = account && await calendarDestination(account.id);
      if (!target?.calendar_id) return redirect(res, '/#progress');
      const link = new URL('https://calendar.google.com/calendar/embed');
      link.searchParams.set('src', target.calendar_id);
      link.searchParams.set('mode', 'WEEK');
      if (target.destination) link.searchParams.set('authuser', target.destination);
      const dates = new URL(req.url, 'http://localhost').searchParams.get('dates');
      if (/^\d{8}\/\d{8}$/.test(dates)) link.searchParams.set('dates', dates);
      return redirect(res, link.href);
    }
    if (req.method === 'GET' && path === '/api/calendar/sync') {
      if (!matchesAccount(req, account)) return json(res, 401, { error: 'Sign in again to manage calendar sync.' });
      return json(res, 200, await calendarIntegrationStatus(account.id));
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
        !['/api/feedback', '/api/register', '/api/login', '/api/logout', '/api/account/delete', '/api/profile', '/api/tracker', '/api/theme', '/api/flower', '/api/calendar/disconnect', '/api/calendar/sync'].includes(path))) {
      return json(res, 404, { error: 'Page not found.' });
    }
    const extensionCheck = ['daily-check','challenge-check','kudos'].includes(friendAction) &&
      /^[a-p]{32}$/.test(extensionId) && req.headers.origin === 'chrome-extension://' + extensionId;
    if (!extensionCheck && !sameOriginRequest(req, secure)) return json(res, 403, { error: 'Open Resolve to make this change.' });
    if (req.headers['content-type']?.split(';')[0]?.trim().toLowerCase() !== 'application/json') {
      return json(res, 415, { error: 'Expected a JSON request.' });
    }
    let body = '';
    for await (const chunk of req) {
      body += chunk;
      if (body.length > 250_000) return json(res, 413, { error: 'This tracker is too large to save.' });
    }
    let data;
    try { data = JSON.parse(body); } catch { return json(res, 400, { error: 'Invalid request.' }); }
    if (!data || typeof data !== 'object') return json(res, 400, { error: 'Invalid request.' });
    if (path === '/api/feedback') {
      if (!matchesAccount(req, account)) return json(res, 401, { error: 'Sign in again to send feedback.' });
      const message = typeof data.message === 'string' ? data.message.trim() : '';
      if (!message || message.length > 2000) return json(res, 400, { error: 'Enter 1–2,000 characters.' });
      if (feedbackLimit.consume(account.id, 5)) return json(res, 429, { error: 'Please wait 15 minutes before sending more feedback.' });
      const topic = ['Idea', 'Issue', 'Other'].includes(data.topic) ? data.topic : '';
      await db.prepare('INSERT INTO feedback(message, reply, created) VALUES (?, ?, ?)').run(topic ? '[' + topic + '] ' + message : message, account.email, Date.now());
      return json(res, 201, {});
    }
    if (friendActions.has(friendAction)) {
      if (!matchesAccount(req, account)) return json(res, 401, { error: 'Sign in again to manage friends.' });
      const { status, body } = await db.transaction(async () => {
        if (await activeAccount(hash(token)) !== account.id) {
          return { status: 401, body: { error: 'Sign in again to manage friends.' } };
        }
        return friends.update(account.id, friendAction, data);
      });
      if (['daily-check', 'new-resolution', 'edit-resolution', 'leave-resolution', 'delete-resolution', 'delete-completion', 'restore-resolution', 'remove'].includes(friendAction) && status === 200) calendarSync.kick();
      if (friendAction === 'request' && status === 200) void notificationEmail.kick();
      return json(res, status, body);
    }
    if (path === '/api/calendar/sync') {
      if (!matchesAccount(req, account) || await activeAccount(hash(token)) !== account.id) {
        return json(res, 401, { error: 'Sign in again to manage calendar sync.' });
      }
      if (!googleEnabled || typeof data.enabled !== 'boolean') return json(res, 400, { error: 'Calendar sync is unavailable.' });
      if (!data.enabled) {
        await db.prepare("DELETE FROM calendar_flows WHERE purpose = 'sync' AND session IN (SELECT token FROM sessions WHERE account = ?)").run(account.id);
      }
      if (!await calendarSync.toggle(account.id, data.enabled, data.restore === true)) return json(res, 200, { needsConsent: true });
      return json(res, 200, await calendarIntegrationStatus(account.id));
    }
    if (path === '/api/calendar/disconnect') {
      if (!account || account.email !== data.email || await activeAccount(hash(token)) !== account.id) {
        return json(res, 401, { error: 'Sign in again to disconnect your calendar.' });
      }
      await db.prepare('DELETE FROM calendar_connections WHERE account = ?').run(account.id);
      await db.prepare("DELETE FROM calendar_flows WHERE purpose = 'read' AND session IN (SELECT token FROM sessions WHERE account = ?)").run(account.id);
      return json(res, 200, {});
    }
    if (path === '/api/logout') {
      if (token) await db.prepare('DELETE FROM sessions WHERE token = ?').run(hash(token));
      return json(res, 200, {}, { 'Set-Cookie': [sessionCookie('', 0), ...(await clearOAuthFlows(req))] });
    }
    if (path === '/api/profile') {
      const signInError = { error: 'Sign in again to update your profile.' };
      if (!matchesAccount(req, account)) return json(res, 401, signInError);
      const email = typeof data.email === 'string' ? data.email.trim().toLowerCase() : '';
      const displayName = typeof data.displayName === 'string' ? data.displayName.trim() : '';
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254 || displayName.length > 60) {
        return json(res, 400, { error: 'Check your account name and email.' });
      }
      if (email !== account.email && account.password) {
        if (typeof data.password !== 'string' || data.password.length > 128 || !data.password) {
          return json(res, 400, { error: 'Enter your current password to change your email.' });
        }
        if (passwordJobs >= 8) return limited(res, 1);
        const retry = identities.consume(hash(account.email), 10);
        if (retry) return limited(res, retry);
        passwordJobs++;
        try {
          const digest = await derivePassword(data.password, account.salt, 64);
          if (!timingSafeEqual(digest, Buffer.from(account.password, 'hex'))) {
            return json(res, 403, { error: 'Incorrect password.' });
          }
        } finally { passwordJobs--; }
      }
      const result = await db.transaction(async () => {
        if (await activeAccount(hash(token)) !== account.id ||
            !(await db.prepare('SELECT 1 FROM accounts WHERE id = ? AND email = ?').get(account.id, account.email))) {
          return { status: 401, body: signInError };
        }
        if (await db.prepare('SELECT 1 FROM accounts WHERE email = ? AND id <> ?').get(email, account.id)) {
          return { status: 409, body: { error: 'That email is already in use.' } };
        }
        let username = '';
        if (data.username || await db.prepare('SELECT 1 FROM friend_profiles WHERE account = ?').get(account.id)) {
          const updated = await friends.update(account.id, 'username', data);
          if (updated.status !== 200) return updated;
          username = updated.body.username;
        }
        await db.prepare('UPDATE accounts SET display_name = ?, email = ? WHERE id = ?').run(displayName, email, account.id);
        return { status: 200, body: { displayName, username, email } };
      });
      return json(res, result.status, result.body);
    }
    if (path === '/api/account/delete') {
      const signInError = { error: 'Sign in again to delete this account.' };
      if (!matchesAccount(req, account)) return json(res, 401, signInError);
      if (data.confirm !== true) return json(res, 400, { error: 'Confirm account deletion first.' });
      const cookies = await deleteAccount(req, account, token);
      if (!cookies) return json(res, 401, signInError);
      return json(res, 200, {}, { 'Set-Cookie': cookies });
    }
    if (path === '/api/flower') {
      if (!account || account.email !== data.email || await activeAccount(hash(token)) !== account.id) {
        return json(res, 401, signInError);
      }
      if (!flowerNames.has(data.flower)) return json(res, 400, { error: 'Invalid flower.' });
      await db.prepare('UPDATE accounts SET flower = ? WHERE id = ?').run(data.flower, account.id);
      return json(res, 200, {});
    }
    if (path === '/api/theme') {
      if (!account || account.email !== data.email || await activeAccount(hash(token)) !== account.id) {
        return json(res, 401, { error: 'Sign in to this account again to save its theme.' });
      }
      if (!themes.has(data.theme)) return json(res, 400, { error: 'Invalid theme.' });
      const appearance = data.appearance ?? account.appearance;
      if (!['light', 'dark', 'auto'].includes(appearance)) return json(res, 400, { error:'Invalid appearance.' });
      await db.prepare('UPDATE accounts SET theme = ?, appearance = ? WHERE id = ?').run(data.theme, appearance, account.id);
      return json(res, 200, {});
    }
    if (path === '/api/tracker') {
      if (!account || await activeAccount(hash(token)) !== account.id ||
          (req.headers['x-resolve-account'] && !matchesAccount(req, account))) {
        return json(res, 401, { error: 'Please sign in again to save.' });
      }
      if (!Array.isArray(data.goals) || !data.checks || typeof data.checks !== 'object') return json(res, 400, { error: 'Invalid tracker.' });
      const { status, body } = await friends.savePersonalTracker(account.id, data);
      if (status === 200) calendarSync.kick();
      return json(res, status, body);
    }
    const email = typeof data.email === 'string' ? data.email.trim().toLowerCase() : '';
    const password = data.password;
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254 || typeof password !== 'string' || password.length < 8 || password.length > 128) {
      return json(res, 400, { error: 'Enter a valid email and a password with 8–128 characters.' });
    }
    if (passwordJobs >= 8) return limited(res, 1);
    const register = path === '/api/register';
    const retry = authAttempts.consume(path + ':' + clientAddress(req, onRender), register ? 20 : 60) ||
      (!register && identities.consume(hash(email), 10));
    if (retry) return limited(res, retry);
    const accountByEmail = db.prepare('SELECT * FROM accounts WHERE email = ?');
    let user = await accountByEmail.get(email);
    if (register && user) return json(res, 409, { error: 'An account with this email already exists.' });
    const salt = register ? randomBytes(16).toString('hex') : user?.salt || dummySalt;
    passwordJobs++;
    let digest;
    try { digest = await derivePassword(password, salt, 64); }
    finally { passwordJobs--; }
    if (register) {
      user = await db.prepare('INSERT INTO accounts (email, salt, password) VALUES (?, ?, ?) ON CONFLICT(email) DO NOTHING RETURNING *')
        .get(email, salt, digest.toString('hex'));
      if (!user) return json(res, 409, { error: 'An account with this email already exists.' });
    } else {
      const expected = Buffer.from(user?.password || '', 'hex');
      if (expected.length !== digest.length || !timingSafeEqual(digest, expected)) {
        return json(res, 401, { error: 'Email or password is incorrect.' });
      }
      identities.clear(hash(email));
    }
    const linking = !register && data.linkGoogle === true;
    const linkToken = linking && hexCookie(req, oauthCookieName('link'));
    const cookie = (!linking || linkToken) && await startSession(user, token && hash(token), linkToken);
    if (linking && !cookie) return json(res, 409, { error: 'Google linking expired or changed. Start Google sign-in again.' });
    if (!cookie) return json(res, 401, { error: 'This account is no longer available.' });
    return json(res, 200, await accountSession(user), { 'Set-Cookie': [cookie, ...(await clearOAuthFlows(req))] });
  } catch (error) {
    console.error(error);
    return json(res, 500, { error: 'Something went wrong. Please try again.' });
  }
}).listen(Number(process.env.PORT || 3000), process.env.HOST || '127.0.0.1', function () {
  console.log(`Resolve is running at http://localhost:${this.address().port}`);
});
