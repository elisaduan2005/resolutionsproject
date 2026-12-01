import { createServer } from 'node:http';
import { createHash, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { mkdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

const dataDir = process.env.DATA_DIR || fileURLToPath(new URL('./data/', import.meta.url));
mkdirSync(dataDir, { recursive: true });
const db = new DatabaseSync(resolve(dataDir, 'tracker.sqlite'));
db.exec(`
  PRAGMA foreign_keys = ON;
  CREATE TABLE IF NOT EXISTS accounts (id INTEGER PRIMARY KEY, email TEXT UNIQUE, salt TEXT, password TEXT, tracker TEXT DEFAULT '{"goals":[],"checks":{}}');
  CREATE TABLE IF NOT EXISTS google_accounts (subject TEXT PRIMARY KEY, account INTEGER UNIQUE REFERENCES accounts(id));
  CREATE TABLE IF NOT EXISTS google_flows (state TEXT PRIMARY KEY, verifier TEXT, expires INTEGER);
  CREATE TABLE IF NOT EXISTS sessions (token TEXT PRIMARY KEY, account INTEGER REFERENCES accounts(id), expires INTEGER);
`);

const assets = new Map([['/', ['index.html', 'text/html']], ['/style.css', ['style.css', 'text/css']], ['/app.js', ['app.js', 'text/javascript']]]);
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
  if (url.pathname === '/auth/google') {
    const state = randomBytes(32).toString('hex');
    const verifier = randomBytes(32).toString('base64url');
    db.prepare('DELETE FROM google_flows WHERE expires <= ?').run(Date.now());
    db.prepare('INSERT INTO google_flows VALUES (?, ?, ?)').run(hash(state), verifier, Date.now() + 600_000);
    const authorize = new URL('https://accounts.google.com/o/oauth2/v2/auth');
    authorize.search = new URLSearchParams({
      client_id: GOOGLE_CLIENT_ID, redirect_uri: googleRedirect, response_type: 'code',
      scope: 'openid email', state, prompt: 'select_account', code_challenge_method: 'S256',
      code_challenge: createHash('sha256').update(verifier).digest('base64url'),
    });
    return redirect(res, authorize.href, [googleCookie(state, 600)]);
  }
  const state = /(?:^|;\s*)resolve_google=([a-f0-9]{64})(?:;|$)/.exec(req.headers.cookie || '')?.[1];
  if (!state || state !== url.searchParams.get('state')) return failure();
  const flow = db.prepare('DELETE FROM google_flows WHERE state = ? RETURNING verifier, expires').get(hash(state));
  const code = url.searchParams.get('code');
  if (!flow || flow.expires <= Date.now() || !code) return failure();
  try {
    const tokenReply = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST', signal: AbortSignal.timeout(10_000),
      body: new URLSearchParams({
        code, client_id: GOOGLE_CLIENT_ID, client_secret: GOOGLE_CLIENT_SECRET,
        redirect_uri: googleRedirect, grant_type: 'authorization_code', code_verifier: flow.verifier,
      }),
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

createServer(async (req, res) => {
  const path = req.url.split('?')[0];
  const asset = assets.get(path);
  if (req.method === 'GET' && asset) {
    res.writeHead(200, { 'Content-Type': asset[1] + '; charset=utf-8', 'X-Content-Type-Options': 'nosniff' });
    return res.end(readFileSync(new URL('./public/' + asset[0], import.meta.url)));
  }
  try {
    const token = /(?:^|;\s*)resolve_session=([a-f0-9]{64})(?:;|$)/.exec(req.headers.cookie || '')?.[1];
    if (req.method === 'GET' && (path === '/auth/google' || path === '/auth/google/callback')) {
      return await googleAuth(req, res, new URL(req.url, 'http://localhost'), token);
    }
    const account = token && db.prepare('SELECT accounts.* FROM sessions JOIN accounts ON accounts.id = sessions.account WHERE token = ? AND expires > ?').get(hash(token), Date.now());
    if (req.method === 'GET' && path === '/api/session') {
      return json(res, 200, { googleEnabled, ...(account ? { email: account.email, tracker: JSON.parse(account.tracker) } : {}) });
    }
    if (req.method !== 'POST' || !['/api/register', '/api/login', '/api/logout', '/api/tracker'].includes(path)) return json(res, 404, { error: 'Page not found.' });
    if (req.headers['content-type']?.split(';')[0] !== 'application/json' || req.headers['sec-fetch-site'] === 'cross-site') return json(res, 415, { error: 'Expected a JSON request.' });
    let body = '';
    for await (const chunk of req) {
      body += chunk;
      if (body.length > 250_000) return json(res, 413, { error: 'This tracker is too large to save.' });
    }
    let data;
    try { data = JSON.parse(body); } catch { return json(res, 400, { error: 'Invalid request.' }); }
    if (!data || typeof data !== 'object') return json(res, 400, { error: 'Invalid request.' });
    if (path === '/api/logout') {
      if (token) db.prepare('DELETE FROM sessions WHERE token = ?').run(hash(token));
      return json(res, 200, {}, { 'Set-Cookie': sessionCookie('', 0) });
    }
    if (path === '/api/tracker') {
      if (!account) return json(res, 401, { error: 'Please sign in again to save.' });
      if (!Array.isArray(data.goals) || !data.checks || typeof data.checks !== 'object') return json(res, 400, { error: 'Invalid tracker.' });
      db.prepare('UPDATE accounts SET tracker = ? WHERE id = ?').run(JSON.stringify(data), account.id);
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
    return json(res, 200, { email, tracker: JSON.parse(user.tracker) }, { 'Set-Cookie': startSession(user, token) });
  } catch (error) {
    console.error(error);
    return json(res, 500, { error: 'Something went wrong. Please try again.' });
  }
}).listen(Number(process.env.PORT || 3000), process.env.HOST || '127.0.0.1', function () {
  console.log(`Resolve is running at http://localhost:${this.address().port}`);
});
