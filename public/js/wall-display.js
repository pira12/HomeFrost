// The wall display at /wall: the time, how the apps are doing, and the widgets of one or more dashboard pages,
// taking turns. Made for a wall tablet or a spare monitor: big, nothing to hover, links don't navigate away,
// the screen stays awake, it dims at night, and the pointer hides. Admin → Dashboard → Wall display sets it up.
//
//   /wall               takes turns with the pages chosen in the admin page (the first page if none)
//   /wall?page=<id>     stays on that page: two screens can show two different pages
//
// A page can show only while something holds (Admin → Wall display → Show): at certain hours, while something
// plays or downloads, while an app is down, or while a widget's value crosses a line. "Jump to it" turns to such a
// page as soon as it starts to hold, unless someone is touching the screen.
//
// A touch holds the current page for two minutes and lifts the night dimming for one; swiping sideways or tapping
// the dots at the bottom turns the page.
import { api, el, iconEl, applyWallpaper, renderClock, setTimeFormat } from './common.js';
import { hourOptions } from './theme.js';
import { renderWidgets } from './widgets/host.js';
import { locale, t, translatePage } from './i18n.js';
import { statusSummary } from './status-summary.js';
import { renderLiveStatus } from './live-status.js';
import { isNight, wallPages } from './wall-logic.js';

const $ = (id) => document.getElementById(id);
const HOLD_MS = 2 * 60 * 1000;
const LIFT_MS = 60 * 1000;
const pinned = new URLSearchParams(location.search).get('page');

let data = null;
let widgets = [];
let index = 0;
let heldUntil = 0;
let liftedUntil = 0;
let turnedAt = Date.now();
let shownKey = '';
let lastHours = '';
let refit = 0;
let lastMinute = -1;

const settings = () => data?.settings || {};
const wall = () => settings().wall || { pages: [], every: 60, status: true, nightFrom: '22:00', nightTo: '07:00', dim: 80 };
const allPages = () => settings().pages || [];
const firstPage = () => allPages()[0]?.id || '';
const pageOf = (id) => (allPages().some((p) => p.id === id) ? id : firstPage());

const turns = () => wallPages(allPages(), wall().pages, pinned, { when: wall().when || {}, ctx: { now: new Date(), apps: data?.apps || [], widgets } });

// Which pages hold now, and whether one that should be jumped to has just started to. The wall follows the page on
// screen by its id, so pages coming and going don't move it to another one.
let current = null;          // the page id on screen
let heldBefore = new Set();  // the pages that held last time (empty at first: a jump page that holds at start shows first)
let lastSync = '';
function sync() {
  const list = turns();
  const when = wall().when || {};
  const fresh = list.find((id) => when[id]?.jump && !heldBefore.has(id));
  heldBefore = new Set(list);
  const key = JSON.stringify(list);
  if (fresh && fresh !== current && Date.now() > heldUntil) { index = list.indexOf(fresh); screen = 0; turnedAt = Date.now(); }
  else if (current !== null && list.includes(current)) index = list.indexOf(current);
  else if (key !== lastSync) { index = 0; screen = 0; turnedAt = Date.now(); }
  lastSync = key;
}

// ---------- the clock, the status line, night ----------
function tick() {
  const now = new Date();
  renderClock($('clock'), now, { seconds: false });
  $('date').textContent = now.toLocaleDateString(locale, { weekday: 'long', month: 'long', day: 'numeric' });
  const w = wall();
  const dim = w.dim > 0 && isNight(now, w.nightFrom, w.nightTo) && Date.now() > liftedUntil ? w.dim / 100 : 0;
  $('night').style.opacity = String(dim);
  // pages shown at certain hours come and go with the clock
  const minute = now.getHours() * 60 + now.getMinutes();
  if (data && minute !== lastMinute) { lastMinute = minute; const before = current; sync(); if (turns()[index] !== before) { drawDots(); drawWidgets(); } }
  if ((turns().length > 1 || screens.length > 1) && Date.now() > heldUntil && Date.now() - turnedAt >= w.every * 1000) advance(1);
}

