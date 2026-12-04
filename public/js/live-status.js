// The status pill: small ring gauges for how things are, instead of sentences. The dashboard shows it at the top
// right (dashboard/live.js), the wall display next to its clock.
//   [ (Plex)(Sonarr) | (▶ Severance) (↓ 10 MB/s) | 21 Apps | 12 CPU | 28 RAM | 65 Storage | (☁ 12°) (15:30 Dentist) ]
// Apps that are down come first, as their own icon in a red ring, and open the app on click. Then what's happening,
// from the widgets on the dashboard: what's playing (Plex, Jellyfin, Emby, Tautulli), what's downloading (qBittorrent,
// Transmission, Deluge, SABnzbd, NZBGet). Then how many apps are up, the server's CPU, memory and storage (with
// "Show server info" on), the weather and the next thing on the calendar. Hover, focus or tap one for its details.
import { el, iconEl, resolveUrl, formatUptime, formatBytes } from './common.js';
import { isDown, MEDIA, DOWNLOADS } from './conditions.js';
import { fmt } from './widgets/format.js';
import { weatherIcon } from './widgets/weather.js';
import { locale, t } from './i18n.js';

const NS = 'http://www.w3.org/2000/svg';
const R = 15;                       // ring radius in a 36×36 box
const C = 2 * Math.PI * R;
const MAX_DOWN = 3;                 // down apps shown as icons; the rest become "+N"
// what the pill is drawn from: the /api/dashboard answer, the widget list, and whether down apps link to the app
let src = { data: null, widgets: [], links: true };

const svg = (tag, attrs) => { const n = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v); return n; };
const image = (token) => { const img = new Image(); img.alt = ''; img.decoding = 'async'; img.src = `/api/widget-image/${encodeURIComponent(String(token))}`; return img; };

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

// One gauge. With `details` (a function building the panel), hovering, focusing or tapping it shows them.
function item({ fraction, state, inner, label, title, href, cls = '', details }) {
  const node = el(href ? 'a' : details ? 'button' : 'span', `live-item${cls ? ` ${cls}` : ''}`);
  if (href) {
    node.href = href;
    if (src.data?.settings?.openInNewTab) { node.target = '_blank'; node.rel = 'noopener noreferrer'; }
  } else if (details) node.type = 'button';
  node.setAttribute('aria-label', title);
  if (details) node._details = details; else node.title = title;
  node.append(ring(fraction, state, inner), el('span', 'live-label', label));
  return node;
}

// Use as a share of a whole: calm below 70 %, yellow from 70 %, red from 90 %.
const useState = (f) => (f >= 0.9 ? 'error' : f >= 0.7 ? 'warn' : 'ok');
const pct = (f) => String(Math.round(f * 100));

// ---- what the widgets say ----
const widgetsOf = (types) => (src.widgets || []).filter((w) => types.has(w.type) && w.data && !w.error);

function playing() {
  const sessions = [];
  const seen = new Set();   // Tautulli and Plex (or two widgets on one server) report the same streams
  for (const w of widgetsOf(MEDIA)) for (const s of w.data.sessions || []) {
    const key = [s?.title, s?.subtitle, s?.user, s?.device].join('\n');
    if (!s || !s.title || seen.has(key)) continue;
    seen.add(key);
    sessions.push({ ...s, service: w.title });
  }
  return sessions.sort((a, b) => (a.state === 'paused') - (b.state === 'paused'));
}

function downloading() {
  const list = widgetsOf(DOWNLOADS);
  if (!list.length) return null;
  let down = 0, active = 0;
  const items = [];
  for (const w of list) {
    down += Number(w.data.down) || 0;
    active += Number(w.data.active) || 0;
    for (const i of w.data.items || []) if (i && i.progress < 1) items.push({ ...i, service: w.title });
  }
  if (!active && !items.length) return null;
  return { down, active: active || items.length, items };
}

