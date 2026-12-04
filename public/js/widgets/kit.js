// Widget toolkit. Every widget renderer builds its card body from these blocks and writes (almost) no CSS.
//
// RENDERER CONTRACT (one file per widget type: public/js/widgets/<type>.js, type = /^[a-z0-9-]+$/)
//
//   import { stat, stats, meter, rows, row, empty, fmt } from './kit.js';
//   export function render(el, data, { size, view, title }) {
//     el.append(stats([{ label: 'Streams', value: data.streams }]));
//   }
//
//   - `el` is an empty body element (already cleared). Append to it; do not touch its parents.
//   - `data` is the type's fetch() output, never null (the host shows a shimmer / error line itself).
//   - `size` is 'small' | 'medium' | 'large' (the size the user picked, always one the type declares).
//     Small = about 1 grid cell (~200 px wide): show 1-2 numbers. Medium = 2 cells. Large = full row.
//   - `view` is the id of the chosen view from the type's `views`.
//   - Build DOM with this kit only. Service text goes through el()/textContent; NEVER innerHTML with data.
//   - Images: pass the token from data to row({ image }) (shown via /api/widget-image/<token>).
//     Icons: pass an icon-library name to row({ icon }) (shown via /icons/auto/<name>).
//     Links: pass the URL through safeLink() first (http/https only), or give row({ href }).
//   - Throwing is safe: the host replaces the body with "This widget could not be shown".
//   - render() may return a cleanup function (or a Promise of one). The host calls it before the next
//     render and when the widget is removed. Use it for timers (see clock.js).
//   - States: 'ok' (green) | 'warn' (yellow) | 'error' (red) | 'idle' (grey). Anything else = neutral.
//
// Building blocks (all return an Element):
//   el(tag, cls?, text?)
//   stat({ label, value, unit?, sub?, state? })        big number with a small label and optional sub line
//   stats(items[])                                      responsive row of stat()s (wraps; 1-4 items look best)
//   meter({ label, value, max = 100, unit?, state? })   label + "value unit" on one line, bar below
//   progress(fraction 0..1, state?)                     thin bar
//   ring({ fraction 0..1, state?, inner?, size? })      ring gauge with a value (or a Node) in the middle
//   sparkline(values[], { state?, label? })             small line chart of recent values, oldest first
//   chip(text, state?)                                  a status word with its dot: "● Up"
//   row({ image?, imageShape?: 'square'|'poster'|'wide', icon?, title, subtitle?, right?, progress?, state?, href? })
//        `right` may be a string or a Node; `progress` is a fraction; `state` shows a status dot
//   rows(items[], { max = 6 })                          list of row()s, "+N more" when truncated
//   dot(state)                                          small status dot
//   empty(text)                                         centred muted message
//   skeleton(lines = 3)                                 loading shimmer
//   safeLink(url) -> url | ''                           http(s) only
//   fmt.{ bytes, speed, duration, relTime, percent, number, temp(units) }   see format.js
import { el, iconEl } from '../common.js';
import { fmt } from './format.js';
import { t } from '../i18n.js';

export { el, fmt };

const STATES = new Set(['ok', 'warn', 'error', 'idle']);
const withState = (node, state) => { if (STATES.has(state)) node.dataset.state = state; return node; };
const clamp01 = (n) => (Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : 0);
const text = (v) => (v == null ? '' : String(v));

/** Icon-library names only (never URLs), so service data cannot make the browser load external images. */
export const isIconName = (v) => typeof v === 'string' && /^[a-z0-9][a-z0-9._-]{0,80}$/i.test(v);

export function safeLink(url) {
  try {
    const u = new URL(String(url));
    return u.protocol === 'http:' || u.protocol === 'https:' ? u.href : '';
  } catch { return ''; }
}

export function dot(state) {
  const s = STATES.has(state) ? state : 'idle';
  return withState(el('span', `dot w-dot ${s === 'warn' ? 'starting' : s}`), s);
}

export function progress(fraction, state) {
  const f = clamp01(fraction);
  const bar = el('div', 'w-bar');
  bar.setAttribute('role', 'progressbar');
  bar.setAttribute('aria-valuemin', '0');
  bar.setAttribute('aria-valuemax', '100');
  bar.setAttribute('aria-valuenow', String(Math.round(f * 100)));
  const fill = el('span', 'w-bar-fill');
  fill.style.setProperty('--p', String(f));
  bar.append(fill);
  return withState(bar, state);
}

const SVG = 'http://www.w3.org/2000/svg';
const svgEl = (tag, attrs) => { const n = document.createElementNS(SVG, tag); for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, String(v)); return n; };

export function ring({ fraction, state, inner, size = 56 } = {}) {
  const f = clamp01(fraction);
  const box = el('span', 'w-ring');
  box.style.setProperty('--size', `${size}px`);
  box.setAttribute('role', 'img');
  box.setAttribute('aria-label', `${Math.round(f * 100)}%`);
  const r = 15.5;
  const c = 2 * Math.PI * r;
  const s = svgEl('svg', { viewBox: '0 0 36 36', 'aria-hidden': 'true' });
  s.append(svgEl('circle', { class: 'w-ring-track', cx: 18, cy: 18, r }));
  if (f > 0) s.append(svgEl('circle', { class: 'w-ring-fill', cx: 18, cy: 18, r, 'stroke-dasharray': `${(f * c).toFixed(2)} ${c.toFixed(2)}` }));
  const mid = el('span', 'w-ring-mid');
  if (inner instanceof Node) mid.append(inner); else mid.textContent = text(inner);
  box.append(s, mid);
  return withState(box, state);
}

