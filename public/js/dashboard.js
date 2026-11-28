import { renderWidgets } from './widgets/host.js';
import { badgeText } from './widgets/format.js';
import { api, resolveUrl, iconEl, el, applyWallpaper, sortGroups, formatUptime, formatBytes, toast, setTimeFormat, renderClock } from './common.js';
import { hourOptions } from './theme.js';
import { sortable } from './sortable.js';
import { pageIcon } from './page-icons.js';

const $ = (id) => document.getElementById(id);
let data = null;
let lastHours = '{}';
let lastJson = '';
let lastShape = ''; // the dashboard without its live values (status checks, uptime)
let widgetList = [];
let editing = null; // sortable instances while the layout is being edited

// ---------- clock ----------
function tick() {
  const now = new Date();
  renderClock($('clock'), now, { seconds: !!data?.settings?.clockSeconds });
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

const pageName = (id) => pages().find((p) => p.id === id)?.name || 'this page';

function go2(id) { if (id !== currentPage()) location.hash = encodeURIComponent(id); }

function renderPages() {
  const nav = $('pages');
  const list = pages();
  const pos = data?.settings?.navPosition || 'bottom';
  document.documentElement.dataset.nav = pos;
  const show = list.length > 1 || (editing && data?.admin);
  nav.classList.toggle('hidden', !show);
  document.documentElement.classList.toggle('has-nav', !!show);
  if (!show) { nav.replaceChildren(); return; }
  const cur = currentPage();
  const shown = list.length ? list : [{ id: '', name: 'Home', icon: 'home' }];
  const items = shown.map((p, i) => {
    const a = el('a', 'page-tab');
    a.href = `#${encodeURIComponent(p.id)}`;
    a.append(pageIcon(p.icon), el('span', 'page-label', p.name));
    a.title = i < 9 ? `${p.name} (Alt+${i + 1})` : p.name;
    if (p.id === cur || (!p.id && !cur)) a.setAttribute('aria-current', 'page');
    if (editing && p.id) a.dataset.dropTarget = p.id;
    return a;
  });
  if (editing) {
    const add = el('button', 'page-tab page-add');
    add.type = 'button';
    add.title = 'Add a page';
    add.setAttribute('aria-label', 'Add a page');
    add.append(pageIcon('plus'), el('span', 'page-label', 'Add'));
    add.addEventListener('click', () => addPageInline(add));
    items.push(add);
  }
  nav.replaceChildren(...items);
}

// Adding a page while editing: an inline name field in the navbar, saved at once.
function addPageInline(btn) {
  const input = el('input', 'page-new');
  input.placeholder = 'Page name';
  input.maxLength = 40;
  input.setAttribute('aria-label', 'New page name');
  btn.replaceWith(input);
  input.focus();
  let done = false;
  const finish = async (save) => {
    if (done) return;
    done = true;
    const name = input.value.trim();
    if (!save || !name) { renderPages(); return; }
    const current = pages().map((p) => ({ id: p.id, name: p.name, icon: p.icon, groups: p.groups }));
    const next = current.length ? [...current, { name }] : [{ name: 'Home', groups: [] }, { name }];
    try {
      const r = await api('/api/admin/settings', { method: 'PUT', body: { pages: next } });
      data.settings.pages = r.settings.pages;
      const added = r.settings.pages[r.settings.pages.length - 1];
      // existing things stay where they were: on the (new) first page
      for (const node of document.querySelectorAll('[data-page]')) if (!node.dataset.page) node.dataset.page = r.settings.pages[0].id;
      fillGroupPickers();
      renderPages();
      toast(`Added ${added.name}. Drop widgets and bookmarks on its tab, or pick it next to a group's name.`);
    } catch (e) { toast(e.message, true); renderPages(); }
  };
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); finish(true); }
    if (e.key === 'Escape') { e.preventDefault(); finish(false); }
  });
  input.addEventListener('blur', () => finish(true));
}

window.addEventListener('hashchange', () => {
  $('folder')?.close();
  if (editing) syncWidgetOrder();
  renderPages();
  const main = document.querySelector('main.shell');
  main.classList.remove('page-enter'); void main.offsetWidth; main.classList.add('page-enter');
  showPage();
});

