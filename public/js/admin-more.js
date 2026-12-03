// Admin: bookmarks tab, pages editor (Appearance) and backup/restore (Security).
import { api, el, iconEl, toast } from './common.js';
import { pageIcon, PAGE_ICON_NAMES } from './page-icons.js';

const $ = (id) => document.getElementById(id);
const svg = (d) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
const ICONS = {
  up: svg('<path d="M18 15l-6-6-6 6"/>'),
  down: svg('<path d="M6 9l6 6 6-6"/>'),
  trash: svg('<path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14M10 11v6M14 11v6"/>'),
  x: svg('<path d="M18 6L6 18M6 6l12 12"/>'),
};
let ctx = null; // { getState, refresh, saveSettings, svgButton, ICONS }

/** The pages as a <select>'s options: '' means "first page". */
export function pageOptions(select, current) {
  const pages = ctx.getState()?.settings?.pages || [];
  select.replaceChildren();
  const first = el('option', null, pages.length ? `${pages[0].name} (first page)` : 'Dashboard');
  first.value = '';
  select.append(first);
  for (const p of pages.slice(1)) { const o = el('option', null, p.name); o.value = p.id; select.append(o); }
  select.value = pages.slice(1).some((p) => p.id === current) ? current : '';
  return pages.length > 1;
}

// ---------------- bookmarks ----------------
function renderBookmarks() {
  const st = ctx.getState();
  const list = $('bm-list');
  list.replaceChildren();
  const groups = [...(st.bookmarks || [])].sort((a, b) => a.order - b.order || a.name.localeCompare(b.name));
  if (!groups.length) list.append(el('div', 'empty-row', 'No bookmarks yet.'));
  const pages = st.settings.pages || [];
  groups.forEach((g, i) => {
    const row = el('div', 'row');
    row.append(iconEl({ title: g.name, icon: g.links.find((l) => l.icon)?.icon || '' }, true));
    const info = el('div', 'info');
    info.append(el('div', 'title', g.name), el('div', 'url', g.links.map((l) => l.title).join(' · ') || 'No links'));
    row.append(info);
    if (pages.length > 1) row.append(el('span', 'group-name', (pages.find((p) => p.id === g.page) || pages[0]).name));
    const actions = el('div', 'row-actions');
    const up = ctx.svgButton(ICONS.up, `Move ${g.name} up`);
    const down = ctx.svgButton(ICONS.down, `Move ${g.name} down`);
    up.disabled = i === 0; down.disabled = i === groups.length - 1;
    const move = async (d) => {
      const ids = groups.map((x) => x.id);
      [ids[i], ids[i + d]] = [ids[i + d], ids[i]];
      try { await api('/api/admin/layout', { method: 'POST', body: { bookmarks: ids } }); await ctx.refresh(); } catch (e) { toast(e.message, true); }
    };
    up.addEventListener('click', () => move(-1));
    down.addEventListener('click', () => move(1));
    const edit = ctx.svgButton(ctx.ICONS.edit, `Edit ${g.name}`);
    edit.addEventListener('click', () => openBookmark(g));
    actions.append(up, down, edit);
    row.append(actions);
    list.append(row);
  });
}

let bmEditing = null;
function linkRow(l = {}) {
  const r = el('div', 'list-row');
  const cells = el('div', 'list-cells');
  const mk = (name, label, value, placeholder) => {
    const i = el('input', 'input');
    i.name = name; i.value = value || ''; i.placeholder = placeholder; i.spellcheck = false; i.setAttribute('aria-label', label);
    if (name !== 'icon') i.required = true;
    return i;
  };
  cells.append(mk('title', 'Name', l.title, 'Name'), mk('url', 'URL', l.url, 'https://…'), mk('icon', 'Icon', l.icon, 'Icon (optional)'));
  const rm = ctx.svgButton(ICONS.x, 'Remove link');
  rm.classList.add('list-rm');
  rm.addEventListener('click', () => r.remove());
  r.append(cells, rm);
  return r;
}

function openBookmark(g) {
  bmEditing = g || null;
  const f = $('bm-form').elements;
  $('bm-title').textContent = g ? `Edit ${g.name}` : 'Add bookmark group';
  f.name.value = g?.name || '';
  $('bm-page-field').classList.toggle('hidden', !pageOptions(f.page, g?.page || ''));
  $('bm-links').replaceChildren(...(g?.links?.length ? g.links : [{}]).map(linkRow));
  $('bm-delete').classList.toggle('hidden', !g);
  $('bm-error').classList.add('hidden');
  $('bm-editor').showModal();
  setTimeout(() => f.name.focus(), 50);
}

