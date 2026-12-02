// The search bar: filtering as you type, opening the first match or an address, web search and suggestions.
import { api, el } from '../common.js';
import { $, st } from './state.js';
import { showPage } from './view.js';

export const q = $('q');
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

export function looksLikeUrl(s) {
  const t = s.trim();
  if (/\s/.test(t)) return false;
  return /^https?:\/\/\S+$/i.test(t) || /^(localhost|\d{1,3}(\.\d{1,3}){3}|[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,})(:\d+)?(\/\S*)?$/i.test(t);
}
function urlFor(s) { return /^https?:\/\//i.test(s) ? s : `http${/^(localhost|\d)/.test(s) ? '' : 's'}://${s}`; }
function webSearchUrl(s) {
  const e = st.data?.settings?.search;
  return e && e.url ? e.url.replace('%s', encodeURIComponent(s)) : '';
}
function go(url) {
  if (!url) return;
  if (st.data?.settings?.openInNewTab) window.open(url, '_blank', 'noopener,noreferrer'); else location.href = url;
}

export function closeSuggest() {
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
  if (!st.data?.settings?.search?.suggestions || term.length < 2 || looksLikeUrl(term) || firstMatch()) { closeSuggest(); return; }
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
// `/` or Ctrl+K focuses the search; so does any letter typed while nothing else has focus.
document.addEventListener('keydown', (e) => {
  if (st.editing) return;
  const a = document.activeElement;
  if (a === q || e.metaKey || e.ctrlKey || e.altKey || (a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)) || a?.isContentEditable) {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); q.focus(); }
    return;
  }
  if (e.key === '/') { e.preventDefault(); q.focus(); }
  else if (e.key.length === 1 && /\S/.test(e.key)) q.focus();
});
