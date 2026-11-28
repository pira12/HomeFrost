import { renderWidgets } from './widgets/host.js';
import { badgeText } from './widgets/format.js';
import { api, resolveUrl, iconEl, el, applyWallpaper, sortGroups, formatUptime, formatBytes, toast } from './common.js';
import { sortable } from './sortable.js';

const $ = (id) => document.getElementById(id);
let data = null;
let lastJson = '';
let widgetList = [];
let editing = null; // sortable instances while the layout is being edited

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

// ---------- pages ----------
const pages = () => data?.settings?.pages || [];
function currentPage() {
  const list = pages();
  if (!list.length) return '';
  const want = decodeURIComponent(location.hash.slice(1));
  return list.some((p) => p.id === want) ? want : list[0].id;
}
// Which page a group, widget or bookmark group is on: its own choice if that page exists, else the first page.
function pageOfGroup(group) {
  const list = pages();
  const g = group.toLowerCase();
  return (list.find((p) => p.groups.some((x) => x.toLowerCase() === g)) || list[0])?.id || '';
}
function pageOf(id) {
  const list = pages();
  return list.some((p) => p.id === id) ? id : list[0]?.id || '';
}

function renderPages() {
  const nav = $('pages');
  const list = pages();
  nav.classList.toggle('hidden', list.length < 2);
  if (list.length < 2) { nav.replaceChildren(); return; }
  const cur = currentPage();
  nav.replaceChildren(...list.map((p) => {
    const a = el('a', 'page-tab', p.name);
    a.href = `#${encodeURIComponent(p.id)}`;
    if (p.id === cur) a.setAttribute('aria-current', 'page');
    return a;
  }));
}
window.addEventListener('hashchange', () => { if (editing) stopEditing(false); renderPages(); showPage(); });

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

function statusText(app) {
  const s = app.status;
  if (!s) return app.state === 'link' ? '' : app.state;
  return s.up ? `Up${s.ms != null ? ` · ${s.ms} ms` : ''}` : `Down${s.error ? `: ${s.error}` : ''}`;
}

function tile(app, i, settings) {
  const a = el('a', `tile glass${app.state === 'stopped' || app.state === 'error' ? ' is-stopped' : ''}`);
  const url = resolveUrl(app.url, settings.publicHost);
  if (url) a.href = url;
  if (settings.openInNewTab) { a.target = '_blank'; a.rel = 'noopener noreferrer'; }
  a.style.setProperty('--i', i);
  a.dataset.search = `${app.title} ${app.group} ${app.description || ''}`.toLowerCase();
  a.dataset.appid = app.id || '';
  a.title = [app.description || app.title, statusText(app)].filter(Boolean).join(' — ');

  const iconWrap = el('div', 'tile-icon');
  iconWrap.append(iconEl(app));
  a.append(iconWrap);
  const meta = el('div', 'meta');
  const name = el('div', 'name', app.title);
  if (app.upgrade) name.append(el('span', 'badge', 'Update'));
  let sub = app.description;
  if (!sub && url) { try { sub = new URL(url).host; } catch { sub = ''; } }
  const down = app.status && !app.status.up;
  meta.append(name, el('div', 'sub', app.state === 'stopped' ? 'Stopped' : down ? 'Not responding' : app.state === 'error' ? 'Needs attention' : sub || ''));
  a.append(meta);
  const dot = el('span', `dot ${app.state}`);
  dot.title = statusText(app) || app.state;
  a.append(dot);

  a.addEventListener('pointermove', (e) => {
    const r = a.getBoundingClientRect();
    a.style.setProperty('--mx', `${e.clientX - r.left}px`);
    a.style.setProperty('--my', `${e.clientY - r.top}px`);
  });
  return a;
}

