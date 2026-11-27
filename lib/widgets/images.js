// Service images (posters, covers) reach the browser only through opaque,
// expiring tokens: the real URL and any credentials stay on the server.
// The same image (url + headers + TLS setting) keeps the same token while it
// is in use, so polls don't change <img> URLs and the cache keeps working.
import { createHash, randomBytes } from 'node:crypto';
import { createHttp } from './http.js';
import { safeLink } from './sanitize.js';

const TOKEN_TTL = 60 * 60 * 1000;
const MAX_TOKENS = 2000;
const MAX_CACHED = 100;
const MAX_CACHE_BYTES = 32 * 1024 * 1024;
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const TYPES = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'image/avif']);

const tokens = new Map(); // token -> { key, url, headers, verifyTls, expires, logged }, oldest first
const keys = new Map(); // sha256(url, headers, verifyTls) -> token
const cache = new Map(); // token -> { type, body }, least recently used first
const inflight = new Map(); // token -> Promise<{ type, body } | null>
let cacheBytes = 0;
let log = (msg) => { if (process.env.DEBUG) console.debug(msg); };

// Test hooks.
export function _setImageLog(fn) { log = fn; }
export function _resetImages() { tokens.clear(); keys.clear(); cache.clear(); inflight.clear(); cacheBytes = 0; }
export function _imageStats() { return { tokens: tokens.size, cached: cache.size, bytes: cacheBytes }; }
export const _limits = { MAX_TOKENS, MAX_CACHED, MAX_CACHE_BYTES, MAX_IMAGE_BYTES };

function uncache(token) {
  const img = cache.get(token);
  if (img) { cacheBytes -= img.body.length; cache.delete(token); }
}

function drop(token) {
  const e = tokens.get(token);
  if (e && keys.get(e.key) === token) keys.delete(e.key);
  tokens.delete(token);
  uncache(token);
}

function store(token, img) {
  if (img.body.length > MAX_IMAGE_BYTES) return;
  uncache(token);
  cache.set(token, img);
  cacheBytes += img.body.length;
  while (cache.size > MAX_CACHED || cacheBytes > MAX_CACHE_BYTES) uncache(cache.keys().next().value);
}

export function registerImage(url, { headers = {}, verifyTls = true } = {}) {
  if (!safeLink(url)) return null;
  const now = Date.now();
  const tls = verifyTls !== false;
  const sorted = Object.fromEntries(Object.entries(headers || {}).map(([k, v]) => [k.toLowerCase(), String(v)]).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
  const key = createHash('sha256').update(JSON.stringify([url, sorted, tls])).digest('hex');
  for (const [t, e] of tokens) if (e.expires <= now) drop(t);
  const existing = keys.get(key);
  if (existing && tokens.has(existing)) {
    const e = tokens.get(existing);
    e.expires = now + TOKEN_TTL;
    tokens.delete(existing); tokens.set(existing, e); // keep the map in expiry order
    return existing;
  }
  while (tokens.size >= MAX_TOKENS) drop(tokens.keys().next().value);
  const token = randomBytes(18).toString('base64url');
  tokens.set(token, { key, url, headers: { ...headers }, verifyTls: tls, expires: now + TOKEN_TTL, logged: false });
  keys.set(key, token);
  return token;
}

function notFound(res) {
  res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8', 'x-content-type-options': 'nosniff' });
  res.end('Not found');
}

function failed(entry, reason) {
  // never the URL or headers: they can carry credentials
  if (!entry.logged) { entry.logged = true; log(`[widgets] could not load a service image: ${reason}`); }
  return null;
}

async function fetchImage(entry) {
  try {
    const r = await createHttp({ verifyTls: entry.verifyTls }).get(entry.url, { as: 'buffer', maxBytes: MAX_IMAGE_BYTES, headers: entry.headers });
    const type = String(r.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
    if (!TYPES.has(type)) return failed(entry, 'not a supported image type');
    return { type, body: r.data };
  } catch (e) { return failed(entry, e instanceof Error && e.name === 'WidgetError' ? e.message : 'request failed'); }
}

export async function handleWidgetImage(req, res, token) {
  const entry = tokens.get(token);
  if (!entry || entry.expires <= Date.now()) {
    if (entry) drop(token);
    return notFound(res);
  }
  let img = cache.get(token);
  if (img) { cache.delete(token); cache.set(token, img); } // most recently used
  else {
    let p = inflight.get(token);
    if (!p) {
      p = fetchImage(entry).then((got) => {
        if (got && tokens.get(token) === entry) store(token, got);
        return got;
      }).finally(() => inflight.delete(token));
      inflight.set(token, p);
    }
    img = await p;
    if (!img) return notFound(res);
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
