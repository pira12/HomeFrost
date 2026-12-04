// Widget host: builds the glass card for each widget, loads its renderer and keeps it up to date.
//
// Renderer contract (full version at the top of kit.js):
//   /js/widgets/<type>.js  ->  export function render(el, data, { size, view, title, id, canEdit }) { ... }
//   (`canEdit` is true when an admin is signed in; only local widgets such as notes use it)
//   - uses kit.js only, never innerHTML with data, may return a cleanup function
//   - throwing (or a missing module) shows "This widget could not be shown" for that card only
//
// Card DOM: .w-card.glass[data-id][data-size] > .w-head (icon, title) + .w-body (renderer output) + .w-foot (status line)
import { el, iconEl, timeOptions } from '../common.js';
import { empty, skeleton, fmt } from './kit.js';
import { makeLoader } from './loader.js';
import { t } from '../i18n.js';

const loadRenderer = makeLoader((type) => import(`/js/widgets/${type}.js`));

function cleanup(card) {
  const fn = card._cleanup;
  card._cleanup = null;
  if (typeof fn === 'function') { try { fn(); } catch { /* ignore */ } }
}

function ensureParts(card) {
  if (card._body) return;
  card._head = el('div', 'w-head');
  card._body = el('div', 'w-body');
  card._foot = el('div', 'w-foot hidden');
  card.append(card._head, card._body, card._foot);
}

function renderHead(card, widget) {
  const sig = `${widget.title}|${widget.icon || ''}`;
  if (card._headSig === sig) return;
  card._headSig = sig;
  const head = card._head;
  head.replaceChildren();
  head.append(iconEl({ title: widget.title, icon: widget.icon }, true), el('h3', 'w-title', widget.title));
}

function renderFoot(card, widget) {
  const foot = card._foot;
  const when = widget.updatedAt ? t('updated {time}', { time: fmt.relTime(widget.updatedAt) }) : '';
  let msg = '';
  if (widget.error) msg = t('Can\'t reach {widget}', { widget: widget.title }) + (when ? ` · ${when}` : '');
  else if (widget.stale) msg = t('Out of date') + (when ? ` · ${when}` : '');
  foot.textContent = msg;
  foot.title = widget.error || '';
  foot.classList.toggle('hidden', !msg);
  card.classList.toggle('is-error', !!widget.error);
  card.classList.toggle('is-stale', !!widget.stale && !widget.error);
}

/** Run the renderer's cleanup and invalidate pending renders, for a card that is being thrown away. */
export function unmountWidget(card) {
  if (!card) return;
  card._token = (card._token || 0) + 1;
  cleanup(card);
}

/** Fill `card` for `widget`. Safe to call repeatedly; the body only re-renders when the widget JSON changed. */
export async function mountWidget(card, widget, { canEdit = false } = {}) {
  card.classList.add('w-card', 'glass');
  card.dataset.id = widget.id;
  card.dataset.size = widget.size || 'small';
  card.dataset.type = widget.type;
  ensureParts(card);
  renderHead(card, widget);
  renderFoot(card, widget);

  const json = JSON.stringify([widget.data, widget.error, widget.size, widget.view, widget.title, widget.type, widget.renderer, canEdit, timeOptions()]);
  if (card._json === json) return;
  card._json = json;
  const token = (card._token = (card._token || 0) + 1);
  const body = card._body;
  cleanup(card);
  body.replaceChildren();
  card.classList.remove('is-loading');

  if (widget.data == null) {
    if (widget.error) body.append(empty(t('No data yet')));
    else { card.classList.add('is-loading'); body.append(skeleton(3)); }
    return;
  }
  try {
    const mod = await loadRenderer(widget.renderer || widget.type);
    if (card._token !== token) return; // a newer render superseded this one
    if (!mod) throw new Error('no renderer');
    body.replaceChildren();
    const out = await mod.render(body, widget.data, { size: widget.size, view: widget.view, title: widget.title, id: widget.id, canEdit });
    if (card._token !== token) { if (typeof out === 'function') out(); return; }
    card._cleanup = typeof out === 'function' ? out : null;
  } catch {
    if (card._token !== token) return;
    cleanup(card);
    body.replaceChildren(empty(t('This widget could not be shown')));
  }
}

/** Keep `section` in sync with `widgets` (array from /api/widgets), keyed by widget id and in the given order. */
export function renderWidgets(section, widgets, opts = {}) {
  const existing = new Map([...section.children].map((c) => [c.dataset.id, c]));
  const ids = new Set(widgets.map((w) => w.id));
  for (const [id, card] of existing) {
    if (!ids.has(id)) { cleanup(card); card._token = (card._token || 0) + 1; card.remove(); existing.delete(id); }
  }
  widgets.forEach((w, i) => {
    let card = existing.get(w.id);
    if (!card) card = el('article');
    if (section.children[i] !== card) section.insertBefore(card, section.children[i] || null);
    mountWidget(card, w, opts);
  });
  section.classList.toggle('hidden', widgets.length === 0);
}
