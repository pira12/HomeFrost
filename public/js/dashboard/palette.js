// The command palette: Ctrl+K (⌘K on a Mac) finds apps, bookmarks, pages and things to do, from the keyboard.
// `/` still focuses the search bar; the palette is for jumping somewhere or doing something without the mouse.
import { api, el, iconEl, resolveUrl } from '../common.js';
import { $, st } from './state.js';
import { pages } from './pages.js';
import { t } from '../i18n.js';
import { available as assistantOn, toggle as openAssistant } from './assistant.js';

let box = null;
let input = null;
let list = null;
let items = [];
let index = 0;
let opener = null;
let found = { term: '', services: [] };   // what the services said for the last term asked
let asked = '';
let timer = 0;
let seq = 0;
let moved = false;   // the user picked a row (arrows or pointer): keep it picked when service results come in

// Ranks how well `term` matches `text`: whole-word starts beat substrings, which beat letters in order.
export function score(text, term) {
  const s = String(text).toLowerCase();
  const q = term.trim().toLowerCase();
  if (!q) return 1;
  if (s.startsWith(q)) return 100 - Math.min(s.length - q.length, 50) / 100;
  const word = s.indexOf(` ${q}`);
  if (word >= 0) return 80 - word / 100;
  const at = s.indexOf(q);
  if (at >= 0) return 60 - at / 100;
  let i = 0;
  let gaps = 0;
  for (const c of s) {
    if (c === q[i]) i++; else if (i > 0) gaps++;
    if (i === q.length) return Math.max(1, 30 - gaps);
  }
  return 0;
}

function open(url) {
  if (!url) return;
  if (st.data?.settings?.openInNewTab) window.open(url, '_blank', 'noopener,noreferrer'); else location.href = url;
}

function entries() {
  const d = st.data;
  if (!d) return [];
  const host = d.settings.publicHost;
  const out = [];
  const pageList = pages();
  if (pageList.length > 1) {
    for (const p of pageList) out.push({ kind: t('Page'), title: p.name, run: () => { location.hash = encodeURIComponent(p.id); } });
  }
  for (const a of d.apps || []) {
    const url = resolveUrl(a.url, host);
    if (url) out.push({ kind: a.group || t('App'), title: a.title, sub: a.description || '', app: a, run: () => open(url) });
  }
  for (const g of d.bookmarks || []) {
    for (const b of g.links || []) if (b.url) out.push({ kind: g.name, title: b.title || b.url, sub: b.url, run: () => open(b.url) });
  }
  if (assistantOn()) out.push({ kind: t('Action'), title: t('Ask the assistant'), sub: t('Questions about your apps and services'), run: () => openAssistant(true) });
  out.push({ kind: t('Action'), title: t('Wall display'), sub: t('A full-screen page for a tablet or a spare monitor'), run: () => { location.href = '/wall'; } });
  if (d.admin) {
    out.push({ kind: t('Action'), title: t('Edit layout'), run: () => $('edit').click() });
    out.push({ kind: t('Action'), title: t('Add a widget'), run: () => { location.href = '/admin#widgets'; } });
    out.push({ kind: t('Action'), title: t('Change the look'), sub: t('Theme, wallpaper, fonts'), run: () => { location.href = '/admin#look'; } });
    out.push({ kind: t('Action'), title: t('Settings'), run: () => { location.href = '/admin'; } });
    out.push({ kind: t('Action'), title: t('Sign out'), run: async () => { try { await api('/api/logout', { method: 'POST' }); } finally { location.reload(); } } });
  } else {
    out.push({ kind: t('Action'), title: t('Sign in'), run: () => { location.href = '/admin?next=/'; } });
  }
  out.push({ kind: t('Action'), title: t('Reload'), run: () => location.reload() });
  return out;
}

// Asks the services (Jellyfin, Sonarr, Paperless, …) a moment after typing stops; older answers are dropped.
function searchServices(term) {
  clearTimeout(timer);
  const q = term.trim();
  if (!st.data?.serviceSearch || q.length < 2) { asked = ''; return; }
  if (q === asked) return;
  timer = setTimeout(async () => {
    const mine = ++seq;
    asked = q;
    try {
      const r = await api(`/api/search/services?q=${encodeURIComponent(q)}`);
      if (mine !== seq || !box || box.classList.contains('hidden')) return;
      found = { term: q, services: Array.isArray(r?.services) ? r.services : [] };
      draw();
    } catch { if (mine === seq) asked = ''; }
  }, 250);
}

// A poster or cover from the service (through HomeFrost's image route); the service's icon if it doesn't load.
function poster(token, app) {
  const img = new Image();
  img.alt = '';
  img.decoding = 'async';
  img.className = 'pal-icon pal-poster';
  img.src = `/api/widget-image/${encodeURIComponent(token)}`;
  img.addEventListener('error', () => { const ic = iconEl(app, true); ic.classList.add('pal-icon'); img.replaceWith(ic); }, { once: true });
  return img;
}

function serviceItems(term) {
  if (!term || found.term !== term) return [];
  const out = [];
  for (const svc of found.services) {
    const icon = { title: svc.title, icon: svc.icon };
    if (svc.error) { out.push({ kind: svc.title, title: t('Couldn’t search {service}', { service: svc.title }), sub: svc.error, app: icon, muted: true, run: () => {} }); continue; }
    for (const r of svc.results || []) out.push({ kind: svc.title, title: r.title, sub: r.subtitle, app: icon, poster: r.image, run: () => open(r.url) });
  }
  return out;
}

