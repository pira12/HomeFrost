import { renderWidgets } from './widgets/host.js';
import { api, resolveUrl, iconEl, el, applyWallpaper, sortGroups, formatUptime, formatBytes } from './common.js';

const $ = (id) => document.getElementById(id);
let data = null;
let lastJson = '';

// ---------- clock ----------
function tick() {
  const now = new Date();
  $('clock').textContent = now.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  const h = now.getHours();
  $('hello').textContent = h < 5 ? 'Good night' : h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
  const date = now.toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' });
  $('eyebrow').textContent = data?.settings?.title ? `${data.settings.title} · ${date}` : date;
}
tick();
setInterval(tick, 1000);

// ---------- render ----------
function renderSystem(sys) {
  const box = $('sys');
  box.replaceChildren();
  if (!sys) { box.classList.add('hidden'); return; }
  const host = el('span', 'host');
  host.append(el('span', 'dot ok'), el('span', null, sys.hostname || 'Server'));
  box.append(host);
  const stat = (label, value, opt) => {
    if (!value && value !== 0) return;
    const s = el('span', `stat${opt ? ' opt' : ''}`);
    s.append(`${label} `, el('b', null, value));
    box.append(s);
  };
  stat('Up', formatUptime(sys.uptime));
  stat('Load', sys.load != null ? sys.load.toFixed(2) : '', true);
  stat('RAM', formatBytes(sys.memTotal), true);
  box.classList.remove('hidden');
}

function tile(app, i, settings) {
  const a = el('a', `tile glass${app.state === 'stopped' || app.state === 'error' ? ' is-stopped' : ''}`);
  const url = resolveUrl(app.url, settings.publicHost);
  if (url) a.href = url;
  if (settings.openInNewTab) { a.target = '_blank'; a.rel = 'noopener noreferrer'; }
  a.style.setProperty('--i', i);
  a.dataset.search = `${app.title} ${app.group} ${app.description || ''}`.toLowerCase();
  a.title = app.description || app.title;

  const iconWrap = el('div', 'tile-icon');
  iconWrap.append(iconEl(app));
  a.append(iconWrap);
  a.dataset.appid = app.id || '';
  const meta = el('div', 'meta');
  const name = el('div', 'name', app.title);
  if (app.upgrade) name.append(el('span', 'badge', 'Update'));
  let sub = app.description;
  if (!sub && url) { try { const u = new URL(url); sub = u.host; } catch { sub = ''; } }
  meta.append(name, el('div', 'sub', app.state === 'stopped' ? 'Stopped' : app.state === 'error' ? 'Needs attention' : sub || ''));
  a.append(meta);
  const dot = el('span', `dot ${app.state}`);
  dot.title = app.state;
  a.append(dot);

  a.addEventListener('pointermove', (e) => {
    const r = a.getBoundingClientRect();
    a.style.setProperty('--mx', `${e.clientX - r.left}px`);
    a.style.setProperty('--my', `${e.clientY - r.top}px`);
  });
  return a;
}

function render() {
  const { settings, apps, system } = data;
  document.title = settings.title || 'Home';
  applyWallpaper(settings);
  renderSystem(system);

  const byGroup = new Map();
  for (const app of apps) {
    const g = app.group || 'Apps';
    if (!byGroup.has(g)) byGroup.set(g, []);
    byGroup.get(g).push(app);
  }
  const root = $('groups');
  root.replaceChildren();
  let i = 0;
  for (const g of sortGroups([...byGroup.keys()], settings.groupOrder)) {
    const list = byGroup.get(g).sort((a, b) => (a.order ?? 100) - (b.order ?? 100) || a.title.localeCompare(b.title));
    const section = el('section', 'group');
    const h = el('h2', null, g);
    h.append(el('span', 'count', String(list.length)));
    const grid = el('div', 'grid');
    for (const app of list) grid.append(tile(app, i++, settings));
    section.append(h, grid);
    root.append(section);
  }
  $('empty').classList.toggle('hidden', apps.length > 0);
  $('empty-text').textContent = data.needsSetup
    ? 'Open the admin page to finish setup. You\'ll need the setup code from the container log.'
    : 'Turn on discovery or add your first app in the admin page.';
  applyBadges();
  filter();
}

// ---------- widgets + tile badges ----------
let badges = {};
let widgetsJson = '';
let widgetsPoll = 0;
let loadingWidgets = false;

function badgeText(v) {
  if (v == null || v === '' || v === 0 || v === false) return '';
  if (typeof v === 'number') return v > 99 ? '99+' : String(Math.round(v));
  return String(v).slice(0, 4);
}

function applyBadges() {
  for (const t of document.querySelectorAll('.tile')) {
    const text = badgeText(badges[t.dataset.appid]);
    let b = t.querySelector('.tile-badge');
    if (!text) { b?.remove(); continue; }
    if (!b) { b = el('span', 'tile-badge'); t.querySelector('.tile-icon')?.append(b); }
    if (b.textContent !== text) b.textContent = text;
  }
}

async function loadWidgets() {
  if (loadingWidgets) return;
  loadingWidgets = true;
  try {
    const next = await api('/api/widgets');
    badges = next.badges || {};
    applyBadges();
    const json = JSON.stringify(next.widgets);
    if (json !== widgetsJson) { widgetsJson = json; renderWidgets($('widgets'), next.widgets); }
    // First read after idle returns data: null while the server fetches. Look again soon instead of waiting 15 s.
    const pending = next.widgets.some((w) => w.data == null && !w.error);
    clearTimeout(widgetsPoll);
    if (pending && retries < 3) { retries++; widgetsPoll = setTimeout(loadWidgets, 2000); } else if (!pending) retries = 0;
  } catch { /* widgets are optional; the dashboard notice covers outages */ }
  finally { loadingWidgets = false; }
}
let retries = 0;

async function load() {
  try {
    const next = await api('/api/dashboard');
    const json = JSON.stringify(next);
    $('notice').classList.add('hidden');
    if (json === lastJson) return;
    lastJson = json;
    data = next;
    render();
    tick();
  } catch (e) {
    if (e.status === 401) { location.href = '/admin?next=/'; return; }
    $('notice').textContent = `Can't reach the server right now (${e.message}). Retrying…`;
    $('notice').classList.remove('hidden');
  }
}

// ---------- search ----------
const q = $('q');
function filter() {
  const term = q.value.trim().toLowerCase();
  for (const section of document.querySelectorAll('.group')) {
    let visible = 0;
    for (const t of section.querySelectorAll('.tile')) {
      const show = !term || t.dataset.search.includes(term);
      t.classList.toggle('hidden', !show);
      if (show) visible++;
    }
    section.classList.toggle('hidden', visible === 0);
  }
}
q.addEventListener('input', filter);
q.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    const first = document.querySelector('.tile:not(.hidden)');
    if (first?.href) { e.preventDefault(); first.click(); }
  }
  if (e.key === 'Escape') { q.value = ''; filter(); q.blur(); }
});
document.addEventListener('keydown', (e) => {
  if (document.activeElement === q || e.metaKey || e.ctrlKey || e.altKey) {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); q.focus(); }
    return;
  }
  if (e.key === '/') { e.preventDefault(); q.focus(); }
  else if (e.key.length === 1 && /\S/.test(e.key)) q.focus();
});

function loadAll() { retries = 0; load(); loadWidgets(); }
loadAll();
setInterval(loadAll, 15000);
document.addEventListener('visibilitychange', () => { if (!document.hidden) loadAll(); });