// Alt+1…9 jumps to a page; on touch screens, swipe sideways.
document.addEventListener('keydown', (e) => {
  if (!e.altKey || e.ctrlKey || e.metaKey || !/^Digit[1-9]$/.test(e.code)) return;
  const p = pages()[Number(e.code.slice(5)) - 1];
  if (p) { e.preventDefault(); go2(p.id); }
});
let swipe = null;
document.addEventListener('pointerdown', (e) => {
  if (e.pointerType !== 'touch' || editing || pages().length < 2 || e.target.closest('input, textarea, .w-body, .suggest')) { swipe = null; return; }
  swipe = { x: e.clientX, y: e.clientY, t: Date.now() };
});
document.addEventListener('pointerup', (e) => {
  if (!swipe || e.pointerType !== 'touch') return;
  const dx = e.clientX - swipe.x, dy = e.clientY - swipe.y;
  const quick = Date.now() - swipe.t < 600;
  swipe = null;
  if (!quick || Math.abs(dx) < 70 || Math.abs(dy) > Math.abs(dx) * 0.6) return;
  const list = pages();
  const i = list.findIndex((p) => p.id === currentPage());
  const next = list[i + (dx < 0 ? 1 : -1)];
  if (next) go2(next.id);
});

// ---------- render ----------
let lastSys = null;
function renderSystem(sys) {
  const box = $('sys');
  const sig = JSON.stringify(sys && [sys.hostname, formatUptime(sys.uptime), sys.load != null ? sys.load.toFixed(2) : '', formatBytes(sys.memTotal)]);
  if (sig === lastSys) return;
  lastSys = sig;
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

// In edit mode each tile gets a hide button: for apps that are down for now, or sites a proxy still lists.
function hideButton(app) {
  const b = el('button', 'tile-hide', 'Hide');
  b.type = 'button';
  b.setAttribute('aria-label', `Hide ${app.title}`);
  b.addEventListener('click', async (e) => {
    e.preventDefault(); e.stopPropagation();
    b.disabled = true;
    try {
      await api(`/api/admin/apps/${encodeURIComponent(app.id)}`, { method: 'PUT', body: { hidden: true } });
      const t = b.closest('.tile');
      const grid = t.parentElement;
      t.remove();
      const g = grid.dataset.group;
      // Not a layout change: keep the group counted as untouched unless something else in it moved.
      if (g in editState.grids) editState.grids[g] = editState.grids[g].split('\n').filter((id) => id !== app.id).join('\n');
      showPage();
      toast(`${app.title} hidden. Show it again under Admin → Apps → Hidden.`);
    } catch (err) { b.disabled = false; toast(err.message, true); }
  });
  return b;
}

// The parts of a tile that change with every status check. Updated in place, so polling never rebuilds the page.
function updateTile(a, app) {
  const down = app.status && !app.status.up;
  // A failed status check shows in the dot and tooltip only; the subtitle stays. A stopped or unhealthy container says so.
  const text = app.state === 'stopped' ? 'Stopped' : app.state === 'error' && !down ? 'Needs attention' : a.dataset.host;
  const sub = a.querySelector('.sub');
  if (sub.textContent !== text) sub.textContent = text;
  a.title = [app.description || app.title, statusText(app)].filter(Boolean).join(' — ');
  a.querySelector('.dot').title = statusText(app) || app.state;
  a.classList.toggle('is-down', !!down);
}

function updateLive() {
  renderSystem(data.system);
  const byId = new Map(data.apps.map((app) => [app.id || '', app]));
  for (const a of document.querySelectorAll('#groups .tile')) {
    const app = byId.get(a.dataset.appid);
    if (app) updateTile(a, app);
  }
  for (const f of document.querySelectorAll('.folder-tile')) updateFolder(f);
}

// Everything that decides what is on the page, without the values that change on every poll.
function shapeOf(d) {
  return JSON.stringify({ ...d, system: d.system && { hostname: d.system.hostname }, apps: d.apps.map(({ status, ...app }) => app) });
}

function tile(app, i, settings) {
  const a = el('a', `tile glass${app.state === 'stopped' || app.state === 'error' ? ' is-stopped' : ''}`);
  const url = resolveUrl(app.url, settings.publicHost);
  if (url) a.href = url;
  if (settings.openInNewTab) { a.target = '_blank'; a.rel = 'noopener noreferrer'; }
  a.style.setProperty('--i', i);
  a.dataset.search = `${app.title} ${app.group} ${app.description || ''}`.toLowerCase();
  a.dataset.appid = app.id || '';

  const iconWrap = el('div', 'tile-icon');
  iconWrap.append(iconEl(app));
  a.append(iconWrap);
  const meta = el('div', 'meta');
  const name = el('div', 'name', app.title);
  if (app.upgrade) name.append(el('span', 'badge', 'Update'));
  let sub = app.description;
  if (!sub && url) { try { sub = new URL(url).host; } catch { sub = ''; } }
  a.dataset.host = sub || '';
  meta.append(name, el('div', 'sub'));
  a.append(meta);
  a.append(el('span', `dot ${app.state}`));
  if (data.admin && app.id) a.append(hideButton(app));
  updateTile(a, app);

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

const byOrder = (a, b) => (a.order ?? 100) - (b.order ?? 100) || a.title.localeCompare(b.title);
const groupApps = (name) => (data?.apps || []).filter((a) => (a.group || 'Apps') === name).sort(byOrder);
// Down the way the tile's dot shows it: a stopped or unhealthy container, or a link whose check failed (its
// state is 'error' then). A running container whose check can't reach it keeps its green dot, and isn't counted.
const isDown = (app) => app.state === 'stopped' || app.state === 'error';

// ---------- group widths ----------
// The page's columns are one app tile wide. A group is as many columns wide as it has apps (up to the
// whole row), or the number of columns set by hand with the resize handle in edit mode.

// The grid the groups sit in: the page's shared grid, or the apps column when widgets have a column of their own.
function layoutGrid() {
  const apps = document.querySelector('.apps');
  return getComputedStyle(apps).display === 'contents' ? document.querySelector('.content') : apps;
}

function gridMetrics() {
  const cs = getComputedStyle(layoutGrid());
  const tracks = cs.gridTemplateColumns.split(' ').map(parseFloat).filter((n) => n > 0);
  return { cols: Math.max(1, tracks.length), col: tracks[0] || 230, gap: parseFloat(cs.columnGap) || 20 };
}

function applySpans() {
  const root = $('groups');
  const side = data?.settings?.groupsSideBySide !== false;
  const { cols } = gridMetrics();
  const place = (node, count) => {
    const size = Number(node.dataset.size) || 0;
    const span = Math.max(1, Math.min(cols, size || (side ? Math.max(1, count) : cols)));
    node.dataset.span = String(span);
    node.style.gridColumn = span >= cols ? '1 / -1' : `span ${span}`;
    const grip = node.querySelector(':scope > .group-resize');
    grip?.setAttribute('aria-valuemax', String(cols));
    grip?.setAttribute('aria-valuenow', String(span));
    grip?.setAttribute('aria-valuetext', `${span} of ${cols} columns${size ? '' : ' (automatic)'}`);
  };
  for (const section of root.querySelectorAll(':scope > .group')) place(section, section.querySelectorAll('.grid .tile').length);
  for (const row of root.querySelectorAll(':scope > .folder-row')) place(row, row.querySelectorAll('.folder-tile').length);
}
// The number of columns changes with the window, and when widgets get a column beside the apps.
let spanKey = '';
const spanObserver = new ResizeObserver(() => {
  const k = String(gridMetrics().cols);
  if (k !== spanKey) { spanKey = k; applySpans(); }
});
spanObserver.observe(document.querySelector('.content'));
spanObserver.observe(document.querySelector('.apps'));

// Set by hand with the resize handle: a number of columns (0 = back to automatic).
function setSpan(section, span) {
  const name = section.querySelector('.grid').dataset.group;
  if (span) section.dataset.size = String(span); else delete section.dataset.size;
  editState.groupSizes[name.toLowerCase()] = span;
  applySpans();
}

// A handle on the group's right edge: drag it to make the group any number of tile columns wide.
function resizeGrip(section) {
  const grip = el('button', 'group-resize');
  grip.type = 'button';
  grip.setAttribute('role', 'slider');
  grip.setAttribute('aria-label', 'Group width in columns. Drag, or use the left and right arrow keys.');
  grip.setAttribute('aria-valuemin', '1');
  grip.title = 'Drag to resize this group. Double-click for its automatic width.';
  grip.addEventListener('dblclick', (e) => { e.preventDefault(); if (editing) { setSpan(section, 0); toast('Automatic width'); } });
  grip.addEventListener('pointerdown', (e) => {
    if (!editing) return;
    e.preventDefault();
    e.stopPropagation();
    grip.setPointerCapture(e.pointerId);
    document.documentElement.classList.add('is-resizing');
    // Measured from where the drag started: the group may move next to its neighbour while it shrinks.
    const { cols, col, gap } = gridMetrics();
    const startX = e.clientX;
    const startW = section.getBoundingClientRect().width;
    const move = (ev) => {
      const span = Math.max(1, Math.min(cols, Math.round((startW + ev.clientX - startX + gap) / (col + gap))));
      if (String(span) !== section.dataset.span || !section.dataset.size) setSpan(section, span);
    };
    const up = () => {
      grip.removeEventListener('pointermove', move);
      grip.removeEventListener('pointerup', up);
      grip.removeEventListener('pointercancel', up);
      document.documentElement.classList.remove('is-resizing');
    };
    grip.addEventListener('pointermove', move);
    grip.addEventListener('pointerup', up);
    grip.addEventListener('pointercancel', up);
  });
  grip.addEventListener('keydown', (e) => {
    const step = e.key === 'ArrowLeft' || e.key === 'ArrowDown' ? -1 : e.key === 'ArrowRight' || e.key === 'ArrowUp' ? 1 : 0;
    if (!step) return;
    e.preventDefault();
    e.stopPropagation();
    const { cols } = gridMetrics();
    setSpan(section, Math.max(1, Math.min(cols, (Number(section.dataset.span) || 1) + step)));
  });
  return grip;
}

// In edit mode a click on a tile or link must never open it, even a press that didn't become a drag.
document.addEventListener('click', (e) => {
  if (!editing) return;
  const link = e.target.closest('a');
  if (link && !e.target.closest('.tile-hide')) { e.preventDefault(); e.stopPropagation(); }
}, true);

// ---------- folders ----------
function folderTile(name, apps, page, i) {
  const b = el('button', 'tile glass folder-tile');
  b.type = 'button';
  b.dataset.page = page;
  b.dataset.folder = name;
  b.style.setProperty('--i', i);
  const icons = el('div', 'folder-icons');
  for (const app of apps.slice(0, 9)) icons.append(iconEl(app, true));
  const meta = el('div', 'meta');
  meta.append(el('div', 'name', name), el('div', 'sub'));
  b.append(icons, meta, el('span', 'dot'));
  b.addEventListener('click', () => openFolder(name));
  updateFolder(b);
  return b;
}

function updateFolder(b) {
  const apps = groupApps(b.dataset.folder);
  const down = apps.filter(isDown).length;
  const text = `${apps.length} app${apps.length === 1 ? '' : 's'}${down ? ` · ${down} down` : ''}`;
  const sub = b.querySelector('.sub');
  if (sub.textContent !== text) sub.textContent = text;
  b.querySelector('.dot').className = `dot ${down ? 'error' : 'running'}`;
  b.setAttribute('aria-label', `${b.dataset.folder} folder, ${text}`);
}

function openFolder(name) {
  let dlg = $('folder');
  if (!dlg) {
    dlg = el('dialog', 'folder-sheet glass');
    dlg.id = 'folder';
    dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close(); });
    document.body.append(dlg);
  }
  const head = el('div', 'folder-head');
  const close = el('button', 'folder-close', 'Close');
  close.type = 'button';
  close.addEventListener('click', () => dlg.close());
  head.append(el('h2', null, name), close);
  const grid = el('div', 'grid');
  groupApps(name).forEach((app, i) => grid.append(tile(app, i, data.settings)));
  dlg.replaceChildren(head, grid);
  dlg.setAttribute('aria-label', name);
  dlg.showModal();
  applyBadges();
  grid.querySelector('.tile')?.focus();
}

