// Edit mode: drag and drop widgets, tiles and bookmark groups, and save the layout on Done.
import { api, toast } from '../common.js';
import { sortable } from '../sortable.js';
import { $, st } from './state.js';
import { pageName, renderPages } from './pages.js';
import { applySpans } from './layout.js';
import { closeSuggest, q } from './search.js';
import { fillGroupPickers, forgetWidgets, loadWidgets, renderWidgetsForPage, syncWidgetOrder } from './widgets.js';
import { reload, showPage } from './view.js';
import { t } from '../i18n.js';

// The groups in page order, and the ones shown as folders: compared at Done to save only what changed.
const groupSections = () => [...document.querySelectorAll('#groups > .group')];
const groupName = (section) => section.querySelector('.grid').dataset.group;
const orderSnapshot = () => groupSections().map(groupName).join('\n');
const folderSnapshot = () => groupSections().filter((s) => s.classList.contains('is-folder')).map(groupName).join('\n');

// group name -> tile ids in order, to save only the groups that changed
const gridSnapshot = () => Object.fromEntries([...document.querySelectorAll('.group .grid')].map((g) => [g.dataset.group, [...g.querySelectorAll('.tile')].map((t) => t.dataset.appid).join('\n')]));

export function startEditing() {
  if (st.editing || !st.data?.admin) return;
  q.value = ''; closeSuggest(); showPage();
  st.editState = { widgetOrder: st.widgetList.map((w) => w.id), widgetPages: {}, bookmarkPages: {}, groupPages: {}, groupSizes: {}, grids: gridSnapshot(), groupOrder: orderSnapshot(), folders: folderSnapshot() };
  document.documentElement.classList.add('is-editing');
  $('editbar').classList.remove('hidden');
  $('edit').setAttribute('aria-pressed', 'true');
  for (const node of document.querySelectorAll('.tile, .w-card, .bm-group')) node.tabIndex = 0;
  const moved = (what, id) => toast(t('{name} moved to {page}', { name: what, page: pageName(id) }));
  st.editing = [
    sortable({
      containers: () => [$('widgets')], item: '.w-card',
      onDropTarget: ({ item, target }) => {
        syncWidgetOrder();
        st.editState.widgetPages[item.dataset.id] = target.dataset.dropTarget;
        st.shownWidgetsKey = '';
        renderWidgetsForPage();
        moved(item.querySelector('.w-title')?.textContent || t('Widget'), target.dataset.dropTarget);
      },
    }),
    sortable({
      containers: () => [...document.querySelectorAll('.group:not(.hidden) .grid')], item: '.tile',
      onChange: ({ from, to }) => { for (const g of [from, to]) g.closest('.group').querySelector('.count').textContent = String(g.querySelectorAll('.tile').length); applySpans(); },
      onDropTarget: ({ item }) => toast(t('To move {group} to another page, pick the page next to the group\'s name.', { group: item.closest('.group').querySelector('h2').firstChild.textContent })),
    }),
    // Whole groups, by the handle in their heading (a group is full of tiles that are sortable themselves).
    sortable({
      containers: () => [$('groups')], item: '.group', handle: '.group-handle',
      onChange: () => applySpans(),
      onDropTarget: () => toast(t('To move a group to another page, pick the page next to its name.')),
    }),
    sortable({
      containers: () => [$('bookmarks')], item: '.bm-group',
      onDropTarget: ({ item, target }) => {
        item.dataset.page = target.dataset.dropTarget;
        st.editState.bookmarkPages[item.dataset.bmid] = target.dataset.dropTarget;
        showPage();
        moved(item.querySelector('.bm-title')?.textContent || t('Bookmarks'), target.dataset.dropTarget);
      },
    }),
  ];
  renderPages();
  fillGroupPickers();
  st.shownWidgetsKey = '';
  showPage();
}

export async function stopEditing(save) {
  if (!st.editing) return;
  const body = { apps: [], widgets: [], bookmarks: [] };
  if (save) {
    syncWidgetOrder();
    const es = st.editState;
    const now = gridSnapshot();
    for (const grid of document.querySelectorAll('.group .grid')) {
      if (now[grid.dataset.group] === es.grids[grid.dataset.group]) continue; // untouched group: leave its apps alone
      [...grid.querySelectorAll('.tile')].forEach((t, i) => body.apps.push({ id: t.dataset.appid, group: grid.dataset.group, order: i * 10 }));
    }
    body.widgets = es.widgetOrder;
    body.bookmarks = [...$('bookmarks').querySelectorAll('.bm-group')].map((c) => c.dataset.bmid);
    body.widgetPages = es.widgetPages;
    body.bookmarkPages = es.bookmarkPages;
    body.groupPages = es.groupPages;
    body.groupSizes = es.groupSizes;
    if (orderSnapshot() !== es.groupOrder) body.groupOrder = groupSections().map(groupName);
    if (folderSnapshot() !== es.folders) body.groupFolders = groupSections().filter((s) => s.classList.contains('is-folder')).map(groupName);
  }
  for (const s of st.editing) s.destroy();
  st.editing = null;
  document.documentElement.classList.remove('is-editing');
  $('editbar').classList.add('hidden');
  $('edit').setAttribute('aria-pressed', 'false');
  for (const node of document.querySelectorAll('.tile, .w-card, .bm-group')) node.removeAttribute('tabindex');
  if (save) {
    try { await api('/api/admin/layout', { method: 'POST', body }); toast(t('Layout saved')); }
    catch (e) { toast(e.message, true); }
  }
  forgetWidgets();
  await Promise.all([reload(), loadWidgets()]);
  renderPages();
}

// In edit mode a click on a tile or link must never open it, even a press that didn't become a drag.
document.addEventListener('click', (e) => {
  if (!st.editing) return;
  const link = e.target.closest('a');
  if (link && !e.target.closest('.tile-hide')) { e.preventDefault(); e.stopPropagation(); }
}, true);

$('edit').addEventListener('click', () => (st.editing ? stopEditing(true) : startEditing()));
$('edit-done').addEventListener('click', () => stopEditing(true));
$('edit-cancel').addEventListener('click', () => stopEditing(false));
