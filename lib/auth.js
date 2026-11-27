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

export function throttleCheck(ip) {
  const a = attempts.get(ip);
  if (a && a.until > Date.now()) return Math.ceil((a.until - Date.now()) / 1000);
  return 0;
}
export function throttleFail(ip) {
  const a = attempts.get(ip) || { fails: 0, until: 0 };
  a.fails += 1;
  a.last = Date.now();
  if (a.fails >= 5) a.until = Date.now() + Math.min(15 * 60, 30 * 2 ** (a.fails - 5)) * 1000;
  attempts.set(ip, a);
}
export function throttleClear(ip) { attempts.delete(ip); }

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
