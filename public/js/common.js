// Shared helpers for the dashboard and admin pages.
// Icons come from HomeFrost's built-in library (dashboard-icons, cached on the server).
import { locale } from './i18n.js';
const ICON_LIB = '/icons/auto';

export async function api(path, { method = 'GET', body } = {}) {
  const opts = { method, credentials: 'same-origin', headers: {} };
  if (method !== 'GET') {
    opts.headers['Content-Type'] = 'application/json';
    opts.body = JSON.stringify(body ?? {});
  }
  const res = await fetch(path, opts);
  let data = {};
  try { data = await res.json(); } catch { /* empty body */ }
  if (!res.ok) {
    const err = new Error(data.error || `Request failed (${res.status})`);
    err.status = res.status;
    throw err;
  }
  return data;
}

export function resolveUrl(url, publicHost) {
  if (!url) return '';
  let host = publicHost || location.hostname;
  if (host.includes(':') && !host.startsWith('[')) host = `[${host}]`;
  return url.replaceAll('{host}', host);
}

export function iconSources(app) {
  const out = [];
  const i = (app.icon || '').trim();
  if (i) {
    if (/^https?:\/\//i.test(i)) out.push(i);
    else if (/^builtin:[a-z0-9-]+$/.test(i)) out.push(`/icons-builtin/${i.slice(8)}.svg`); // HomeFrost's own icons, for widgets the library has none for
    else out.push(`${ICON_LIB}/${encodeURIComponent(i.toLowerCase())}`);
  }
  for (const c of app.iconCandidates || []) if (c) out.push(`${ICON_LIB}/${encodeURIComponent(c)}`);
  // Last resort for an app on the dashboard: the icon its own website uses.
  if (app.id && /^https?:\/\//i.test(app.url || '')) out.push(`/icons/site/${encodeURIComponent(app.id)}`);
  return [...new Set(out)];
}

function hue(s) {
  let h = 0;
  for (const ch of String(s)) h = (h * 31 + ch.codePointAt(0)) >>> 0;
  return h % 360;
}

export function iconEl(app, small = false) {
  const wrap = document.createElement('div');
  wrap.className = `app-icon${small ? ' small' : ''}`;
  wrap.style.setProperty('--hue', hue(app.title || '?'));
  const mono = document.createElement('span');
  mono.className = 'mono';
  mono.textContent = (app.title || '?').trim().charAt(0).toUpperCase();
  wrap.append(mono);

  const srcs = iconSources(app);
  if (srcs.length) {
    const img = new Image();
    img.alt = '';
    img.decoding = 'async';
    img.loading = 'lazy';
    img.referrerPolicy = 'no-referrer';
    let n = 0;
    img.addEventListener('error', () => { n += 1; if (n < srcs.length) img.src = srcs[n]; else img.remove(); });
    img.addEventListener('load', () => wrap.classList.add('has-img'));
    img.src = srcs[0];
    wrap.append(img);
  }
  return wrap;
}

export function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}

// The whole theme (wallpaper, colours, glass, fonts), see theme.js.
export { applyTheme as applyWallpaper } from './theme.js';

// 12- or 24-hour times everywhere (the header clock, calendar, upcoming episodes…), from Appearance.
let hourOpts = {};
export function setTimeFormat(opts) { hourOpts = { ...opts }; }
/** Time of day as text, e.g. "9:41 PM" or "21:41", following the chosen 12/24-hour setting. */
export function timeText(date, extra = {}) {
  return new Date(date).toLocaleTimeString(locale, { hour: 'numeric', minute: '2-digit', ...hourOpts, ...extra });
}
export const timeOptions = () => ({ ...hourOpts });

// The big clock: the AM/PM part is drawn smaller, like on a phone's lock screen.
export function renderClock(node, now, { seconds = false } = {}) {
  const parts = new Intl.DateTimeFormat(locale, { hour: 'numeric', minute: '2-digit', ...(seconds ? { second: '2-digit' } : {}), ...timeOptions() }).formatToParts(now);
  const main = parts.filter((p) => p.type !== 'dayPeriod').map((p) => p.value).join('').trim();
  const period = parts.find((p) => p.type === 'dayPeriod')?.value || '';
  const key = `${main}|${period}`;
  if (node.dataset.t === key) return;
  node.dataset.t = key;
  node.replaceChildren(main);
  if (period) { const s = document.createElement('span'); s.className = 'ampm'; s.textContent = period; node.append(s); }
}


export function sortGroups(names, order = []) {
  const idx = (g) => { const i = order.findIndex((o) => o.toLowerCase() === g.toLowerCase()); return i < 0 ? 1e6 : i; };
  return names.sort((a, b) => idx(a) - idx(b) || a.localeCompare(b));
}

let toastTimer;
export function toast(msg, isError = false) {
  let t = document.getElementById('toast');
  if (!t) { t = el('div', 'glass'); t.id = 'toast'; t.setAttribute('role', 'status'); document.body.append(t); }
  t.textContent = msg;
  t.classList.toggle('error', isError);
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 2600);
}

export function formatUptime(s) {
  if (!s && s !== 0) return '';
  const d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60);
  return d ? `${d}d ${h}h` : h ? `${h}h ${m}m` : `${m}m`;
}
export const formatBytes = (b) => (b ? `${Math.round(b / 2 ** 30)} GB` : '');