function draw() {
  const term = input.value;
  const keep = moved && items[index] && `${items[index].kind}\n${items[index].title}`;
  const ranked = entries().map((e) => ({ e, s: Math.max(score(e.title, term), score(e.kind, term) * 0.5, score(e.sub || '', term) * 0.4) }))
    .filter((x) => x.s > 0);
  if (term.trim()) ranked.sort((a, b) => b.s - a.s);
  items = [...ranked.slice(0, 50).map((x) => x.e), ...serviceItems(term.trim())];
  const engine = st.data?.settings?.search;
  if (term.trim() && engine?.url && engine.engine !== 'off') {
    items.push({ kind: t('Web'), title: t('Search {engine} for “{term}”', { engine: engine.name, term: term.trim() }), run: () => open(engine.url.replace('%s', encodeURIComponent(term.trim()))) });
  }
  if (term.trim() && assistantOn()) {
    items.push({ kind: t('Assistant'), title: t('Ask “{question}”', { question: term.trim() }), run: () => openAssistant(true, term.trim()) });
  }
  const again = keep ? items.findIndex((it) => `${it.kind}\n${it.title}` === keep) : -1;
  index = again >= 0 ? again : Math.min(index, Math.max(0, items.length - 1));
  list.replaceChildren(...items.map((it, i) => {
    const li = el('li', `pal-item${it.muted ? ' pal-muted' : ''}`);
    li.id = `pal-${i}`;
    li.setAttribute('role', 'option');
    li.setAttribute('aria-selected', String(i === index));
    if (it.poster) li.append(poster(it.poster, it.app));
    else if (it.app) { const ic = iconEl(it.app, true); ic.classList.add('pal-icon'); li.append(ic); } else li.append(el('span', 'pal-icon pal-glyph', it.kind === t('Page') ? '▤' : it.kind === t('Web') ? '⌕' : '›'));
    const main = el('span', 'pal-main');
    main.append(el('span', 'pal-title', it.title));
    if (it.sub) main.append(el('span', 'pal-sub', it.sub));
    li.append(main, el('span', 'pal-kind', it.kind));
    li.addEventListener('pointerdown', (e) => { e.preventDefault(); choose(i); });
    li.addEventListener('pointermove', () => { if (index !== i) select(i); });
    return li;
  }));
  if (!items.length) list.append(el('li', 'pal-empty', t('Nothing matches')));
  input.setAttribute('aria-activedescendant', items.length ? `pal-${index}` : '');
}

function select(i) {
  index = i;
  moved = true;
  [...list.children].forEach((li, j) => li.setAttribute('aria-selected', String(j === i)));
  input.setAttribute('aria-activedescendant', `pal-${i}`);
  list.children[i]?.scrollIntoView({ block: 'nearest' });
}

function choose(i) {
  const it = items[i];
  close();
  it?.run();
}

function build() {
  box = el('div', 'palette hidden');
  box.setAttribute('role', 'dialog');
  box.setAttribute('aria-modal', 'true');
  box.setAttribute('aria-label', t('Command palette'));
  const panel = el('div', 'pal-panel glass');
  input = el('input', 'pal-input');
  input.type = 'text';
  input.autocomplete = 'off';
  input.spellcheck = false;
  input.placeholder = st.data?.serviceSearch ? t('Jump to an app, or search your services…') : t('Jump to an app, a page or an action…');
  input.setAttribute('role', 'combobox');
  input.setAttribute('aria-expanded', 'true');
  input.setAttribute('aria-controls', 'pal-list');
  list = el('ul', 'pal-list');
  list.id = 'pal-list';
  list.setAttribute('role', 'listbox');
  const hint = el('div', 'pal-hint', t('↑↓ to move · Enter to open · Esc to close'));
  panel.append(input, list, hint);
  box.append(panel);
  box.addEventListener('pointerdown', (e) => { if (e.target === box) close(); });
  input.addEventListener('input', () => { index = 0; moved = false; items = []; draw(); searchServices(input.value); });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); if (items.length) select((index + 1) % items.length); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); if (items.length) select((index - 1 + items.length) % items.length); }
    else if (e.key === 'Enter') { e.preventDefault(); choose(index); }
    else if (e.key === 'Escape') { e.preventDefault(); close(); }
    else if (e.key === 'Tab') e.preventDefault(); // keep focus in the dialog
  });
  document.body.append(box);
}

export function openPalette() {
  if (!st.data || st.editing) return;
  if (!box) build();
  opener = document.activeElement;
  input.value = '';
  index = 0;
  moved = false;
  draw();
  box.classList.remove('hidden');
  document.documentElement.classList.add('pal-open');
  input.focus();
}

export function close() {
  if (!box || box.classList.contains('hidden')) return;
  box.classList.add('hidden');
  document.documentElement.classList.remove('pal-open');
  if (opener && document.contains(opener)) opener.focus?.();
}

document.addEventListener('keydown', (e) => {
  if ((e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'k') {
    e.preventDefault();
    if (box && !box.classList.contains('hidden')) close(); else openPalette();
  }
});