function bookmarkCard(g, settings) {
  const card = el('article', 'bm-group glass');
  card.dataset.bmid = g.id;
  card.dataset.page = pageOf(g.page);
  card.append(el('h3', 'bm-title', g.name));
  const ul = el('ul', 'bm-links');
  for (const l of g.links) {
    const li = el('li');
    const a = el('a', 'bm-link');
    a.href = resolveUrl(l.url, settings.publicHost);
    if (settings.openInNewTab) { a.target = '_blank'; a.rel = 'noopener noreferrer'; }
    a.dataset.search = `${l.title} ${g.name} ${l.url}`.toLowerCase();
    if (l.icon) a.append(iconEl({ title: l.title, icon: l.icon }, true));
    else a.append(el('span', 'bm-dot'));
    a.append(el('span', 'bm-name', l.title));
    li.append(a);
    ul.append(li);
  }
  card.append(ul);
  return card;
}

function render() {
  const { settings, apps, system, bookmarks } = data;
  document.title = settings.title || 'Home';
  applyWallpaper(settings);
  renderSystem(system);
  renderPages();
  $('q').placeholder = settings.search.engine === 'off' ? 'Search apps' : `Search apps or ${settings.search.name}`;
  $('edit').classList.toggle('hidden', !data.admin);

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
    section.dataset.page = pageOfGroup(g);
    const h = el('h2', null, g);
    h.append(el('span', 'count', String(list.length)));
    const grid = el('div', 'grid');
    grid.dataset.group = g;
    for (const app of list) grid.append(tile(app, i++, settings));
    section.append(h, grid);
    root.append(section);
  }
  $('bookmarks').replaceChildren(...(bookmarks || []).map((g) => bookmarkCard(g, settings)));

  $('empty').classList.toggle('hidden', apps.length > 0 || (bookmarks || []).length > 0);
  $('empty-text').textContent = data.needsSetup
    ? 'Open the admin page to finish setup. You\'ll need the setup code from the container log.'
    : 'Turn on discovery or add your first app in the admin page.';
  applyBadges();
  showPage();
}

// Shows the current page, or everything matching the search across all pages.
function showPage() {
  const term = q.value.trim().toLowerCase();
  const page = currentPage();
  const onPage = (node) => !page || node.dataset.page === page;
  let matches = 0;
  for (const section of document.querySelectorAll('.group')) {
    let visible = 0;
    for (const t of section.querySelectorAll('.tile')) {
      const show = term ? t.dataset.search.includes(term) : onPage(section);
      t.classList.toggle('hidden', !show);
      if (show) visible++;
    }
    section.classList.toggle('hidden', visible === 0 && !(editing && onPage(section)));
    if (term) matches += visible;
  }
  let bms = 0;
  for (const card of document.querySelectorAll('.bm-group')) {
    let visible = 0;
    for (const a of card.querySelectorAll('.bm-link')) {
      const show = term ? a.dataset.search.includes(term) : onPage(card);
      a.parentElement.classList.toggle('hidden', !show);
      if (show) visible++;
    }
    card.classList.toggle('hidden', visible === 0);
    bms += visible;
    if (term) matches += visible;
  }
  $('bookmarks').classList.toggle('hidden', bms === 0);
  renderWidgetsForPage(term);
  const noRes = $('no-results');
  const engine = data?.settings?.search;
  noRes.classList.toggle('hidden', !term || matches > 0);
  if (term && !matches) {
    noRes.textContent = looksLikeUrl(term) ? `Press Enter to open ${term}`
      : engine && engine.engine !== 'off' ? `No apps match. Press Enter to search ${engine.name}.` : 'No apps match.';
  }
}

// ---------- widgets + tile badges ----------
let badges = {};
let widgetsJson = '';
let widgetsPoll = 0;
let loadingWidgets = false;
let retries = 0;

function applyBadges() {
  for (const t of document.querySelectorAll('.tile')) {
    const text = badgeText(badges[t.dataset.appid]);
    let b = t.querySelector('.tile-badge');
    if (!text) { b?.remove(); continue; }
    if (!b) { b = el('span', 'tile-badge'); t.querySelector('.tile-icon')?.append(b); }
    if (b.textContent !== text) b.textContent = text;
  }
}

