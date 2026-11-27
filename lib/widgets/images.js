// Service images (posters, covers) reach the browser only through opaque,
// expiring tokens: the real URL and any credentials stay on the server.
import { randomBytes } from 'node:crypto';
import { createHttp } from './http.js';
import { safeLink } from './sanitize.js';

const TOKEN_TTL = 60 * 60 * 1000;
const MAX_TOKENS = 2000;
const MAX_CACHED = 100;
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const TYPES = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'image/avif']);

const tokens = new Map(); // token -> { url, headers, verifyTls, expires }
const cache = new Map(); // token -> { type, body, expires }

export function registerImage(url, { headers = {}, verifyTls = true } = {}) {
  if (!safeLink(url)) return null;
  const now = Date.now();
  for (const [t, e] of tokens) if (e.expires <= now) { tokens.delete(t); cache.delete(t); }
  while (tokens.size >= MAX_TOKENS) {
    const oldest = tokens.keys().next().value;
    tokens.delete(oldest); cache.delete(oldest);
  }
  const token = randomBytes(18).toString('base64url');
  tokens.set(token, { url, headers: { ...headers }, verifyTls: verifyTls !== false, expires: now + TOKEN_TTL });
  return token;
}

function notFound(res) {
  res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8', 'x-content-type-options': 'nosniff' });
  res.end('Not found');
}

export async function handleWidgetImage(req, res, token) {
  const entry = tokens.get(token);
  if (!entry || entry.expires <= Date.now()) {
    tokens.delete(token); cache.delete(token);
    return notFound(res);
  }
  let img = cache.get(token);
  if (!img) {
    try {
      const r = await createHttp({ verifyTls: entry.verifyTls }).get(entry.url, { as: 'buffer', maxBytes: MAX_IMAGE_BYTES, headers: entry.headers });
      const type = String(r.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
      if (!TYPES.has(type)) return notFound(res);
      img = { type, body: r.data };
      if (cache.size >= MAX_CACHED) cache.delete(cache.keys().next().value);
      cache.set(token, img);
    } catch { return notFound(res); }
  }
  res.writeHead(200, {
    'content-type': img.type,
    'content-length': img.body.length,
    'cache-control': 'private, max-age=3600',
    'x-content-type-options': 'nosniff',
    'content-security-policy': "default-src 'none'; sandbox",
  });
  res.end(req.method === 'HEAD' ? undefined : img.body);
}
