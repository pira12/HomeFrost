// Loading the dashboard and drawing it: the clock, the groups, bookmarks, and what the current page and search show.
import { api, el, applyWallpaper, sortGroups, setTimeFormat, renderClock, toast } from '../common.js';
import { hourOptions } from '../theme.js';
import { $, st } from './state.js';
import { currentPage, pageName, pageOfGroup, renderPages } from './pages.js';
import { bookmarkCard, byOrder, renderSystem, shapeOf, tile, updateLive } from './tiles.js';
import { applySpans, resizeGrip } from './layout.js';
import { addGroupInline, folderTile, removeGroupAsk, renameGroupInline, setFoldButton, toggleFolder } from './groups.js';
import { applyBadges, fillGroupPickers, renderWidgetsForPage } from './widgets.js';
import { looksLikeUrl, q } from './search.js';
import { locale, t } from '../i18n.js';
import { statusSummary } from '../status-summary.js';

let lastHours = '{}';
let lastJson = '';
let lastShape = ''; // the dashboard without its live values (status checks, uptime)

// ---------- clock ----------
export function tick() {
  const now = new Date();
  renderClock($('clock'), now, { seconds: !!st.data?.settings?.clockSeconds });
  const h = now.getHours();
  const hello = h < 5 ? t('Good night') : h < 12 ? t('Good morning') : h < 18 ? t('Good afternoon') : t('Good evening');
  const sum = statusSummary(st.data?.apps);
  const key = `${hello}|${sum?.text}`;
  const node = $('hello');
  if (node.dataset.key !== key) {
    node.dataset.key = key;
    node.replaceChildren(hello);
    if (sum) {
      const s = el('span', 'hello-status', sum.text);
      s.dataset.state = sum.state;
      node.append(' · ', s);
    }
  }
  const date = now.toLocaleDateString(locale, { weekday: 'long', month: 'long', day: 'numeric' });
  $('eyebrow').textContent = st.data?.settings?.title ? `${st.data.settings.title} · ${date}` : date;
}

// ---------- render ----------
function render() {
  const { settings, apps, system, bookmarks } = st.data;
  document.title = settings.title || t('Home');
  document.documentElement.dataset.width = settings.pageWidth || 'standard';
  document.documentElement.dataset.widgets = settings.widgetsPosition || 'top';
  applyWallpaper(settings);
  const hours = JSON.stringify(hourOptions(settings));
  if (hours !== lastHours) { lastHours = hours; setTimeFormat(hourOptions(settings)); st.shownWidgetsKey = ''; }
  renderSystem(system);
  renderPages();
  q.placeholder = settings.search.engine === 'off' ? t('Search apps') : t('Search apps or {engine}', { engine: settings.search.name });
  $('edit').classList.toggle('hidden', !st.data.admin);
  $('ask').classList.toggle('hidden', !st.data.assistant);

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
  let i = 0;
  for (const g of sortGroups([...byGroup.keys()], settings.groupOrder)) {
    const list = byGroup.get(g).sort(byOrder);
    const section = el('section', 'group');
    section.dataset.page = pageOfGroup(g);
    const h = el('h2');
    h.append(groupHandle(g));
    const title = el('span', 'group-title', g);
    title.addEventListener('click', () => { if (st.editing) renameGroupInline(section); });
    h.append(title, el('span', 'count', String(list.length)));
    const picker = el('select', 'group-page');
    picker.dataset.group = g;
    picker.setAttribute('aria-label', t('Page for {group}', { group: g }));
    picker.addEventListener('change', () => {
      const name = picker.dataset.group;
      section.dataset.page = picker.value;
      st.editState.groupPages[name] = picker.value;
      toast(t('{name} moved to {page}', { name, page: pageName(picker.value) }));
      showPage();
    });
    const fold = el('button', 'group-fold');
    fold.type = 'button';
    fold.addEventListener('click', () => toggleFolder(section, fold));
    const remove = el('button', 'group-remove', t('Remove'));
    remove.type = 'button';
    remove.title = t('Remove this group');
    remove.addEventListener('click', () => removeGroupAsk(section));
    h.append(picker, fold, remove);
    const grid = el('div', 'grid');
    grid.dataset.group = g;
    for (const app of list) grid.append(tile(app, i++, settings));
    section.append(h, grid);
    const isFolder = folders.has(g.toLowerCase());
    section.classList.toggle('is-folder', isFolder);
    setFoldButton(section, fold);
    const size = settings.groupSizes?.[g.toLowerCase()];
    if (size) section.dataset.size = String(size);
    section.append(resizeGrip(section));
    root.append(section);
    // A group shown as a folder: a folder tile in the group's own place. The group's section stays in the
    // page, hidden, for search and edit mode (where it shows as an open folder).
    if (isFolder) root.append(folderSlot(g, list, section.dataset.page, i++));
  }
  applySpans();
  const add = el('button', 'group-add', t('+ Add group'));
  add.type = 'button';
  add.addEventListener('click', () => addGroupInline(add));
  root.append(add);
  $('bookmarks').replaceChildren(...(bookmarks || []).map((g) => bookmarkCard(g, settings)));
  fillGroupPickers();

  $('empty').classList.toggle('hidden', apps.length > 0 || (bookmarks || []).length > 0);
  $('empty-text').textContent = st.data.needsSetup
    ? t('Open the admin page to finish setup. You\'ll need the setup code from the container log.')
    : t('Turn on discovery or add your first app in the admin page.');
  applyBadges();
  showPage();
  // Cards rise in on first load only; later re-renders (a new app, a renamed group) swap in quietly.
  if (!document.documentElement.classList.contains('is-loaded')) setTimeout(() => document.documentElement.classList.add('is-loaded'), 700 + i * 25);
}