export function sparkline(values = [], { state, label } = {}) {
  const v = values.filter(Number.isFinite);
  const w = 100;
  const h = 28;
  const box = el('span', 'w-spark');
  if (v.length < 2) return box;
  const lo = Math.min(...v);
  const hi = Math.max(...v);
  const span = hi - lo || 1;
  const pts = v.map((n, i) => [(i / (v.length - 1)) * w, hi === lo ? h / 2 : h - 2 - ((n - lo) / span) * (h - 4)]);
  const line = pts.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)},${y.toFixed(1)}`).join('');
  const s = svgEl('svg', { viewBox: `0 0 ${w} ${h}`, preserveAspectRatio: 'none', 'aria-hidden': 'true' });
  s.append(svgEl('path', { class: 'w-spark-area', d: `${line}L${w},${h}L0,${h}Z` }), svgEl('path', { class: 'w-spark-line', d: line }));
  const [x, y] = pts.at(-1);
  s.append(svgEl('circle', { class: 'w-spark-dot', cx: x, cy: y, r: 2.2 }));
  box.append(s);
  if (label) { box.setAttribute('role', 'img'); box.setAttribute('aria-label', label); }
  return withState(box, state);
}

export function chip(value, state) {
  const c = el('span', 'w-chip');
  c.append(dot(state), el('span', '', text(value)));
  return withState(c, state);
}

export function stat({ label, value, unit, sub, state } = {}) {
  const s = el('div', 'w-stat');
  const v = el('div', 'w-stat-value', text(value));
  if (unit) v.append(el('span', 'w-stat-unit', unit));
  s.append(v);
  if (label) s.append(el('div', 'w-stat-label', label));
  if (sub) s.append(el('div', 'w-stat-sub', sub));
  return withState(s, state);
}

export function stats(items = []) {
  const w = el('div', 'w-stats');
  for (const it of items) w.append(stat(it));
  return w;
}

export function meter({ label, value, max = 100, unit, state } = {}) {
  const m = el('div', 'w-meter');
  const head = el('div', 'w-meter-head');
  head.append(el('span', 'w-meter-label', text(label)));
  const shown = fmt.number(Number(value));
  head.append(el('span', 'w-meter-value', unit ? `${shown} ${unit}` : shown));
  m.append(head, progress(max > 0 ? Number(value) / max : 0, state));
  return withState(m, state);
}

function thumb({ image, imageShape = 'square', icon, title }) {
  if (image) {
    const box = el('span', `w-thumb ${imageShape === 'poster' || imageShape === 'wide' ? imageShape : ''}`);
    const img = new Image();
    img.alt = '';
    img.decoding = 'async';
    img.loading = 'lazy';
    img.referrerPolicy = 'no-referrer';
    img.addEventListener('error', () => img.remove());
    img.src = `/api/widget-image/${encodeURIComponent(String(image))}`;
    box.append(img);
    return box;
  }
  if (icon && isIconName(icon)) {
    const i = iconEl({ title: title || '?', icon: String(icon) }, true);
    i.classList.add('w-icon');
    return i;
  }
  return null;
}

export function row({ image, imageShape, icon, title, subtitle, right, progress: frac, state, href } = {}) {
  const url = href ? safeLink(href) : '';
  const r = el(url ? 'a' : 'div', 'w-row');
  if (url) { r.href = url; r.target = '_blank'; r.rel = 'noopener noreferrer'; }
  const th = thumb({ image, imageShape, icon, title });
  if (th) r.append(th);
  else if (state) r.append(dot(state));
  const main = el('div', 'w-row-main');
  const line = el('div', 'w-row-title', text(title));
  if (th && state) line.prepend(dot(state));
  main.append(line);
  if (subtitle) main.append(el('div', 'w-row-sub', text(subtitle)));
  if (frac != null) main.append(progress(frac, state));
  r.append(main);
  if (right != null && right !== '') {
    const rt = el('div', 'w-row-right');
    if (right instanceof Node) rt.append(right); else rt.textContent = String(right);
    r.append(rt);
  }
  return withState(r, state);
}

export function rows(items = [], { max = 6 } = {}) {
  const list = el('div', 'w-rows');
  const shown = items.slice(0, Math.max(0, max));
  for (const it of shown) list.append(row(it));
  if (items.length > shown.length) list.append(el('div', 'w-more', t('+{n} more', { n: items.length - shown.length })));
  return list;
}

export function empty(msg) {
  return el('div', 'w-empty', text(msg));
}

export function skeleton(lines = 3) {
  const s = el('div', 'w-skeleton');
  s.setAttribute('aria-hidden', 'true');
  for (let i = 0; i < lines; i++) s.append(el('span', i === 0 ? 'w-sk-big' : 'w-sk-line'));
  return s;
}