function setFoldButton(section, fold) {
  const on = section.classList.contains('is-folder');
  fold.textContent = on ? 'Folder ✓' : 'Make folder';
  fold.title = on ? 'Shown as a folder. Click to show the apps again.' : 'Show this group as a folder that opens on click';
  fold.setAttribute('aria-pressed', String(on));
}

async function toggleFolder(section, fold) {
  const name = section.querySelector('.grid').dataset.group;
  const list = (data.settings.groupFolders || []).filter((x) => x.toLowerCase() !== name.toLowerCase());
  const on = !section.classList.contains('is-folder');
  if (on) list.push(name);
  try {
    await api('/api/admin/settings', { method: 'PUT', body: { groupFolders: list } });
    data.settings.groupFolders = list;
    section.classList.toggle('is-folder', on);
    setFoldButton(section, fold);
    toast(on ? `${name} becomes a folder when you press Done` : `${name} shows its apps again`);
  } catch (e) { toast(e.message, true); }
}

// Changes that add or remove whole groups: save the layout so far, make the change, then reload and keep editing.
async function groupChange(fn) {
  await stopEditing(true);
  try { return await fn(); } finally {
    lastJson = ''; lastShape = '';
    await load();
    startEditing();
  }
}

function addGroupInline(btn) {
  const input = el('input', 'group-rename group-new');
  input.placeholder = 'Group name';
  input.maxLength = 40;
  input.setAttribute('aria-label', 'New group name');
  btn.replaceWith(input);
  input.focus();
  let done = false;
  const finish = async (save) => {
    if (done) return;
    done = true;
    const name = input.value.trim();
    input.replaceWith(btn);
    if (!save || !name) return;
    try {
      const r = await groupChange(() => api('/api/admin/groups', { method: 'POST', body: { name, page: currentPage() } }));
      toast(`Added ${r.name}. Drag apps into it.`);
      [...document.querySelectorAll('#groups .grid')].find((g) => g.dataset.group === r.name)?.closest('.group')?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    } catch (e) { toast(e.message, true); }
  };
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); finish(true); }
    if (e.key === 'Escape') { e.preventDefault(); finish(false); }
  });
  input.addEventListener('blur', () => finish(true));
}

