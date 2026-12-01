import { isIP } from 'node:net';

const loopback = new Set(['localhost', '127.0.0.1', '[::1]']);

export function oauthRedirect(value, secure) {
  const url = new URL(value);
  const local = !secure && url.protocol === 'http:' && loopback.has(url.hostname);
  if ((!local && url.protocol !== 'https:') || url.username || url.password || url.search || url.hash ||
      url.pathname !== '/auth/google/callback') {
    throw new Error('GOOGLE_REDIRECT_URI must be an HTTPS /auth/google/callback URL. HTTP is supported for local development.');
  }
  return url;
}

export function browserHeaders(secure) {
  return {
    'Content-Security-Policy': [
      "default-src 'none'", "script-src 'self'", "style-src 'self' https://fonts.googleapis.com",
      'font-src https://fonts.gstatic.com', "img-src 'self'", "connect-src 'self'",
      "base-uri 'none'", "form-action 'self'", "frame-ancestors 'none'",
    ].join('; '),
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'no-referrer',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
    ...(secure ? { 'Strict-Transport-Security': 'max-age=31536000' } : {}),
  };
}

export function sameOriginRequest(req, secure) {
  const site = req.headers['sec-fetch-site'];
  if (site && site !== 'same-origin' && site !== 'none') return false;
  const origin = req.headers.origin;
  if (origin === undefined) return true;
  try {
    const url = new URL(origin);
    return origin === url.origin && url.host === req.headers.host?.toLowerCase() &&
      url.protocol === (secure ? 'https:' : 'http:');
  } catch {
    return false;
  }
}

export function hexCookie(req, name) {
  const prefix = name + '=';
  const matches = (req.headers.cookie || '').split(';').map(value => value.trim())
    .filter(value => value.startsWith(prefix));
  if (matches.length !== 1) return undefined;
  const value = matches[0].slice(prefix.length);
  return /^[a-f0-9]{64}$/.test(value) ? value : undefined;
}

export function clientAddress(req, onRender) {
  const forwarded = req.headers['x-forwarded-for']?.split(',').at(-1)?.trim();
  return onRender && isIP(forwarded || '') ? forwarded : req.socket?.remoteAddress || 'unknown';
}

export function createRateLimiter(windowMs, maxEntries = 10_000) {
  const buckets = new Map();
  function prune(now) {
    // Entries are inserted in expiry order because all buckets share one window.
    for (const [key, bucket] of buckets) {
      if (bucket.until > now) break;
      buckets.delete(key);
    }
  }
  return {
    consume(key, limit) {
      const now = Date.now();
      prune(now);
      const bucket = buckets.get(key);
      if (bucket) {
        if (bucket.count >= limit) return Math.ceil((bucket.until - now) / 1000);
        bucket.count++;
        return 0;
      }
      if (buckets.size >= maxEntries) return Math.ceil(windowMs / 1000);
      buckets.set(key, { count: 1, until: now + windowMs });
      return 0;
    },
    clear(key) { buckets.delete(key); },
  };
}