// The handle a group is dragged by in edit mode (or moved with the arrow keys).
function groupHandle(name) {
  const b = el('button', 'group-handle drag-handle');
  b.type = 'button';
  b.setAttribute('aria-label', t('Move {group}. Drag, or use the arrow keys.', { group: name }));
  b.title = t('Drag to move this group');
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  for (const y of [6, 12, 18]) for (const x of [9, 15]) {
    const c = document.createElementNS(NS, 'circle');
    c.setAttribute('cx', x); c.setAttribute('cy', y); c.setAttribute('r', '1.6');
    svg.append(c);
  }
  b.append(svg);
  return b;
}

// A folder in its group's place: a heading-sized gap (so it lines up with the groups beside it) and the folder tile.
function folderSlot(name, apps, page, i) {
  const slot = el('section', 'folder-row');
  slot.dataset.page = page;
  slot.dataset.folder = name;
  const h = el('h2');
  h.setAttribute('aria-hidden', 'true');
  h.append('\u00a0');
  const grid = el('div', 'grid');
  grid.append(folderTile(name, apps, page, i));
  slot.append(h, grid);
  return slot;
}

// Shows the current page, or everything matching the search across all pages.
export function showPage() {
  const term = q.value.trim().toLowerCase();
  const page = currentPage();
  const onPage = (node) => !page || node.dataset.page === page;
  let matches = 0;
  for (const section of document.querySelectorAll('#groups .group')) {
    if (section.classList.contains('is-folder') && !term && !st.editing) {
      section.classList.add('hidden');
      continue;
    }
    let visible = 0;
    for (const node of section.querySelectorAll('.tile')) {
      const show = term ? node.dataset.search.includes(term) : onPage(section);
      node.classList.toggle('hidden', !show);
      if (show) visible++;
    }
    section.classList.toggle('hidden', visible === 0 && !(st.editing && onPage(section)));
    if (term) matches += visible;
  }
  for (const row of document.querySelectorAll('.folder-row')) {
    let visible = 0;
    for (const f of row.querySelectorAll('.folder-tile')) {
      const show = !term && !st.editing && onPage(f);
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
  const engine = st.data?.settings?.search;
  noRes.classList.toggle('hidden', !term || matches > 0);
  if (term && !matches) {
    noRes.textContent = looksLikeUrl(term) ? t('Press Enter to open {address}', { address: term })
      : engine && engine.engine !== 'off' ? t('No apps match. Press Enter to search {engine}.', { engine: engine.name }) : t('No apps match.');
  }
}

// ---------- loading ----------
export async function load() {
  if (st.editing) return;
  try {
    const next = await api('/api/dashboard');
    const json = JSON.stringify(next);
    $('notice').classList.add('hidden');
    if (json === lastJson) return;
    lastJson = json;
    st.data = next;
    const shape = shapeOf(next);
    if (shape === lastShape) updateLive();
    else { lastShape = shape; render(); }
    tick();
  } catch (e) {
    if (e.status === 401) { location.href = '/admin?next=/'; return; }
    $('notice').textContent = t('Can\'t reach the server right now ({error}). Retrying…', { error: e.message });
    $('notice').classList.remove('hidden');
  }
}

// Loads and draws everything again, even when nothing changed.
export function reload() {
  lastJson = ''; lastShape = '';
  return load();
}