async function saveBookmark(e) {
  e.preventDefault();
  const f = $('bm-form').elements;
  const links = [...$('bm-links').children].map((r) => ({
    title: r.querySelector('[name=title]').value.trim(), url: r.querySelector('[name=url]').value.trim(), icon: r.querySelector('[name=icon]').value.trim(),
  })).filter((l) => l.title || l.url);
  const body = { name: f.name.value.trim(), page: f.page.value, links };
  try {
    if (bmEditing) await api(`/api/admin/bookmarks/${encodeURIComponent(bmEditing.id)}`, { method: 'PUT', body });
    else await api('/api/admin/bookmarks', { method: 'POST', body });
    $('bm-editor').close();
    await ctx.refresh();
    toast(bmEditing ? 'Saved' : 'Bookmarks added');
  } catch (ex) {
    $('bm-error').textContent = ex.message;
    $('bm-error').classList.remove('hidden');
  }
}

// ---------------- pages ----------------
let pageDraft = [];
function knownGroups() {
  const st = ctx.getState();
  const set = new Set(st.apps.map((a) => a.group || 'Apps'));
  for (const p of pageDraft) for (const g of p.groups) set.add(g);
  return [...set].sort((a, b) => a.localeCompare(b));
}

function renderPages() {
  const box = $('page-rows');
  box.replaceChildren();
  if (!pageDraft.length) box.append(el('p', 'muted', 'One page. Add a second page to get tabs.'));
  const groups = knownGroups();
  pageDraft.forEach((p, i) => {
    const row = el('div', 'page-row');
    const head = el('div', 'page-row-head');
    const iconBtn = el('button', 'page-icon-btn');
    iconBtn.type = 'button';
    iconBtn.title = 'Choose an icon';
    iconBtn.setAttribute('aria-label', `Icon for ${p.name || 'this page'}`);
    iconBtn.setAttribute('aria-expanded', 'false');
    iconBtn.append(pageIcon(p.icon || 'grid'));
    const picker = el('div', 'icon-picker hidden');
    picker.setAttribute('role', 'listbox');
    for (const n of PAGE_ICON_NAMES) {
      const b = el('button', 'icon-choice');
      b.type = 'button';
      b.title = n;
      b.setAttribute('aria-label', n);
      b.setAttribute('aria-selected', String(n === p.icon));
      b.append(pageIcon(n));
      b.addEventListener('click', () => { p.icon = n; renderPages(); });
      picker.append(b);
    }
    iconBtn.addEventListener('click', () => {
      const open = picker.classList.toggle('hidden') === false;
      iconBtn.setAttribute('aria-expanded', String(open));
    });
    const name = el('input', 'input');
    name.value = p.name; name.placeholder = 'Page name'; name.maxLength = 40; name.required = true;
    name.setAttribute('aria-label', `Name of page ${i + 1}`);
    name.addEventListener('input', () => { p.name = name.value; fillStartPage(); });
    const btn = (icon, label, fn, disabled) => { const b = ctx.svgButton(icon, label); b.disabled = !!disabled; b.addEventListener('click', fn); return b; };
    head.append(iconBtn, name,
      btn(ICONS.up, `Move ${p.name || 'page'} up`, () => { [pageDraft[i - 1], pageDraft[i]] = [pageDraft[i], pageDraft[i - 1]]; renderPages(); }, i === 0),
      btn(ICONS.down, `Move ${p.name || 'page'} down`, () => { [pageDraft[i + 1], pageDraft[i]] = [pageDraft[i], pageDraft[i + 1]]; renderPages(); }, i === pageDraft.length - 1),
      btn(ICONS.trash, `Remove ${p.name || 'page'}`, () => { pageDraft.splice(i, 1); renderPages(); }));
    row.append(head, picker);
    const chips = el('div', 'group-chips');
    chips.setAttribute('role', 'group');
    chips.setAttribute('aria-label', `Groups on ${p.name || 'this page'}`);
    for (const g of groups) {
      const l = el('label');
      const c = el('input');
      c.type = 'checkbox';
      c.checked = p.groups.some((x) => x.toLowerCase() === g.toLowerCase());
      c.addEventListener('change', () => {
        // a group lives on one page: ticking it here unticks it elsewhere
        for (const other of pageDraft) other.groups = other.groups.filter((x) => x.toLowerCase() !== g.toLowerCase());
        if (c.checked) p.groups.push(g);
        renderPages();
      });
      l.append(c, el('span', null, g));
      chips.append(l);
    }
    if (!groups.length) chips.append(el('span', 'muted', 'No groups yet.'));
    row.append(i === 0 ? el('small', 'muted', 'Groups not ticked on any page appear here too.') : el('span'), chips);
    box.append(row);
  });
  fillStartPage();
}

