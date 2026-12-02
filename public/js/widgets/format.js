// DOM-free formatters shared by every widget (re-exported by kit.js as `fmt`).
// All of them return '–' for null / undefined / NaN so renderers never print "NaN".
import { lang, locale, t as tr } from '../i18n.js';
const DASH = '–';
const numberLocale = lang === 'en' ? 'en-US' : locale || lang;
const decimal = new Intl.NumberFormat(numberLocale, { maximumFractionDigits: 1, useGrouping: false });
const bad = (n) => n == null || typeof n !== 'number' || !Number.isFinite(n);

function scaled(n, units, base) {
  let v = Math.abs(n);
  let i = 0;
  while (v >= base && i < units.length - 1) { v /= base; i++; }
  // one decimal below 10, none above; trailing ".0" dropped
  const s = i === 0 ? String(Math.round(v)) : decimal.format(v < 10 ? Math.round(v * 10) / 10 : Math.round(v));
  return `${n < 0 ? '-' : ''}${s} ${units[i]}`;
}

export const fmt = {
  /** 1536 -> '1.5 KB' (binary, 1024) */
  bytes: (n) => (bad(n) ? DASH : scaled(n, ['B', 'KB', 'MB', 'GB', 'TB', 'PB'], 1024)),
  /** bytes per second, decimal units like network tools: 2_500_000 -> '2.5 MB/s' */
  speed: (n) => (bad(n) ? DASH : scaled(n, ['B/s', 'kB/s', 'MB/s', 'GB/s'], 1000)),
  /** seconds -> '45s' | '2m 5s' | '1h 2m' | '1d 1h' */
  duration(s) {
    if (bad(s) || s < 0) return DASH;
    s = Math.floor(s);
    const d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
    if (d) return `${d}d ${h}h`;
    if (h) return `${h}h ${m}m`;
    if (m) return `${m}m ${sec}s`;
    return `${sec}s`;
  },
  /** fraction 0..1 -> '42%' */
  percent: (f) => (bad(f) ? DASH : `${Math.round(f * 100)}%`),
  /** 1234 -> '1,234'; { compact: true } -> '1.2K' */
  number(n, { compact = false } = {}) {
    if (bad(n)) return DASH;
    return new Intl.NumberFormat(numberLocale, compact ? { notation: 'compact', maximumFractionDigits: 1 } : { maximumFractionDigits: 1 }).format(n);
  },
  /** temp('metric' | 'imperial') -> (celsius) => '22°C' / '72°F'. Input is always Celsius. */
  temp: (units) => (c) => {
    if (bad(c)) return DASH;
    return units === 'imperial' ? `${Math.round(c * 9 / 5 + 32)}°F` : `${Math.round(c)}°C`;
  },
  /** Date | ISO string | ms -> 'just now' | '3 min ago' | '2 h ago' | '3 d ago' | 'in 5 min'. `now` is injectable. */
  relTime(t, now = Date.now()) {
    if (t == null || t === '') return DASH;
    const ms = typeof t === 'number' ? t : new Date(t).getTime();
    if (!Number.isFinite(ms)) return DASH;
    const diff = Math.round((now - ms) / 1000);
    const abs = Math.abs(diff);
    const future = diff < 0;
    let text;
    if (abs < 45) return tr('just now');
    if (abs < 3600) text = `${Math.max(1, Math.round(abs / 60))} min`;
    else if (abs < 86400) text = `${Math.round(abs / 3600)} h`;
    else text = `${Math.round(abs / 86400)} d`;
    return future ? tr('in {time}', { time: text }) : tr('{time} ago', { time: text });
  },
};

/** Tile badge text: '' (hidden) for empty or exactly 0; one decimal under 10; '99+' above 99; negatives as-is. */
export function badgeText(v) {
  if (v == null || v === '' || v === 0 || v === false) return '';
  if (typeof v !== 'number') return String(v).slice(0, 4);
  if (!Number.isFinite(v)) return '';
  const r1 = Math.round(v * 10) / 10;
  if (Math.abs(r1) < 10 && !Number.isInteger(r1)) return r1.toFixed(1);
  if (r1 === 0) return '<0.1';
  const r = Math.round(v);
  return r > 99 ? '99+' : String(r);
}
