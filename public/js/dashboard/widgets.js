// Widgets on the current page, and the badges widgets put on app tiles.
import { renderWidgets } from '../widgets/host.js';
import { badgeText } from '../widgets/format.js';
import { api, el } from '../common.js';
import { $, st } from './state.js';
import { currentPage, pageOf, pages } from './pages.js';
import { q } from './search.js';
import { renderLive } from './live.js';

let badges = {};
let widgetsJson = '';
let widgetsPoll = 0;
let loadingWidgets = false;
let retries = 0;

export function applyBadges() {
  for (const node of document.querySelectorAll('.tile')) {
    const text = badgeText(badges[node.dataset.appid]);
    let b = node.querySelector('.tile-badge');
    if (!text) { b?.remove(); continue; }
    if (!b) { b = el('span', 'tile-badge'); node.querySelector('.tile-icon')?.append(b); }
    if (b.textContent !== text) b.textContent = text;
  }
}

export function fillGroupPickers() {
  const list = pages();
  for (const sel of document.querySelectorAll('.group-page')) {
    const section = sel.closest('.group');
    sel.replaceChildren(...list.map((p) => { const o = el('option', null, p.name); o.value = p.id; return o; }));
    sel.value = section.dataset.page;
    sel.disabled = list.length < 2;
  }
}

function effectiveWidgets() {
  if (!st.editing) return st.widgetList;
  const { widgetOrder, widgetPages } = st.editState;
  const pos = new Map(widgetOrder.map((id, i) => [id, i]));
  return st.widgetList.map((w) => (Object.hasOwn(widgetPages, w.id) ? { ...w, page: widgetPages[w.id] } : w))
    .sort((a, b) => (pos.get(a.id) ?? 1e6) - (pos.get(b.id) ?? 1e6));
}

// Folds the visible page's widget order into the overall order, leaving other pages' widgets in place.
export function syncWidgetOrder() {
  const order = st.editState.widgetOrder;
  const visible = [...$('widgets').querySelectorAll('.w-card')].map((c) => c.dataset.id);
  const slots = visible.map((id) => order.indexOf(id)).filter((i) => i >= 0).sort((a, b) => a - b);
  slots.forEach((slot, i) => { order[slot] = visible[i]; });
}

export function renderWidgetsForPage(term = q.value.trim()) {
  const section = $('widgets');
  const page = currentPage();
  const list = term ? [] : effectiveWidgets().filter((w) => !page || pageOf(w.page) === page);
  const key = JSON.stringify([page, !!term, !!st.data?.admin, list]);
  if (key === st.shownWidgetsKey) return;
  // Don't re-render a notes card someone is typing in.
  const focused = document.activeElement?.closest?.('.w-card');
  if (focused && section.contains(focused) && list.some((w) => w.id === focused.dataset.id && w.local)) return;
  st.shownWidgetsKey = key;
  renderWidgets(section, list, { canEdit: !!st.data?.admin });
}

export async function loadWidgets() {
  if (loadingWidgets) return;
  loadingWidgets = true;
  try {
    const next = await api('/api/widgets');
    badges = next.badges || {};
    applyBadges();
    const json = JSON.stringify(next.widgets);
    if (json !== widgetsJson) { widgetsJson = json; st.widgetList = next.widgets; renderWidgetsForPage(); renderLive(); document.dispatchEvent(new Event('hf:data')); }
    // First read after idle returns data: null while the server fetches. Look again soon instead of waiting 15 s.
    const pending = next.widgets.some((w) => w.data == null && !w.error);
    clearTimeout(widgetsPoll);
    if (pending && retries < 3) { retries++; widgetsPoll = setTimeout(loadWidgets, 2000); } else if (!pending) retries = 0;
  } catch { /* widgets are optional; the dashboard notice covers outages */ }
  finally { loadingWidgets = false; }
}

// The next load renders the widgets again, even when nothing changed.
export function forgetWidgets() { widgetsJson = ''; st.shownWidgetsKey = ''; }
export function resetRetries() { retries = 0; }

window.addEventListener('homefrost:widgets-changed', () => { widgetsJson = ''; loadWidgets(); });