function drawStatus() {
  const s = $('status');
  const box = $('attention');
  const sum = wall().status ? statusSummary(data?.apps) : null;
  // the ring gauges, as on the dashboard (down apps don't link away from the wall); the strip below names what's down
  s.textContent = '';
  delete s.dataset.state;
  if (wall().status) renderLiveStatus($('sys'), { data, widgets, links: false });
  else $('sys').classList.add('hidden');
  if (!sum || !sum.down.length) { box.classList.add('hidden'); box.replaceChildren(); return; }
  box.replaceChildren(el('h2', null, t('Needs attention')), ...sum.down.slice(0, 12).map((a) => {
    const item = el('span', 'wd-down');
    item.append(iconEl(a, true), el('span', null, a.title));
    return item;
  }));
  box.classList.remove('hidden');
}

// ---------- pages ----------
function drawDots() {
  const list = turns();
  const nav = $('dots');
  if (list.length < 2) { nav.replaceChildren(); return; }
  nav.replaceChildren(...list.map((id, i) => {
    const b = el('button');
    b.type = 'button';
    const name = allPages().find((p) => p.id === id)?.name || t('Home');
    b.setAttribute('aria-label', name);
    b.title = name;
    if (i === index) b.setAttribute('aria-current', 'true');
    b.addEventListener('click', () => { hold(); show(i); });
    return b;
  }));
}

function drawWidgets() {
  const list = turns();
  if (index >= list.length) index = 0;
  const page = list[index];
  current = page;
  const mine = widgets.filter((w) => pageOf(w.page) === page);
  const name = allPages().length > 1 ? allPages().find((p) => p.id === page)?.name || '' : '';
  $('page-name').textContent = name;
  const key = JSON.stringify([page, mine]);
  if (key === shownKey) return;
  shownKey = key;
  const section = $('widgets');
  renderWidgets(section, mine, { canEdit: false });
  drawControls(section, mine);
  section.classList.remove('hidden');
  $('empty').classList.toggle('hidden', mine.length > 0);
  // again once the widgets have drawn themselves, which can change their height
  requestAnimationFrame(fit);
  clearTimeout(refit);
  refit = setTimeout(fit, 900);
}

function show(i) {
  const list = turns();
  const next = ((i % list.length) + list.length) % list.length;
  turnedAt = Date.now();
  if (next === index) return;
  screen = 0;
  current = list[next];
  const section = $('widgets');
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  index = next;
  drawDots();
  if (reduce) { drawWidgets(); return; }
  section.classList.add('is-turning');
  setTimeout(() => { drawWidgets(); section.classList.remove('is-turning'); }, 600);
}

// ---------- controls: buttons on cards whose service can be paused (Pi-hole, AdGuard Home, the download clients) ----------
// Shown when the owner turned them on for whoever is looking (Admin → Wall display → Controls). A tap asks first, on
// the wall itself: for how long, or "are you sure".
function drawControls(section, list) {
  const on = !!data?.wallControls;
  for (const card of section.children) {
    const w = list.find((x) => x.id === card.dataset.id);
    const actions = on && w?.actions?.length ? w.actions : [];
    const sig = JSON.stringify(actions);
    if (card._controlsSig === sig) continue;
    card._controlsSig = sig;
    card.querySelector('.wd-controls')?.remove();
    if (!actions.length) continue;
    const bar = el('div', 'wd-controls');
    for (const a of actions) {
      const b = el('button', 'wd-control', a.label);
      b.type = 'button';
      b.addEventListener('click', () => { hold(); ask(w, a); });
      bar.append(b);
    }
    card.append(bar);
  }
}

