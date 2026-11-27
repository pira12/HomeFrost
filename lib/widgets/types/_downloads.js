// Shared helpers for the download-client widgets (qBittorrent, Transmission, Deluge, SABnzbd, NZBGet).
// Output shape of every client:
//   active:   { down, up, active, items: [{ name, progress 0..1, down, up, eta (s|null), state }] }
//   overview: { down, up, active, seeding, total, free }          (bytes, bytes/s; unknown = null)
import { WidgetError } from '../http.js';

export const MAX_ITEMS = 50;

export const VIEWS = { active: 'Active downloads', overview: 'Overview' };
export const SIZES = ['small', 'medium', 'large'];

export const num = (v) => { const n = typeof v === 'string' && v.trim() !== '' ? Number(v) : v; return typeof n === 'number' && Number.isFinite(n) ? n : null; };

export const unexpected = (name) => new WidgetError(`${name} returned unexpected data`);

/** Seconds, or null when the client reports "unknown" (negative, zero, or absurdly large). */
export function etaOrNull(s) {
  const n = num(s);
  return n === null || n <= 0 || n >= 8640000 ? null : Math.round(n);
}

export const clamp01 = (n) => (n === null ? 0 : Math.min(1, Math.max(0, n)));

/** "1:02:03" or "0:00:12" -> seconds; anything else -> null. */
export function clockToSeconds(s) {
  const m = /^(\d+):(\d{1,2}):(\d{1,2})$/.exec(String(s ?? '').trim());
  if (!m) return null;
  const t = Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]);
  return t > 0 ? t : null;
}

export function secretOf(secrets, key) {
  const v = secrets && secrets[key];
  return typeof v === 'string' && v !== '' ? v : '';
}

/** Fastest first, then the rest in client order; trimmed to the output cap. */
export function sortItems(items) {
  return items
    .map((it, i) => ({ it, i }))
    .sort((a, b) => (b.it.down || 0) - (a.it.down || 0) || a.i - b.i)
    .map((x) => x.it)
    .slice(0, MAX_ITEMS);
}

export function trimName(name) {
  const s = typeof name === 'string' && name ? name : 'Unnamed';
  return s.length > 200 ? s.slice(0, 199) + '…' : s;
}