async function removeGroupAsk(section) {
  const grid = section.querySelector('.grid');
  const name = grid.dataset.group;
  const n = grid.querySelectorAll('.tile').length;
  const into = name.toLowerCase() === 'apps' ? 'Other' : 'Apps';
  if (n && !window.confirm(`Remove ${name}? Its ${n} app${n === 1 ? '' : 's'} move to ${into}, and so do apps found for it later.`)) return;
  try {
    await groupChange(() => api('/api/admin/groups/remove', { method: 'POST', body: { name, into } }));
    toast(n ? `Removed ${name}. Its apps are now in ${into}.` : `Removed ${name}`);
  } catch (e) { toast(e.message, true); }
}

// In edit mode, click a group's name to rename it. Saved right away; renaming to an existing name merges the two.
function renameGroupInline(section) {
  const title = section.querySelector('.group-title');
  if (!title || section.querySelector('.group-rename')) return;
  const grid = section.querySelector('.grid');
  const old = grid.dataset.group;
  const input = el('input', 'group-rename');
  input.value = old;
  input.maxLength = 40;
  input.setAttribute('aria-label', `New name for ${old}`);
  title.replaceWith(input);
  input.focus();
  input.select();
  let done = false;
  const finish = async (save) => {
    if (done) return;
    done = true;
    const name = input.value.trim();
    input.replaceWith(title);
    if (!save || !name || name === old) return;
    const merge = name.toLowerCase() !== old.toLowerCase()
      && [...document.querySelectorAll('#groups .group .grid')].some((g) => g.dataset.group.toLowerCase() === name.toLowerCase());
    try {
      if (merge) {
        // Two sections become one: save what was arranged so far, merge, and start over with the merged group.
        const r = await groupChange(() => api('/api/admin/groups/rename', { method: 'POST', body: { from: old, to: name } }));
        toast(`Moved the apps of ${old} into ${r.name}`);
        return;
      }
      const r = await api('/api/admin/groups/rename', { method: 'POST', body: { from: old, to: name } });
      data.settings.groupFolders = r.settings.groupFolders;
      data.settings.pages = r.settings.pages;
      title.textContent = r.name;
      grid.dataset.group = r.name;
      section.querySelector('.group-page').dataset.group = r.name;
      for (const map of [editState.grids, editState.groupPages, editState.groupSizes]) {
        if (old in map) { map[r.name] = map[old]; delete map[old]; }
      }
      toast(`Renamed to ${r.name}`);
    } catch (e) { toast(e.message, true); }
  };
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); finish(true); }
    if (e.key === 'Escape') { e.preventDefault(); finish(false); }
  });
  input.addEventListener('blur', () => finish(true));
}

