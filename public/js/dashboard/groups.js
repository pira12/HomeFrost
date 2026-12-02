// Folders, and adding, removing and renaming groups on the dashboard.
import { api, el, iconEl, toast } from '../common.js';
import { $, st } from './state.js';
import { tile, groupApps, isDown } from './tiles.js';
import { currentPage } from './pages.js';
import { applyBadges } from './widgets.js';
import { reload } from './view.js';
import { startEditing, stopEditing } from './edit.js';
import { t, tn } from '../i18n.js';

// ---------- folders ----------
export function folderTile(name, apps, page, i) {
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

export function updateFolder(b) {
  const apps = groupApps(b.dataset.folder);
  const down = apps.filter(isDown).length;
  const text = tn(apps.length, '{n} app', '{n} apps') + (down ? ` · ${t('{n} down', { n: down })}` : '');
  const sub = b.querySelector('.sub');
  if (sub.textContent !== text) sub.textContent = text;
  b.querySelector('.dot').className = `dot ${down ? 'error' : 'running'}`;
  b.setAttribute('aria-label', t('{folder} folder, {apps}', { folder: b.dataset.folder, apps: text }));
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
  const close = el('button', 'folder-close', t('Close'));
  close.type = 'button';
  close.addEventListener('click', () => dlg.close());
  head.append(el('h2', null, name), close);
  const grid = el('div', 'grid');
  groupApps(name).forEach((app, i) => grid.append(tile(app, i, st.data.settings)));
  dlg.replaceChildren(head, grid);
  dlg.setAttribute('aria-label', name);
  dlg.showModal();
  applyBadges();
  grid.querySelector('.tile')?.focus();
}

export function setFoldButton(section, fold) {
  const on = section.classList.contains('is-folder');
  fold.textContent = on ? t('Folder ✓') : t('Make folder');
  fold.title = on ? t('Shown as a folder. Click to show the apps again.') : t('Show this group as a folder that opens on click');
  fold.setAttribute('aria-pressed', String(on));
}

export async function toggleFolder(section, fold) {
  const name = section.querySelector('.grid').dataset.group;
  const list = (st.data.settings.groupFolders || []).filter((x) => x.toLowerCase() !== name.toLowerCase());
  const on = !section.classList.contains('is-folder');
  if (on) list.push(name);
  try {
    await api('/api/admin/settings', { method: 'PUT', body: { groupFolders: list } });
    st.data.settings.groupFolders = list;
    section.classList.toggle('is-folder', on);
    setFoldButton(section, fold);
    toast(on ? t('{group} becomes a folder when you press Done', { group: name }) : t('{group} shows its apps again', { group: name }));
  } catch (e) { toast(e.message, true); }
}

// ---------- groups ----------
// Changes that add or remove whole groups: save the layout so far, make the change, then reload and keep editing.
async function groupChange(fn) {
  await stopEditing(true);
  try { return await fn(); } finally {
    await reload();
    startEditing();
  }
}

export function addGroupInline(btn) {
  const input = el('input', 'group-rename group-new');
  input.placeholder = t('Group name');
  input.maxLength = 40;
  input.setAttribute('aria-label', t('New group name'));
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
      toast(t('Added {group}. Drag apps into it.', { group: r.name }));
      [...document.querySelectorAll('#groups .grid')].find((g) => g.dataset.group === r.name)?.closest('.group')?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    } catch (e) { toast(e.message, true); }
  };
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); finish(true); }
    if (e.key === 'Escape') { e.preventDefault(); finish(false); }
  });
  input.addEventListener('blur', () => finish(true));
}

export async function removeGroupAsk(section) {
  const grid = section.querySelector('.grid');
  const name = grid.dataset.group;
  const n = grid.querySelectorAll('.tile').length;
  const into = name.toLowerCase() === 'apps' ? 'Other' : 'Apps';
  if (n && !window.confirm(tn(n, 'Remove {group}? Its {n} app moves to {into}, and so do apps found for it later.', 'Remove {group}? Its {n} apps move to {into}, and so do apps found for it later.', { group: name, into }))) return;
  try {
    await groupChange(() => api('/api/admin/groups/remove', { method: 'POST', body: { name, into } }));
    toast(n ? t('Removed {group}. Its apps are now in {into}.', { group: name, into }) : t('Removed {group}', { group: name }));
  } catch (e) { toast(e.message, true); }
}

// In edit mode, click a group's name to rename it. Saved right away; renaming to an existing name merges the two.
export function renameGroupInline(section) {
  const title = section.querySelector('.group-title');
  if (!title || section.querySelector('.group-rename')) return;
  const grid = section.querySelector('.grid');
  const old = grid.dataset.group;
  const input = el('input', 'group-rename');
  input.value = old;
  input.maxLength = 40;
  input.setAttribute('aria-label', t('New name for {group}', { group: old }));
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
        toast(t('Moved the apps of {from} into {to}', { from: old, to: r.name }));
        return;
      }
      const r = await api('/api/admin/groups/rename', { method: 'POST', body: { from: old, to: name } });
      st.data.settings.groupFolders = r.settings.groupFolders;
      st.data.settings.pages = r.settings.pages;
      title.textContent = r.name;
      grid.dataset.group = r.name;
      section.querySelector('.group-page').dataset.group = r.name;
      const { grids, groupPages, groupSizes } = st.editState;
      for (const map of [grids, groupPages, groupSizes]) {
        if (old in map) { map[r.name] = map[old]; delete map[old]; }
      }
      toast(t('Renamed to {group}', { group: r.name }));
    } catch (e) { toast(e.message, true); }
  };
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); finish(true); }
    if (e.key === 'Escape') { e.preventDefault(); finish(false); }
  });
  input.addEventListener('blur', () => finish(true));
}