const weatherNow = () => widgetsOf(new Set(['weather'])).find((w) => w.data.temperature != null)?.data || null;

function nextEvent(now = Date.now()) {
  const events = [];
  for (const w of widgetsOf(new Set(['calendar']))) for (const e of w.data.events || []) if (e?.start) events.push(e);
  const soon = events
    .map((e) => ({ ...e, at: e.allDay ? new Date(`${e.start}T00:00`).getTime() : Date.parse(e.start) }))
    .filter((e) => Number.isFinite(e.at) && (e.allDay ? e.at + 86_400_000 > now : e.at > now - 30 * 60_000))
    .sort((a, b) => a.at - b.at);
  return soon.length ? soon : null;
}

const when = (e) => {
  const d = new Date(e.at);
  const today = new Date(); const tomorrow = new Date(Date.now() + 86_400_000);
  const day = d.toDateString() === today.toDateString() ? t('Today') : d.toDateString() === tomorrow.toDateString() ? t('Tomorrow') : d.toLocaleDateString(locale, { weekday: 'short' });
  return e.allDay ? day : `${day} ${d.toLocaleTimeString(locale, { hour: 'numeric', minute: '2-digit' })}`;
};

// ---- the details panel (one, shared) ----
let pop = null;
let popFor = null;
function showDetails(node) {
  if (!node?._details) { hideDetails(); return; }
  pop ||= Object.assign(el('div', 'live-pop glass'), { id: 'live-pop' });
  pop.setAttribute('role', 'tooltip');
  pop.replaceChildren(node._details());
  document.body.append(pop);
  const r = node.getBoundingClientRect();
  const w = Math.min(320, window.innerWidth - 32);
  pop.style.width = `${w}px`;
  pop.style.left = `${Math.max(16, Math.min(window.innerWidth - w - 16, r.left + r.width / 2 - w / 2))}px`;
  pop.style.top = `${r.bottom + window.scrollY + 8}px`;
  node.setAttribute('aria-describedby', 'live-pop');
  popFor = node;
}
function hideDetails() { pop?.remove(); popFor?.removeAttribute('aria-describedby'); popFor = null; }
const detailRow = (title, sub, frac) => {
  const r = el('div', 'live-pop-row');
  r.append(el('div', 'live-pop-title', title));
  if (sub) r.append(el('div', 'live-pop-sub', sub));
  if (Number.isFinite(frac)) { const bar = el('div', 'live-pop-bar'); const fill = el('span'); fill.style.width = `${Math.round(Math.max(0, Math.min(1, frac)) * 100)}%`; bar.append(fill); r.append(bar); }
  return r;
};
const panel = (heading, rows) => { const f = document.createDocumentFragment(); f.append(el('div', 'live-pop-head', heading), ...rows); return f; };

function wire(box) {
  if (box.dataset.wired) return;
  box.dataset.wired = '1';
  const target = (e) => e.target.closest?.('.live-item');
  box.addEventListener('pointerover', (e) => { if (e.pointerType === 'mouse') showDetails(target(e)); });
  box.addEventListener('pointerout', (e) => { if (e.pointerType === 'mouse' && !box.contains(e.relatedTarget)) hideDetails(); });
  box.addEventListener('focusin', (e) => showDetails(target(e)));
  box.addEventListener('focusout', (e) => { if (!box.contains(e.relatedTarget)) hideDetails(); });
  // touch: a tap opens the details, another tap (or a tap elsewhere) closes them
  box.addEventListener('pointerdown', (e) => { if (e.pointerType === 'mouse') return; const n = target(e); if (n?._details) { if (popFor === n) hideDetails(); else showDetails(n); } });
  box.addEventListener('scroll', hideDetails, { passive: true });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && popFor) hideDetails(); });
  document.addEventListener('pointerdown', (e) => { if (popFor && !box.contains(e.target)) hideDetails(); });
}