function render() {
  const { settings, apps, system, bookmarks } = data;
  document.title = settings.title || 'Home';
  document.documentElement.dataset.width = settings.pageWidth || 'standard';
  document.documentElement.dataset.widgets = settings.widgetsPosition || 'top';
  applyWallpaper(settings);
  const hours = JSON.stringify(hourOptions(settings));
  if (hours !== lastHours) { lastHours = hours; setTimeFormat(hourOptions(settings)); shownWidgetsKey = ''; }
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
  for (const g of settings.customGroups || []) {
    if (![...byGroup.keys()].some((k) => k.toLowerCase() === g.toLowerCase())) byGroup.set(g, []);
  }
  const root = $('groups');
  root.replaceChildren();
  const folders = new Set((settings.groupFolders || []).map((x) => x.toLowerCase()));
  let folderGrid = null;
  let i = 0;
  for (const g of sortGroups([...byGroup.keys()], settings.groupOrder)) {
    const list = byGroup.get(g).sort(byOrder);
    const section = el('section', 'group');
    section.dataset.page = pageOfGroup(g);
    const h = el('h2');
    const title = el('span', 'group-title', g);
    title.addEventListener('click', () => { if (editing) renameGroupInline(section); });
    h.append(title, el('span', 'count', String(list.length)));
    const picker = el('select', 'group-page');
    picker.dataset.group = g;
    picker.setAttribute('aria-label', `Page for ${g}`);
    picker.addEventListener('change', () => {
      const name = picker.dataset.group;
      section.dataset.page = picker.value;
      editState.groupPages[name] = picker.value;
      toast(`${name} moved to ${pageName(picker.value)}`);
      showPage();
    });
    const fold = el('button', 'group-fold');
    fold.type = 'button';
    fold.addEventListener('click', () => toggleFolder(section, fold));
    const remove = el('button', 'group-remove', 'Remove');
    remove.type = 'button';
    remove.title = 'Remove this group';
    remove.addEventListener('click', () => removeGroupAsk(section));
    h.append(picker, fold, remove);
    const grid = el('div', 'grid');
    grid.dataset.group = g;
    for (const app of list) grid.append(tile(app, i++, settings));
    section.append(h, grid);
    // A group shown as a folder: one folder tile (folders sit side by side where the first one is), while its
    // section stays in the page for search and edit mode.
    if (folders.has(g.toLowerCase())) {
      section.classList.add('is-folder');
      if (!folderGrid) {
        const row = el('section', 'folder-row');
        const h = el('h2');
        h.append(el('span', 'group-title', 'Folders'));
        folderGrid = el('div', 'grid');
        row.append(h, folderGrid);
        root.append(row);
      }
      folderGrid.append(folderTile(g, list, section.dataset.page, i++));
    }
    setFoldButton(section, fold);
    const size = settings.groupSizes?.[g.toLowerCase()];
    if (size) section.dataset.size = String(size);
    section.append(resizeGrip(section));
    root.append(section);
  }
  applySpans();
  const add = el('button', 'group-add', '+ Add group');
  add.type = 'button';
  add.addEventListener('click', () => addGroupInline(add));
  root.append(add);
  $('bookmarks').replaceChildren(...(bookmarks || []).map((g) => bookmarkCard(g, settings)));
  fillGroupPickers();

  $('empty').classList.toggle('hidden', apps.length > 0 || (bookmarks || []).length > 0);
  $('empty-text').textContent = data.needsSetup
    ? 'Open the admin page to finish setup. You\'ll need the setup code from the container log.'
    : 'Turn on discovery or add your first app in the admin page.';
  applyBadges();
  showPage();
  // Cards rise in on first load only; later re-renders (a new app, a renamed group) swap in quietly.
  if (!document.documentElement.classList.contains('is-loaded')) setTimeout(() => document.documentElement.classList.add('is-loaded'), 700 + i * 25);
}

