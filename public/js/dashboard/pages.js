// Pages and the navbar: which page is shown, which page things are on, switching pages.
import { api, el, toast } from '../common.js';
import { pageIcon } from '../page-icons.js';
import { $, st } from './state.js';
import { showPage } from './view.js';
import { fillGroupPickers, syncWidgetOrder } from './widgets.js';
import { t } from '../i18n.js';

export const pages = () => st.data?.settings?.pages || [];

export function currentPage() {
  const list = pages();
  if (!list.length) return '';
  const want = decodeURIComponent(location.hash.slice(1));
  return list.some((p) => p.id === want) ? want : list[0].id;
}
// Which page a group, widget or bookmark group is on: its own choice if that page exists, else the first page.
export function pageOfGroup(group) {
  const list = pages();
  const g = group.toLowerCase();
  return (list.find((p) => p.groups.some((x) => x.toLowerCase() === g)) || list[0])?.id || '';
}
export function pageOf(id) {
  const list = pages();
  return list.some((p) => p.id === id) ? id : list[0]?.id || '';
}

export const pageName = (id) => pages().find((p) => p.id === id)?.name || t('this page');

function go2(id) { if (id !== currentPage()) location.hash = encodeURIComponent(id); }

export function renderPages() {
  const nav = $('pages');
  const list = pages();
  const pos = st.data?.settings?.navPosition || 'bottom';
  document.documentElement.dataset.nav = pos;
  const show = list.length > 1 || (st.editing && st.data?.admin);
  nav.classList.toggle('hidden', !show);
  document.documentElement.classList.toggle('has-nav', !!show);
  if (!show) { nav.replaceChildren(); return; }
  const cur = currentPage();
  const shown = list.length ? list : [{ id: '', name: t('Home'), icon: 'home' }];
  const items = shown.map((p, i) => {
    const a = el('a', 'page-tab');
    a.href = `#${encodeURIComponent(p.id)}`;
    a.append(pageIcon(p.icon), el('span', 'page-label', p.name));
    a.title = i < 9 ? `${p.name} (Alt+${i + 1})` : p.name;
    if (p.id === cur || (!p.id && !cur)) a.setAttribute('aria-current', 'page');
    if (st.editing && p.id) a.dataset.dropTarget = p.id;
    return a;
  });
  if (st.editing) {
    const add = el('button', 'page-tab page-add');
    add.type = 'button';
    add.title = t('Add a page');
    add.setAttribute('aria-label', t('Add a page'));
    add.append(pageIcon('plus'), el('span', 'page-label', t('Add')));
    add.addEventListener('click', () => addPageInline(add));
    items.push(add);
  }
  nav.replaceChildren(...items);
}

// Adding a page while editing: an inline name field in the navbar, saved at once.
function addPageInline(btn) {
  const input = el('input', 'page-new');
  input.placeholder = t('Page name');
  input.maxLength = 40;
  input.setAttribute('aria-label', t('New page name'));
  btn.replaceWith(input);
  input.focus();
  let done = false;
  const finish = async (save) => {
    if (done) return;
    done = true;
    const name = input.value.trim();
    if (!save || !name) { renderPages(); return; }
    const current = pages().map((p) => ({ id: p.id, name: p.name, icon: p.icon, groups: p.groups }));
    const next = current.length ? [...current, { name }] : [{ name: t('Home'), groups: [] }, { name }];
    try {
      const r = await api('/api/admin/settings', { method: 'PUT', body: { pages: next } });
      st.data.settings.pages = r.settings.pages;
      const added = r.settings.pages[r.settings.pages.length - 1];
      // existing things stay where they were: on the (new) first page
      for (const node of document.querySelectorAll('[data-page]')) if (!node.dataset.page) node.dataset.page = r.settings.pages[0].id;
      fillGroupPickers();
      renderPages();
      toast(t('Added {page}. Drop widgets and bookmarks on its tab, or pick it next to a group\'s name.', { page: added.name }));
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
  if (st.editing) syncWidgetOrder();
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
  if (e.pointerType !== 'touch' || st.editing || pages().length < 2 || e.target.closest('input, textarea, .w-body, .suggest')) { swipe = null; return; }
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