let sheet = null;
function closeSheet() { sheet?.remove(); sheet = null; }
function ask(widget, action) {
  closeSheet();
  sheet = el('div', 'wd-sheet-veil');
  const box = el('div', 'wd-sheet glass');
  box.setAttribute('role', 'dialog');
  box.setAttribute('aria-modal', 'true');
  box.setAttribute('aria-label', action.label);
  const choices = el('div', 'wd-sheet-choices');
  const pick = (label, minutes, main = false) => {
    const b = el('button', `wd-choice${main ? ' is-main' : ''}`, label);
    b.type = 'button';
    b.addEventListener('click', () => run(widget, action, minutes, box));
    choices.append(b);
  };
  if (action.minutes) {
    pick(t('{n} minutes', { n: 5 }), 5, true);
    pick(t('{n} minutes', { n: 30 }), 30);
    pick(t('1 hour'), 60);
    pick(t('Until resumed'), null);
  } else pick(action.label, null, true);
  const cancel = el('button', 'wd-choice is-cancel', t('Cancel'));
  cancel.type = 'button';
  cancel.addEventListener('click', closeSheet);
  choices.append(cancel);
  box.append(el('h2', null, action.label), el('p', 'wd-sheet-sub', widget.title), choices);
  sheet.append(box);
  sheet.addEventListener('click', (e) => { if (e.target === sheet) closeSheet(); });
  document.body.append(sheet);
  box.querySelector('.is-main')?.focus();
}

async function run(widget, action, minutes, box) {
  for (const b of box.querySelectorAll('button')) b.disabled = true;
  const say = (text, state) => {
    const p = el('p', `wd-sheet-result${state ? ` is-${state}` : ''}`, text);
    p.setAttribute('role', 'status');
    box.querySelector('.wd-sheet-choices').replaceWith(p);
  };
  try {
    const r = await api('/api/wall/action', { method: 'POST', body: { widgetId: widget.id, action: action.id, ...(minutes ? { minutes } : {}) } });
    say(r.message || t('Done'), 'ok');
  } catch (e) { say(t('That did not work: {error}', { error: e.message }), 'error'); }
  setTimeout(() => { if (sheet?.contains(box)) closeSheet(); }, 3500);
  setTimeout(loadWidgets, 1500);   // the card shows the new state
}

// Grows the widgets to use a big screen, and shrinks a page that holds more than fits, down to a size that can
// still be read from across the room. What still doesn't fit becomes extra screens, which take turns like pages.
const MIN_ZOOM = 0.75;
let screens = [0]; // where each screen of the current page starts, in pixels from the top of the widgets
let screen = 0;

function fit() {
  const stage = $('stage');
  const grid = $('widgets');
  const keep = screen;
  grid.style.zoom = '1';
  screens = [0];
  stage.scrollTop = 0;
  if (!grid.children.length) { screen = 0; return; }
  let z = Math.min(1.8, Math.max(1, stage.clientWidth / 1100));
  for (let i = 0; i < 3; i++) {
    grid.style.zoom = String(z);
    const h = grid.getBoundingClientRect().height;
    if (h <= stage.clientHeight + 1 || z <= MIN_ZOOM) break;
    z = Math.max(MIN_ZOOM, z * (stage.clientHeight / h) * 0.98);
  }
  // Screens break between rows of cards, never through one.
  const top0 = grid.getBoundingClientRect().top;
  const cards = [...grid.children].map((c) => { const r = c.getBoundingClientRect(); return { top: r.top - top0, bottom: r.bottom - top0 }; })
    .sort((a, b) => a.top - b.top);
  let start = 0;
  for (const c of cards) {
    if (c.bottom - start > stage.clientHeight + 1 && c.top > start) { start = c.top; screens.push(start); }
  }
  showScreen(Math.min(keep, screens.length - 1), false);
}

function showScreen(i, smooth = true) {
  const stage = $('stage');
  screen = i;
  const start = screens[i] || 0;
  const end = start + stage.clientHeight + 1;
  const top0 = $('widgets').getBoundingClientRect().top - stage.getBoundingClientRect().top + stage.scrollTop;
  for (const c of $('widgets').children) {
    const r = c.getBoundingClientRect();
    const t = r.top - stage.getBoundingClientRect().top + stage.scrollTop - top0;
    c.classList.toggle('wd-off', t < start - 1 || t + r.height > end);
  }
  stage.scrollTo({ top: start, behavior: smooth && !matchMedia('(prefers-reduced-motion: reduce)').matches ? 'smooth' : 'auto' });
}

// The next screen of this page, or the next page.
function advance(step = 1) {
  turnedAt = Date.now();
  const next = screen + step;
  if (next >= 0 && next < screens.length) { showScreen(next); return; }
  if (turns().length > 1) show(index + step);
  else if (screens.length > 1) showScreen(step > 0 ? 0 : screens.length - 1);
}
addEventListener('resize', () => requestAnimationFrame(fit));