function fillStartPage() {
  const sel = $('pages-form').elements.startPage;
  const cur = sel.value || ctx.getState().settings.startPage || '';
  sel.replaceChildren();
  const first = el('option', null, 'First page'); first.value = ''; sel.append(first);
  for (const p of pageDraft) if (p.id) { const o = el('option', null, p.name || p.id); o.value = p.id; sel.append(o); }
  sel.value = pageDraft.some((p) => p.id === cur) ? cur : '';
}

// ---------------- backup ----------------
async function restore(file) {
  let backup;
  try { backup = JSON.parse(await file.text()); } catch { toast('That file is not a HomeFrost backup', true); return; }
  if (!confirm('Restore this backup? It replaces all settings, apps, widgets, bookmarks and notes. The admin password stays the same.')) return;
  try {
    const r = await api('/api/admin/restore', { method: 'POST', body: backup });
    await ctx.refresh();
    toast(r.warnings?.length ? `Restored, with ${r.warnings.length} note${r.warnings.length === 1 ? '' : 's'}: ${r.warnings[0]}` : 'Backup restored');
    if (r.warnings?.length) console.warn('Restore notes:\n' + r.warnings.join('\n'));
  } catch (e) { toast(e.message, true); }
}

// ---------------- import from another dashboard ----------------
const IMPORT_FILES = { homepage: 'services.yaml', dashy: 'conf.yml', heimdall: 'the JSON export', homarr: 'the board JSON' };
const importDraft = { main: '', bookmarks: '', mainName: '', bmName: '' };

function resetImport() {
  Object.assign(importDraft, { main: '', bookmarks: '', mainName: '', bmName: '' });
  const kind = $('import-kind').value;
  $('import-main-label').textContent = `Choose ${IMPORT_FILES[kind]}…`;
  $('import-bm-label').textContent = 'Add bookmarks.yaml (optional)…';
  $('import-bm-wrap').classList.toggle('hidden', kind !== 'homepage');
  $('import-preview').classList.add('hidden');
  $('import-preview').replaceChildren();
  $('import-actions').classList.add('hidden');
}

function importSummary(r, done) {
  const box = $('import-preview');
  const nApps = r.count;
  const nLinks = r.bookmarks.reduce((n, b) => n + b.links.length, 0);
  const head = done
    ? `Added ${r.added.apps} app${r.added.apps === 1 ? '' : 's'}${r.added.bookmarks ? ` and ${r.added.bookmarks} bookmark group${r.added.bookmarks === 1 ? '' : 's'}` : ''} from ${r.source}.`
    : `From ${r.source}: ${nApps} app${nApps === 1 ? '' : 's'} in ${r.groups.length} group${r.groups.length === 1 ? '' : 's'}${nLinks ? `, and ${nLinks} bookmark${nLinks === 1 ? '' : 's'} in ${r.bookmarks.length} group${r.bookmarks.length === 1 ? '' : 's'}` : ''}.`;
  const parts = [el('p', 'import-head', head)];
  if (!done) {
    for (const g of r.groups) parts.push(el('p', 'import-line', `${g.name}: ${g.apps.map((a) => a.title).join(', ')}`));
  }
  if (r.widgets.length) parts.push(el('p', 'import-line', `Widgets to set up again under Widgets: ${r.widgets.map((w) => `${w.widget} (${w.app})`).join(', ')}.`));
  if (r.cleaned) parts.push(el('p', 'import-line', `${r.cleaned} address${r.cleaned === 1 ? ' had' : 'es had'} a password or key in it, which was taken out.`));
  if (r.skipped.length) {
    const d = el('details', 'import-skipped');
    d.append(el('summary', null, `${r.skipped.length} skipped`), ...r.skipped.map((x) => el('p', 'import-line', `${x.what}: ${x.why}`)));
    parts.push(d);
  }
  box.replaceChildren(...parts);
  box.classList.remove('hidden');
  $('import-go').textContent = `Import ${nApps} app${nApps === 1 ? '' : 's'}${nLinks ? ' and bookmarks' : ''}`;
  $('import-go').disabled = !nApps && !nLinks;
  $('import-actions').classList.toggle('hidden', done);
}