let shownWidgetsKey = '';
function renderWidgetsForPage(term = q.value.trim()) {
  const section = $('widgets');
  if (editing) return; // the sorter owns the cards while editing
  const page = currentPage();
  const list = term ? [] : widgetList.filter((w) => !page || pageOf(w.page) === page);
  const key = JSON.stringify([page, !!term, !!data?.admin, list]);
  if (key === shownWidgetsKey) return;
  // Don't re-render a notes card someone is typing in.
  const focused = document.activeElement?.closest?.('.w-card');
  if (focused && section.contains(focused) && list.some((w) => w.id === focused.dataset.id && w.local)) return;
  shownWidgetsKey = key;
  renderWidgets(section, list, { canEdit: !!data?.admin });
}

async function loadWidgets() {
  if (loadingWidgets) return;
  loadingWidgets = true;
  try {
    const next = await api('/api/widgets');
    badges = next.badges || {};
    applyBadges();
    const json = JSON.stringify(next.widgets);
    if (json !== widgetsJson) { widgetsJson = json; widgetList = next.widgets; renderWidgetsForPage(); }
    // First read after idle returns data: null while the server fetches. Look again soon instead of waiting 15 s.
    const pending = next.widgets.some((w) => w.data == null && !w.error);
    clearTimeout(widgetsPoll);
    if (pending && retries < 3) { retries++; widgetsPoll = setTimeout(loadWidgets, 2000); } else if (!pending) retries = 0;
  } catch { /* widgets are optional; the dashboard notice covers outages */ }
  finally { loadingWidgets = false; }
}
window.addEventListener('homefrost:widgets-changed', () => { widgetsJson = ''; loadWidgets(); });

async function load() {
  if (editing) return;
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
const sug = $('suggest');
let sugItems = [];
let sugIndex = -1;
let sugTimer = 0;
let sugSeq = 0;

function looksLikeUrl(s) {
  const t = s.trim();
  if (/\s/.test(t)) return false;
  return /^https?:\/\/\S+$/i.test(t) || /^(localhost|\d{1,3}(\.\d{1,3}){3}|[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,})(:\d+)?(\/\S*)?$/i.test(t);
}
function urlFor(s) { return /^https?:\/\//i.test(s) ? s : `http${/^(localhost|\d)/.test(s) ? '' : 's'}://${s}`; }
function webSearchUrl(s) {
  const e = data?.settings?.search;
  return e && e.url ? e.url.replace('%s', encodeURIComponent(s)) : '';
}
function go(url) {
  if (!url) return;
  if (data?.settings?.openInNewTab) window.open(url, '_blank', 'noopener,noreferrer'); else location.href = url;
}

function closeSuggest() {
  sug.classList.add('hidden');
  sug.replaceChildren();
  sugItems = []; sugIndex = -1;
  q.setAttribute('aria-expanded', 'false');
  q.removeAttribute('aria-activedescendant');
}
function highlight(i) {
  sugIndex = i;
  [...sug.children].forEach((li, j) => li.setAttribute('aria-selected', String(j === i)));
  if (i >= 0) q.setAttribute('aria-activedescendant', `sug-${i}`); else q.removeAttribute('aria-activedescendant');
}
function showSuggest(list) {
  sugItems = list;
  if (!list.length) { closeSuggest(); return; }
  sug.replaceChildren(...list.map((s, i) => {
    const li = el('li', null, s);
    li.id = `sug-${i}`;
    li.setAttribute('role', 'option');
    li.addEventListener('pointerdown', (e) => { e.preventDefault(); go(webSearchUrl(s)); });
    return li;
  }));
  sug.classList.remove('hidden');
  q.setAttribute('aria-expanded', 'true');
  highlight(-1);
}
function querySuggest() {
  clearTimeout(sugTimer);
  const term = q.value.trim();
  if (!data?.settings?.search?.suggestions || term.length < 2 || looksLikeUrl(term) || document.querySelector('.tile:not(.hidden)')) { closeSuggest(); return; }
  const seq = ++sugSeq;
  sugTimer = setTimeout(async () => {
    try {
      const list = await api(`/api/search/suggest?q=${encodeURIComponent(term)}`);
      if (seq === sugSeq && q.value.trim() === term) showSuggest(Array.isArray(list) ? list : []);
    } catch { closeSuggest(); }
  }, 180);
}

q.addEventListener('input', () => { showPage(); querySuggest(); });
q.addEventListener('blur', () => setTimeout(closeSuggest, 100));
q.addEventListener('keydown', (e) => {
  if (e.key === 'ArrowDown' && sugItems.length) { e.preventDefault(); highlight((sugIndex + 1) % sugItems.length); return; }
  if (e.key === 'ArrowUp' && sugItems.length) { e.preventDefault(); highlight(sugIndex <= 0 ? sugItems.length - 1 : sugIndex - 1); return; }
  if (e.key === 'Enter') {
    e.preventDefault();
    const term = q.value.trim();
    if (sugIndex >= 0) { go(webSearchUrl(sugItems[sugIndex])); return; }
    const first = document.querySelector('.tile:not(.hidden), #bookmarks li:not(.hidden) a');
    if (term && first?.href) { first.click(); return; }
    if (term && looksLikeUrl(term)) { go(urlFor(term)); return; }
    if (term) go(webSearchUrl(term));
  }
  if (e.key === 'Escape') { q.value = ''; closeSuggest(); showPage(); q.blur(); }
});
document.addEventListener('keydown', (e) => {
  if (editing) return;
  const a = document.activeElement;
  if (a === q || e.metaKey || e.ctrlKey || e.altKey || (a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)) || a?.isContentEditable) {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); q.focus(); }
    return;
  }
  if (e.key === '/') { e.preventDefault(); q.focus(); }
  else if (e.key.length === 1 && /\S/.test(e.key)) q.focus();
});