/** Draws the pill into `box` from { data: the /api/dashboard answer, widgets: the /api/widgets list, links }. */
export function renderLiveStatus(box, { data, widgets, links = true }) {
  src = { data, widgets: widgets || [], links };
  const sys = data?.system || null;
  const apps = Array.isArray(data?.apps) ? data.apps : [];
  const known = apps.filter((a) => a.status || (a.state && a.state !== 'link'));
  const down = known.filter(isDown);
  const live = sys?.live || {};
  const media = playing();
  const dl = downloading();
  const weather = weatherNow();
  const events = nextEvent();
  const sig = JSON.stringify([sys && [sys.hostname, sys.uptime && Math.floor(sys.uptime / 3600), sys.load?.toFixed(2), live.cpu?.toFixed(2), live.memory?.toFixed(2), live.storage?.toFixed(2)],
    known.length, down.map((a) => [a.id, a.title, a.icon, a.url]), media, dl, weather && [weather.temperature, weather.icon, weather.condition], events?.slice(0, 3)]);
  if (sig === box._liveSig) return;
  box._liveSig = sig;
  const reopen = popFor?.dataset.key;

  const settings = data?.settings || {};
  const groups = [[], [], [], []];   // down apps · activity · apps and the server · weather and calendar
  for (const a of down.slice(0, MAX_DOWN)) {
    const why = a.state === 'stopped' ? t('Stopped') : a.status?.error || t('Down');
    groups[0].push(item({
      fraction: 1, state: 'error', inner: iconEl(a, true), label: a.title, cls: 'is-down',
      title: `${t('{app} is down', { app: a.title })}: ${why}`, href: links ? resolveUrl(a.url, settings.publicHost) || '' : '',
    }));
  }
  if (down.length > MAX_DOWN) {
    const rest = down.slice(MAX_DOWN);
    groups[0].push(item({
      fraction: 1, state: 'error', inner: `+${rest.length}`, label: t('Down'), cls: 'is-down', title: rest.map((a) => a.title).join(', '),
      details: () => panel(t('{n} apps are down', { n: down.length }), rest.map((a) => detailRow(a.title, a.state === 'stopped' ? t('Stopped') : a.status?.error || t('Down')))),
    }));
  }

  if (media.length) {
    const first = media[0];
    const n = media.filter((s) => s.state !== 'paused').length;
    groups[1].push(item({
      fraction: Number.isFinite(first.progress) ? first.progress : 0, state: first.state === 'paused' ? 'idle' : 'ok', cls: 'is-media',
      inner: first.image ? image(first.image) : '▶', label: media.length > 1 ? t('{n} playing', { n: media.length }) : first.title,
      title: n ? t('{n} playing', { n }) : t('Paused'),
      details: () => panel(t('Playing now'), media.slice(0, 6).map((s) => detailRow(
        `${s.state === 'paused' ? '❚❚ ' : ''}${s.title}${s.subtitle ? ` · ${s.subtitle}` : ''}`,
        [s.user, s.device, s.remaining ? t('{time} left', { time: fmt.duration(s.remaining) }) : ''].filter(Boolean).join(' · '),
        s.progress,
      ))),
    }));
  }
  if (dl) {
    const avg = dl.items.length ? dl.items.reduce((sum, i) => sum + (Number(i.progress) || 0), 0) / dl.items.length : 0;
    groups[1].push(item({
      fraction: avg, state: 'ok', cls: 'is-downloads', inner: String(dl.active), label: dl.down ? fmt.speed(dl.down) : t('Downloads'),
      title: t('{n} downloading', { n: dl.active }),
      details: () => panel(`${t('{n} downloading', { n: dl.active })}${dl.down ? ` · ${fmt.speed(dl.down)}` : ''}`, dl.items.slice(0, 6).map((i) => detailRow(
        i.name,
        [fmt.percent(i.progress), i.down ? fmt.speed(i.down) : '', i.eta ? t('{time} left', { time: fmt.duration(i.eta) }) : '', i.service].filter(Boolean).join(' · '),
        i.progress,
      ))),
    }));
  }

  if (known.length) {
    const up = known.length - down.length;
    groups[2].push(item({
      fraction: up / known.length, state: down.length ? 'error' : 'ok', inner: String(up), label: t('Apps'), cls: 'is-apps',
      title: down.length ? t('{up} of {n} apps are up', { up, n: known.length }) : known.length === 1 ? t('Your app is up') : t('All {n} apps are up', { n: known.length }),
    }));
  }
  if (sys) {
    const host = [sys.hostname || t('Server'), sys.uptime ? `${t('Up')} ${formatUptime(sys.uptime)}` : '',
      sys.load != null ? `${t('Load')} ${sys.load.toLocaleString(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : ''].filter(Boolean).join(' · ');
    const add = (f, label, what, extra = '') => {
      if (!Number.isFinite(f)) return;
      groups[2].push(item({ fraction: f, state: useState(f), inner: pct(f), label, title: `${what}: ${pct(f)}%`, cls: `is-${label.toLowerCase()}`,
        details: () => panel(`${what}: ${pct(f)}%${extra}`, [detailRow(host, '', f)]) }));
    };
    add(live.cpu, 'CPU', 'CPU');
    add(live.memory, 'RAM', t('Memory'), sys.memTotal ? ` (${formatBytes(sys.memTotal)})` : '');
    add(live.storage, t('Storage'), t('Storage'));
  }

  if (weather) {
    const temp = `${Math.round(weather.temperature)}°`;
    groups[3].push(item({
      fraction: 0, state: 'idle', cls: 'is-weather', inner: weatherIcon(weather.icon, weather.day !== false), label: temp,
      title: `${weather.place ? `${weather.place}: ` : ''}${temp} ${weather.condition || ''}`.trim(),
      details: () => panel(`${weather.place || t('Weather')} · ${Math.round(weather.temperature)}${weather.unit || '°'}`, [detailRow(
        weather.condition || '',
        [weather.feelsLike != null ? `${t('Feels like')} ${Math.round(weather.feelsLike)}°` : '', weather.today ? `↑ ${Math.round(weather.today.high)}°  ↓ ${Math.round(weather.today.low)}°` : '', weather.wind != null ? `${Math.round(weather.wind)} ${weather.windUnit || ''}` : ''].filter(Boolean).join(' · '),
      )]),
    }));
  }
  if (events) {
    const e = events[0];
    const soon = !e.allDay && e.at - Date.now() < 3600_000;
    const d = new Date(e.at);
    groups[3].push(item({
      fraction: soon ? 1 - Math.max(0, e.at - Date.now()) / 3600_000 : 0, state: soon ? 'warn' : 'idle', cls: 'is-event',
      inner: e.allDay ? String(d.getDate()) : d.toLocaleTimeString(locale, { hour: 'numeric', minute: '2-digit', hour12: false }),
      label: e.title, title: `${when(e)}: ${e.title}`,
      details: () => panel(t('Coming up'), events.slice(0, 5).map((x) => detailRow(x.title, [when(x), x.sub, x.source].filter(Boolean).join(' · ')))),
    }));
  }

  const items = [];
  for (const g of groups) {
    if (!g.length) continue;
    if (items.length) items.push(el('span', 'live-sep'));
    items.push(...g);
  }
  for (const n of items) if (n.classList.contains('live-item')) n.dataset.key = n.className;
  wire(box);
  box.replaceChildren(...items);
  box.classList.toggle('hidden', !items.length);
  box.classList.toggle('has-down', down.length > 0);
  box.setAttribute('aria-label', t('Live status'));
  // keep the open details open across an update
  if (reopen) { const again = [...box.querySelectorAll('.live-item')].find((n) => n.dataset.key === reopen); if (again && again._details) showDetails(again); else hideDetails(); }
}