// Shows the current page, or everything matching the search across all pages.
function showPage() {
  const term = q.value.trim().toLowerCase();
  const page = currentPage();
  const onPage = (node) => !page || node.dataset.page === page;
  let matches = 0;
  for (const section of document.querySelectorAll('#groups .group')) {
    if (section.classList.contains('is-folder') && !term && !editing) {
      section.classList.add('hidden');
      continue;
    }
    let visible = 0;
    for (const t of section.querySelectorAll('.tile')) {
      const show = term ? t.dataset.search.includes(term) : onPage(section);
      t.classList.toggle('hidden', !show);
      if (show) visible++;
    }
    section.classList.toggle('hidden', visible === 0 && !(editing && onPage(section)));
    if (term) matches += visible;
  }
  for (const row of document.querySelectorAll('.folder-row')) {
    let visible = 0;
    for (const f of row.querySelectorAll('.folder-tile')) {
      const show = !term && !editing && onPage(f);
      f.classList.toggle('hidden', !show);
      if (show) visible++;
    }
    row.classList.toggle('hidden', visible === 0);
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
function fillGroupPickers() {
  const list = pages();
  for (const sel of document.querySelectorAll('.group-page')) {
    const section = sel.closest('.group');
    sel.replaceChildren(...list.map((p) => { const o = el('option', null, p.name); o.value = p.id; return o; }));
    sel.value = section.dataset.page;
    sel.disabled = list.length < 2;
  }
}

function effectiveWidgets() {
  if (!editing) return widgetList;
  const pos = new Map(editState.widgetOrder.map((id, i) => [id, i]));
  return widgetList.map((w) => (Object.hasOwn(editState.widgetPages, w.id) ? { ...w, page: editState.widgetPages[w.id] } : w))
    .sort((a, b) => (pos.get(a.id) ?? 1e6) - (pos.get(b.id) ?? 1e6));
}

// Folds the visible page's widget order into the overall order, leaving other pages' widgets in place.
function syncWidgetOrder() {
  const visible = [...$('widgets').querySelectorAll('.w-card')].map((c) => c.dataset.id);
  const slots = visible.map((id) => editState.widgetOrder.indexOf(id)).filter((i) => i >= 0).sort((a, b) => a - b);
  slots.forEach((slot, i) => { editState.widgetOrder[slot] = visible[i]; });
}

function renderWidgetsForPage(term = q.value.trim()) {
  const section = $('widgets');
  const page = currentPage();
  const list = term ? [] : effectiveWidgets().filter((w) => !page || pageOf(w.page) === page);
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
    const shape = shapeOf(next);
    if (shape === lastShape) updateLive();
    else { lastShape = shape; render(); }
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

// The first app or bookmark the search shows. Only what is on the dashboard counts: not the tiles of a
// closed folder, a hidden group or a folder tile (which has no link of its own).
function firstMatch() {
  return [...document.querySelectorAll('#groups > .group:not(.hidden) .tile:not(.hidden), #bookmarks > .bm-group:not(.hidden) li:not(.hidden) a')]
    .find((n) => n.href && n.offsetParent !== null) || null;
}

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
  if (!data?.settings?.search?.suggestions || term.length < 2 || looksLikeUrl(term) || firstMatch()) { closeSuggest(); return; }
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
    const first = firstMatch();
    if (term && first) { first.click(); return; }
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
let editState = { widgetOrder: [], widgetPages: {}, bookmarkPages: {}, groupPages: {}, groupSizes: {}, grids: {} };
// group name -> tile ids in order, to save only the groups that changed
const gridSnapshot = () => Object.fromEntries([...document.querySelectorAll('.group .grid')].map((g) => [g.dataset.group, [...g.querySelectorAll('.tile')].map((t) => t.dataset.appid).join('\n')]));

function startEditing() {
  if (editing || !data?.admin) return;
  q.value = ''; closeSuggest(); showPage();
  editState = { widgetOrder: widgetList.map((w) => w.id), widgetPages: {}, bookmarkPages: {}, groupPages: {}, groupSizes: {}, grids: gridSnapshot() };
  document.documentElement.classList.add('is-editing');
  $('editbar').classList.remove('hidden');
  $('edit').setAttribute('aria-pressed', 'true');
  for (const t of document.querySelectorAll('.tile, .w-card, .bm-group')) t.tabIndex = 0;
  const moved = (what, id) => toast(`${what} moved to ${pageName(id)}`);
  editing = [
    sortable({
      containers: () => [$('widgets')], item: '.w-card',
      onDropTarget: ({ item, target }) => {
        syncWidgetOrder();
        editState.widgetPages[item.dataset.id] = target.dataset.dropTarget;
        shownWidgetsKey = '';
        renderWidgetsForPage();
        moved(item.querySelector('.w-title')?.textContent || 'Widget', target.dataset.dropTarget);
      },
    }),
    sortable({
      containers: () => [...document.querySelectorAll('.group:not(.hidden) .grid')], item: '.tile',
      onChange: ({ from, to }) => { for (const g of [from, to]) g.closest('.group').querySelector('.count').textContent = String(g.querySelectorAll('.tile').length); applySpans(); },
      onDropTarget: ({ item }) => toast(`To move ${item.closest('.group').querySelector('h2').firstChild.textContent} to another page, pick the page next to the group's name.`),
    }),
    sortable({
      containers: () => [$('bookmarks')], item: '.bm-group',
      onDropTarget: ({ item, target }) => {
        item.dataset.page = target.dataset.dropTarget;
        editState.bookmarkPages[item.dataset.bmid] = target.dataset.dropTarget;
        showPage();
        moved(item.querySelector('.bm-title')?.textContent || 'Bookmarks', target.dataset.dropTarget);
      },
    }),
  ];
  renderPages();
  fillGroupPickers();
  shownWidgetsKey = '';
  showPage();
}

async function stopEditing(save) {
  if (!editing) return;
  const body = { apps: [], widgets: [], bookmarks: [] };
  if (save) {
    syncWidgetOrder();
    const now = gridSnapshot();
    for (const grid of document.querySelectorAll('.group .grid')) {
      if (now[grid.dataset.group] === editState.grids[grid.dataset.group]) continue; // untouched group: leave its apps alone
      [...grid.querySelectorAll('.tile')].forEach((t, i) => body.apps.push({ id: t.dataset.appid, group: grid.dataset.group, order: i * 10 }));
    }
    body.widgets = editState.widgetOrder;
    body.bookmarks = [...$('bookmarks').querySelectorAll('.bm-group')].map((c) => c.dataset.bmid);
    body.widgetPages = editState.widgetPages;
    body.bookmarkPages = editState.bookmarkPages;
    body.groupPages = editState.groupPages;
    body.groupSizes = editState.groupSizes;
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
  lastJson = ''; lastShape = ''; widgetsJson = ''; shownWidgetsKey = '';
  await Promise.all([load(), loadWidgets()]);
  renderPages();
}

$('edit').addEventListener('click', () => (editing ? stopEditing(true) : startEditing()));
$('edit-done').addEventListener('click', () => stopEditing(true));
$('edit-cancel').addEventListener('click', () => stopEditing(false));

function loadAll() { retries = 0; load(); loadWidgets(); }
loadAll();
setInterval(loadAll, 15000);
document.addEventListener('visibilitychange', () => { if (!document.hidden) loadAll(); });
