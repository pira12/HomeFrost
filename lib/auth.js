// Password hashing (scrypt), sessions, login throttling and the one-time setup code.
import crypto from 'node:crypto';
import { promisify } from 'node:util';

const scrypt = promisify(crypto.scrypt);
const SCRYPT = { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };
export const SESSION_TTL_MS = 7 * 24 * 3600 * 1000;
export const MIN_PASSWORD = 10;

export async function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const hash = await scrypt(password, salt, 64, SCRYPT);
  return { salt: salt.toString('base64'), hash: hash.toString('base64'), N: SCRYPT.N, r: SCRYPT.r, p: SCRYPT.p };
}

export async function verifyPassword(password, rec) {
  if (!rec || typeof password !== 'string') return false;
  const expected = Buffer.from(rec.hash, 'base64');
  const got = await scrypt(password, Buffer.from(rec.salt, 'base64'), expected.length, {
    N: rec.N, r: rec.r, p: rec.p, maxmem: SCRYPT.maxmem,
  });
  return crypto.timingSafeEqual(expected, got);
}

export function safeEqual(a, b) {
  const x = crypto.createHash('sha256').update(String(a)).digest();
  const y = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(x, y);
}

// ---- sessions (in memory; a restart signs everyone out) ----
const sessions = new Map(); // sha256(token) -> { expires }
const digest = (t) => crypto.createHash('sha256').update(t).digest('hex');

export function createSession() {
  const token = crypto.randomBytes(32).toString('base64url');
  sessions.set(digest(token), { expires: Date.now() + SESSION_TTL_MS });
  return token;
}

export function checkSession(token) {
  if (!token) return false;
  const key = digest(token);
  const s = sessions.get(key);
  if (!s) return false;
  if (s.expires < Date.now()) { sessions.delete(key); return false; }
  return true;
}

export function destroySession(token) { if (token) sessions.delete(digest(token)); }
export function destroyAllSessions() { sessions.clear(); }

setInterval(() => {
  const now = Date.now();
  for (const [k, s] of sessions) if (s.expires < now) sessions.delete(k);
}, 3600 * 1000).unref();

// ---- login throttling: 5 free attempts per IP, then exponential lockout (max 15 min) ----
const attempts = new Map(); // ip -> { fails, until }

// IPv6 clients usually control a whole /64, so they're limited per /64 rather than per address.
export function throttleKey(ip) {
  let s = String(ip || 'unknown').toLowerCase();
  const v4 = s.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
  if (v4) return v4[1];
  if (!s.includes(':')) return s;
  s = s.split('%')[0];
  const [head, tail = ''] = s.split('::');
  const h = head ? head.split(':') : [];
  const t = s.includes('::') && tail ? tail.split(':') : [];
  const groups = s.includes('::') ? [...h, ...Array(Math.max(0, 8 - h.length - t.length)).fill('0'), ...t] : h;
  return `${groups.slice(0, 4).map((g) => g || '0').join(':')}::/64`;
}

// Call before any await. Counts the attempt up front (so parallel requests can't all slip
// through before the first failure is recorded) and returns the seconds to wait, or 0.
// A successful attempt calls throttleClear().
export function throttleAttempt(ip) {
  const key = throttleKey(ip);
  const now = Date.now();
  const a = attempts.get(key) || { fails: 0, until: 0 };
  if (a.until > now) return Math.ceil((a.until - now) / 1000);
  a.fails += 1;
  a.last = now;
  if (a.fails >= 5) a.until = now + Math.min(15 * 60, 30 * 2 ** (a.fails - 5)) * 1000;
  attempts.set(key, a);
  return 0;
}
export function throttleClear(ip) { attempts.delete(throttleKey(ip)); }

// Forget old entries so the map can't grow forever (e.g. from many IPv6 addresses).
setInterval(() => {
  const cutoff = Date.now() - 24 * 3600 * 1000;
  for (const [ip, a] of attempts) if (a.until < Date.now() && (a.last || 0) < cutoff) attempts.delete(ip);
}, 3600 * 1000).unref();

// ---- first-run setup code, printed to the container log ----
export function makeSetupCode() {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = crypto.randomBytes(8);
  let s = '';
  for (let i = 0; i < 8; i++) s += alphabet[bytes[i] % alphabet.length];
  return `${s.slice(0, 4)}-${s.slice(4)}`;
}