async function previewImport() {
  if (!importDraft.main) return;
  try {
    importSummary(await api('/api/admin/import', { method: 'POST', body: { kind: $('import-kind').value, main: importDraft.main, bookmarks: importDraft.bookmarks } }), false);
  } catch (e) { toast(e.message, true); $('import-actions').classList.add('hidden'); }
}

async function readImportFile(input, key, label) {
  const f = input.files[0];
  input.value = '';
  if (!f) return;
  if (f.size > 3 * 1024 * 1024) { toast('That file is too large to be a dashboard config', true); return; }
  importDraft[key] = await f.text();
  $(label).textContent = f.name;
  previewImport();
}

// ---------------- init ----------------
export function fillMore(st) {
  renderBookmarks();
  if ($('pages-form').classList.contains('is-dirty')) return; // keep pages you're still editing
  pageDraft = structuredClone(st.settings.pages || []);
  renderPages();
  const f = $('pages-form').elements;
  f.navPosition.value = st.settings.navPosition || 'bottom';
}

export function initMore(deps) {
  ctx = deps;
  $('add-bm').addEventListener('click', () => openBookmark(null));
  $('bm-add-link').addEventListener('click', () => { const r = linkRow(); $('bm-links').append(r); r.querySelector('input').focus(); });
  $('bm-cancel').addEventListener('click', () => $('bm-editor').close());
  $('bm-form').addEventListener('submit', saveBookmark);
  $('bm-delete').addEventListener('click', async () => {
    if (!bmEditing || !confirm(`Delete ${bmEditing.name}?`)) return;
    try { await api(`/api/admin/bookmarks/${encodeURIComponent(bmEditing.id)}`, { method: 'DELETE' }); $('bm-editor').close(); await ctx.refresh(); toast('Deleted'); }
    catch (e) { toast(e.message, true); }
  });

  $('add-page').addEventListener('click', () => {
    if (pageDraft.length >= 12) { toast('You can have at most 12 pages', true); return; }
    if (!pageDraft.length) pageDraft.push({ name: 'Home', groups: [] });
    pageDraft.push({ name: '', groups: [] });
    renderPages();
    $('page-rows').lastElementChild?.querySelector('input')?.focus();
  });
  $('pages-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const pages = pageDraft.length === 1 && !pageDraft[0].groups.length ? [] : pageDraft;
    ctx.saveSettings({ pages, startPage: e.target.elements.startPage.value, navPosition: e.target.elements.navPosition.value });
  });

  // One page per app group, after a Home page that keeps the widgets. Up to 12 pages; the rest stay on Home.
  $('pages-from-groups').addEventListener('click', () => {
    const groups = knownGroups();
    if (!groups.length) { toast('There are no app groups yet', true); return; }
    if (pageDraft.length && !confirm('Replace the pages below with one page per group?')) return;
    pageDraft = [{ name: 'Home', groups: [] }, ...groups.slice(0, 11).map((g) => ({ name: g, groups: [g] }))];
    renderPages();
    toast('Check the pages, then Save');
  });

  const dl = $('backup-download');
  $('backup-secrets').addEventListener('change', (e) => { dl.href = `/api/admin/backup${e.target.checked ? '?secrets=1' : ''}`; });
  $('restore-file').addEventListener('change', (e) => { const f = e.target.files[0]; e.target.value = ''; if (f) restore(f); });

  resetImport();
  $('import-kind').addEventListener('change', resetImport);
  $('import-main').addEventListener('change', (e) => readImportFile(e.target, 'main', 'import-main-label'));
  $('import-bm').addEventListener('change', (e) => readImportFile(e.target, 'bookmarks', 'import-bm-label'));
  $('import-cancel').addEventListener('click', resetImport);
  $('import-go').addEventListener('click', async () => {
    const b = $('import-go');
    b.disabled = true;
    try {
      const r = await api('/api/admin/import', { method: 'POST', body: { kind: $('import-kind').value, main: importDraft.main, bookmarks: importDraft.bookmarks, apply: true } });
      await ctx.refresh();
      importSummary(r, true);
      toast(`Imported ${r.added.apps} app${r.added.apps === 1 ? '' : 's'}`);
    } catch (e) { toast(e.message, true); } finally { b.disabled = false; }
  });
}
