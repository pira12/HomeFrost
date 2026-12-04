// The status pill at the top right: small ring gauges for how things are, instead of a sentence.
//   [ (Plex) (Sonarr) | 21 Apps | 12 CPU | 28 RAM | 65 Storage ]
// Apps that are down come first, as their own icon in a red ring, and open the app on click. Then a ring for how many
// apps are up (when status checks or containers say so), and the server's CPU, memory and storage use (when
// "Show server info" is on). Hovering shows the details: host name, uptime, load.
import { el, iconEl, resolveUrl, formatUptime, formatBytes } from '../common.js';
import { isDown } from '../status-summary.js';
import { $, st } from './state.js';
import { locale, t } from '../i18n.js';

const NS = 'http://www.w3.org/2000/svg';
const R = 15;                       // ring radius in a 36×36 box
const C = 2 * Math.PI * R;
const MAX_DOWN = 3;                 // down apps shown as icons; the rest become "+N"
let lastSig = '';

const svg = (tag, attrs) => { const n = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v); return n; };

// A ring filled to `fraction`, with `inner` (text or a node) in the middle.
function ring(fraction, state, inner) {
  const box = el('span', 'live-ring');
  box.dataset.state = state;
  const s = svg('svg', { viewBox: '0 0 36 36', 'aria-hidden': 'true' });
  s.append(svg('circle', { class: 'live-track', cx: 18, cy: 18, r: R }));
  const f = Math.max(0, Math.min(1, fraction ?? 0));
  if (f > 0) s.append(svg('circle', { class: 'live-fill', cx: 18, cy: 18, r: R, 'stroke-dasharray': `${(f * C).toFixed(2)} ${C.toFixed(2)}` }));
  box.append(s);
  const mid = el('span', 'live-mid');
  if (typeof inner === 'string') mid.textContent = inner; else if (inner) mid.append(inner);
  box.append(mid);
  return box;
}

function item({ fraction, state, inner, label, title, href, cls = '' }) {
  const node = el(href ? 'a' : 'span', `live-item${cls ? ` ${cls}` : ''}`);
  if (href) {
    node.href = href;
    if (st.data?.settings?.openInNewTab) { node.target = '_blank'; node.rel = 'noopener noreferrer'; }
  }
  node.title = title;
  node.setAttribute('aria-label', title);
  node.append(ring(fraction, state, inner), el('span', 'live-label', label));
  return node;
}

// Use as a share of a whole: calm below 70 %, yellow from 70 %, red from 90 %.
const useState = (f) => (f >= 0.9 ? 'error' : f >= 0.7 ? 'warn' : 'ok');
const pct = (f) => String(Math.round(f * 100));

export function renderLive() {
  const box = $('sys');
  const sys = st.data?.system || null;
  const apps = Array.isArray(st.data?.apps) ? st.data.apps : [];
  const known = apps.filter((a) => a.status || (a.state && a.state !== 'link'));
  const down = known.filter(isDown);
  const live = sys?.live || {};
  const sig = JSON.stringify([sys && [sys.hostname, sys.uptime && Math.floor(sys.uptime / 3600), sys.load?.toFixed(2), live.cpu?.toFixed(2), live.memory?.toFixed(2), live.storage?.toFixed(2)],
    known.length, down.map((a) => [a.id, a.title, a.icon, a.url])]);
  if (sig === lastSig) return;
  lastSig = sig;

  const items = [];
  const settings = st.data?.settings || {};
  for (const a of down.slice(0, MAX_DOWN)) {
    const why = a.state === 'stopped' ? t('Stopped') : a.status?.error || t('Down');
    items.push(item({
      fraction: 1, state: 'error', inner: iconEl(a, true), label: a.title, cls: 'is-down',
      title: `${t('{app} is down', { app: a.title })}: ${why}`, href: resolveUrl(a.url, settings.publicHost) || '',
    }));
  }
  if (down.length > MAX_DOWN) {
    const rest = down.slice(MAX_DOWN);
    items.push(item({ fraction: 1, state: 'error', inner: `+${rest.length}`, label: t('Down'), title: rest.map((a) => a.title).join(', ') }));
  }
  if (known.length) {
    const up = known.length - down.length;
    items.push(item({
      fraction: up / known.length, state: down.length ? 'error' : 'ok', inner: String(up), label: t('Apps'), cls: 'is-apps',
      title: down.length ? t('{up} of {n} apps are up', { up, n: known.length }) : known.length === 1 ? t('Your app is up') : t('All {n} apps are up', { n: known.length }),
    }));
  }
  const meters = [];
  if (sys) {
    const add = (f, label, title) => { if (Number.isFinite(f)) meters.push(item({ fraction: f, state: useState(f), inner: pct(f), label, title: `${title}: ${pct(f)}%` })); };
    add(live.cpu, 'CPU', 'CPU');
    add(live.memory, 'RAM', sys.memTotal ? `${t('Memory')} (${formatBytes(sys.memTotal)})` : t('Memory'));
    add(live.storage, t('Storage'), t('Storage'));
  }
  if (items.length && meters.length) items.push(el('span', 'live-sep'));
  items.push(...meters);

  box.replaceChildren(...items);
  box.classList.toggle('hidden', !items.length);
  box.classList.toggle('has-down', down.length > 0);
  // the details that don't need a ring: on hover, and for screen readers
  const details = sys ? [sys.hostname || t('Server'), sys.uptime ? `${t('Up')} ${formatUptime(sys.uptime)}` : '',
    sys.load != null ? `${t('Load')} ${sys.load.toLocaleString(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : ''].filter(Boolean).join(' · ') : '';
  box.title = details;
  box.setAttribute('aria-label', details ? `${t('Live status')}: ${details}` : t('Live status'));
}

/** New CPU/RAM/storage numbers from the live connection: moves the rings without reloading the dashboard. */
export function setSystemStats(v) {
  if (!st.data?.system || !v || typeof v !== 'object') return;
  st.data.system.live = { cpu: v.cpu ?? null, memory: v.memory ?? null, storage: v.storage ?? null };
  renderLive();
}