// ---------- loading ----------
async function load() {
  try {
    const [d, w] = await Promise.all([api('/api/dashboard'), api('/api/widgets')]);
    data = d;
    widgets = Array.isArray(w.widgets) ? w.widgets : [];
    shown();
    document.title = `${d.settings.title || t('Home')} · ${t('Wall display')}`;
    applyWallpaper(d.settings);
    const hours = JSON.stringify(hourOptions(d.settings));
    if (hours !== lastHours) { lastHours = hours; setTimeFormat(hourOptions(d.settings)); shownKey = ''; }
  } catch (e) {
    if (e.status === 401) { location.href = '/admin?next=/wall'; return; }
    $('status').textContent = t('Can\'t reach the server right now ({error}). Retrying…', { error: e.message });
    $('status').dataset.state = 'error';
  }
}
function shown() {
  sync();
  drawStatus();
  drawDots();
  drawWidgets();
  tick();
}
// Only the widgets changed (a live update): no need to ask for the rest.
async function loadWidgets() {
  try { const w = await api('/api/widgets'); widgets = Array.isArray(w.widgets) ? w.widgets : []; if (data) shown(); } catch { /* the next poll tries again */ }
}
// New CPU/RAM/storage numbers: move the rings.
function setSystemStats(v) {
  if (!data?.system || !v || typeof v !== 'object') return;
  data.system.live = { cpu: v.cpu ?? null, memory: v.memory ?? null, storage: v.storage ?? null };
  drawStatus();
}

// ---------- touch, the pointer, links, keeping the screen on ----------
function hold() { heldUntil = Date.now() + HOLD_MS; liftedUntil = Date.now() + LIFT_MS; tick(); }

let downX = null;
addEventListener('pointerdown', (e) => { downX = e.clientX; hold(); });
addEventListener('pointerup', (e) => {
  if (downX == null) return;
  const dx = e.clientX - downX;
  downX = null;
  if (Math.abs(dx) > 80) advance(dx < 0 ? 1 : -1);
});
addEventListener('keydown', (e) => {
  if (e.key === 'ArrowRight') { hold(); advance(1); } else if (e.key === 'ArrowLeft') { hold(); advance(-1); } else if (e.key === 'Escape') { if (sheet) closeSheet(); else location.href = '/'; }
});

// Widget links would take the screen away from the wall; nothing on it navigates, except the way back.
document.addEventListener('click', (e) => {
  const a = e.target.closest?.('a');
  if (a && a.id !== 'exit') e.preventDefault();
}, true);

let idleTimer = 0;
function active() {
  document.body.classList.add('is-active');
  document.body.classList.remove('is-idle');
  clearTimeout(idleTimer);
  idleTimer = setTimeout(() => { document.body.classList.remove('is-active'); document.body.classList.add('is-idle'); }, 3000);
}
addEventListener('pointermove', active);
addEventListener('pointerdown', active);

let lock = null;
async function keepAwake() {
  try { if ('wakeLock' in navigator && !lock && document.visibilityState === 'visible') { lock = await navigator.wakeLock.request('screen'); lock.addEventListener('release', () => { lock = null; }); } } catch { /* only over https; the tablet's own setting decides then */ }
}

{
  translatePage();
  active();
  load();
  // Live updates, as on the dashboard: changes show at once; polling stays as a safety net (every 15 s without the
  // live connection, every minute with it).
  let poll = setInterval(load, 15000);
  const pollEvery = (ms) => { clearInterval(poll); poll = setInterval(load, ms); };
  if ('EventSource' in window) {
    const live = new EventSource('/api/live');
    let behind = false;
    live.addEventListener('open', () => { pollEvery(60000); if (behind) { behind = false; load(); } });
    live.addEventListener('error', () => { behind = true; pollEvery(15000); });
    live.addEventListener('dashboard', () => load());
    live.addEventListener('widgets', () => loadWidgets());
    live.addEventListener('system', (e) => { try { setSystemStats(JSON.parse(e.data)); } catch { /* ignore a bad event */ } });
  }
  setInterval(tick, 1000);
  keepAwake();
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { load(); keepAwake(); } });
}