// ---------- edit mode: drag and drop ----------
function startEditing() {
  if (editing || !data?.admin) return;
  q.value = ''; closeSuggest();
  document.documentElement.classList.add('is-editing');
  $('editbar').classList.remove('hidden');
  $('edit').setAttribute('aria-pressed', 'true');
  for (const t of document.querySelectorAll('.tile, .w-card, .bm-group')) t.tabIndex = 0;
  editing = [
    sortable({ containers: () => [$('widgets')], item: '.w-card' }),
    sortable({ containers: () => [...document.querySelectorAll('.group:not(.hidden) .grid')], item: '.tile' }),
    sortable({ containers: () => [$('bookmarks')], item: '.bm-group' }),
  ];
  showPage();
}

async function stopEditing(save) {
  if (!editing) return;
  const body = { apps: [], widgets: [], bookmarks: [] };
  if (save) {
    for (const grid of document.querySelectorAll('.group .grid')) {
      [...grid.querySelectorAll('.tile')].forEach((t, i) => body.apps.push({ id: t.dataset.appid, group: grid.dataset.group, order: i * 10 }));
    }
    body.widgets = [...$('widgets').querySelectorAll('.w-card')].map((c) => c.dataset.id);
    body.bookmarks = [...$('bookmarks').querySelectorAll('.bm-group')].map((c) => c.dataset.bmid);
  }
  for (const s of editing) s.destroy();
  editing = null;
  document.documentElement.classList.remove('is-editing');
  $('editbar').classList.add('hidden');
  $('edit').setAttribute('aria-pressed', 'false');
  for (const t of document.querySelectorAll('.tile, .w-card, .bm-group')) t.removeAttribute('tabindex');
  if (save) {
    try { await api('/api/admin/layout', { method: 'POST', body }); toast('Layout saved'); }
    catch (e) { toast(e.message, true); }
  }
  lastJson = ''; widgetsJson = ''; shownWidgetsKey = '';
  await Promise.all([load(), loadWidgets()]);
}

$('edit').addEventListener('click', () => (editing ? stopEditing(true) : startEditing()));
$('edit-done').addEventListener('click', () => stopEditing(true));
$('edit-cancel').addEventListener('click', () => stopEditing(false));

function loadAll() { retries = 0; load(); loadWidgets(); }
loadAll();
setInterval(loadAll, 15000);
document.addEventListener('visibilitychange', () => { if (!document.hidden) loadAll(); });
