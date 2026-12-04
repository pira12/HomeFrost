// The assistant chat: a panel on the side of the dashboard that answers questions about the homelab.
// The server does the work (lib/assistant.js); this streams its answer in, shows which things it looked at, and keeps
// the conversation for this tab only (sessionStorage), so a reload keeps it and closing the tab forgets it.
import { el, api, toast } from '../common.js';
import { $, st } from './state.js';
import { t, lang } from '../i18n.js';

const KEY = 'hf-assistant';
const MAX_KEEP = 40;
let panel = null;
let log = null;
let input = null;
let sendBtn = null;
let busy = null; // AbortController of the answer being written
let messages = load();

function load() {
  try {
    const v = JSON.parse(sessionStorage.getItem(KEY) || '[]');
    if (!Array.isArray(v)) return [];
    // a change still waiting when the page was left can't be approved any more: the server stopped waiting
    for (const m of v) for (const a of m?.actions || []) if (a.state === 'pending') a.state = 'expired';
    return v.filter((m) => m && typeof m.content === 'string');
  }
  catch { return []; }
}
function save() { try { sessionStorage.setItem(KEY, JSON.stringify(messages.slice(-MAX_KEEP))); } catch { /* private mode */ } }

// ---- a little Markdown, built as DOM (never innerHTML): paragraphs, lists, **bold**, _italic_, `code`, links ----
function inline(text) {
  const out = document.createDocumentFragment();
  const re = /(\*\*([^*]+)\*\*|`([^`]+)`|\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)|(?<![\w*])_([^_]+)_(?!\w)|(?<![\w*])\*([^*]+)\*(?!\w))/g;
  let at = 0;
  for (const m of text.matchAll(re)) {
    if (m.index > at) out.append(text.slice(at, m.index));
    if (m[2]) out.append(el('strong', null, m[2]));
    else if (m[3]) out.append(el('code', null, m[3]));
    else if (m[4]) { const a = el('a', null, m[4]); a.href = m[5]; a.target = '_blank'; a.rel = 'noopener noreferrer'; out.append(a); }
    else out.append(el('em', null, m[6] || m[7]));
    at = m.index + m[0].length;
  }
  if (at < text.length) out.append(text.slice(at));
  return out;
}
export function markdown(text) {
  const box = document.createDocumentFragment();
  let list = null;
  let para = [];
  const flushPara = () => { if (para.length) { const p = el('p'); para.forEach((l, i) => { if (i) p.append(el('br')); p.append(inline(l)); }); box.append(p); para = []; } };
  for (const raw of String(text).split('\n')) {
    const line = raw.trimEnd();
    const item = /^\s*(?:[-*•]|\d+[.)])\s+(.*)$/.exec(line);
    if (item) {
      flushPara();
      const ordered = /^\s*\d/.test(line);
      if (!list || (list.tagName === 'OL') !== ordered) { list = el(ordered ? 'ol' : 'ul'); box.append(list); }
      const li = el('li'); li.append(inline(item[1])); list.append(li);
      continue;
    }
    list = null;
    if (!line.trim()) { flushPara(); continue; }
    const head = /^#{1,6}\s+(.*)$/.exec(line);
    if (head) { flushPara(); const s = el('p', 'chat-head'); s.append(inline(head[1])); box.append(s); continue; }
    para.push(line);
  }
  flushPara();
  return box;
}

// ---- approval cards: a change the assistant wants to make, shown in HomeFrost's words, run only after Approve ----
const stateText = (s) => ({ approved: t('Approved'), declined: t('Declined'), expired: t('Not approved in time'), done: t('Done'), failed: t('Failed') })[s] || s;

function actionCard(a) {
  const card = el('div', `chat-action is-${a.state}`);
  card.dataset.id = a.id;
  const head = el('div', 'chat-action-head');
  head.append(el('span', 'chat-action-icon', '✦'), el('strong', 'chat-action-title', a.title));
  card.append(head);
  if (a.detail) card.append(el('div', 'chat-action-detail', a.detail));
  if (a.state === 'pending') {
    const row = el('div', 'chat-action-buttons');
    const yes = el('button', 'btn small', t('Approve'));
    const no = el('button', 'btn ghost small', t('Decline'));
    yes.type = 'button'; no.type = 'button';
    const decide = async (approve) => {
      yes.disabled = true; no.disabled = true;
      try { await api('/api/assistant/confirm', { method: 'POST', body: { id: a.id, approve } }); }
      catch (e) { yes.disabled = false; no.disabled = false; toast(e.message, true); }
    };
    yes.addEventListener('click', () => decide(true));
    no.addEventListener('click', () => decide(false));
    row.append(yes, no);
    card.append(row);
  } else {
    const line = el('div', 'chat-action-state', stateText(a.state));
    if (a.message) line.append(el('span', 'chat-action-msg', ` · ${a.message}`));
    card.append(line);
  }
  return card;
}

// ---- drawing ----
function bubble(m) {
  const b = el('div', `chat-msg ${m.role === 'user' ? 'me' : 'bot'}${m.error ? ' error' : ''}`);
  if (m.tools?.length) {
    const used = el('div', 'chat-tools');
    for (const label of [...new Set(m.tools)]) used.append(el('span', 'chat-tool', t(label)));
    b.append(used);
  }
  const body = el('div', 'chat-text');
  if (m.role === 'user') body.textContent = m.content; else body.append(markdown(m.content));
  // a change comes before the words about it
  if (m.actions?.length) { const box = el('div', 'chat-actions'); box.append(...m.actions.map(actionCard)); b.append(box); }
  b.append(body);
  return b;
}

function suggestions() {
  const box = el('div', 'chat-intro');
  box.append(el('p', 'chat-hello', t('Ask about your apps and services. I can look, not change anything.')));
  const chips = el('div', 'chat-chips');
  for (const q of [t('Is anything down?'), t('What is downloading right now?'), t('How is the server doing?')]) {
    const c = el('button', 'chat-chip', q);
    c.type = 'button';
    c.addEventListener('click', () => ask(q));
    chips.append(c);
  }
  box.append(chips);
  return box;
}

function draw() {
  log.replaceChildren(...(messages.length ? messages.map(bubble) : [suggestions()]));
  log.scrollTop = log.scrollHeight;
}

function setBusy(on) {
  sendBtn.textContent = on ? t('Stop') : t('Send');
  sendBtn.classList.toggle('stop', on);
  panel.classList.toggle('thinking', on);
}

// ---- asking ----
async function ask(question) {
  const q = String(question || '').trim();
  if (!q || busy) return;
  input.value = '';
  grow();
  messages.push({ role: 'user', content: q });
  const reply = { role: 'assistant', content: '', tools: [], actions: [] };
  messages.push(reply);
  draw();
  const node = log.lastChild;
  const text = node.querySelector('.chat-text');
  const dots = el('span', 'chat-dots', '•••');
  text.append(dots);
  busy = new AbortController();
  setBusy(true);
  // earlier changes go along as a line of text, so the model knows what was done or declined
  const said = (m) => [m.content, ...(m.actions || []).map((a) => `[${a.title}: ${stateText(a.state)}${a.message ? ` (${a.message})` : ''}]`)].filter(Boolean).join('\n');
  const history = messages.slice(0, -1).filter((m) => !m.error).map((m) => ({ role: m.role, content: said(m) })).slice(-20);
  let paint = 0;
  const repaint = () => {
    cancelAnimationFrame(paint);
    paint = requestAnimationFrame(() => {
      text.replaceChildren(markdown(reply.content));
      if (!reply.done) text.append(dots);
      const cards = node.querySelector('.chat-actions');
      if (reply.actions.length) {
        const box = el('div', 'chat-actions');
        box.append(...reply.actions.map(actionCard));
        if (cards) cards.replaceWith(box); else text.before(box);
      }
      const tools = node.querySelector('.chat-tools');
      if (reply.tools.length) {
        const used = el('div', 'chat-tools');
        for (const label of [...new Set(reply.tools)]) used.append(el('span', 'chat-tool', t(label)));
        if (tools) tools.replaceWith(used); else node.prepend(used);
      }
      log.scrollTop = log.scrollHeight;
    });
  };
  try {
    const res = await fetch('/api/assistant', {
      method: 'POST', credentials: 'same-origin', signal: busy.signal,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ messages: history, language: lang }),
    });
    if (!res.ok) {
      let msg = '';
      try { msg = (await res.json()).error; } catch { /* no body */ }
      throw new Error(msg || t('The assistant could not answer'));
    }
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let held = '';
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      held += decoder.decode(value, { stream: true });
      const lines = held.split('\n');
      held = lines.pop();
      for (const line of lines) {
        if (!line.trim()) continue;
        let ev;
        try { ev = JSON.parse(line); } catch { continue; }
        if (ev.t === 'text') reply.content += ev.v;
        else if (ev.t === 'tool') reply.tools.push(ev.label);
        else if (ev.t === 'confirm') reply.actions.push({ id: ev.id, title: ev.title, detail: ev.detail, state: 'pending' });
        else if (ev.t === 'decided') { const a = reply.actions.find((x) => x.id === ev.id); if (a) a.state = ev.ok ? 'approved' : a.state === 'pending' ? 'declined' : a.state; }
        else if (ev.t === 'outcome') { const a = reply.actions.find((x) => x.id === ev.id); if (a) { a.state = ev.ok ? 'done' : 'failed'; a.message = ev.message; } }
        else if (ev.t === 'error') throw new Error(ev.message);
      }
      repaint();
    }
    reply.content = reply.content.trim() || (reply.actions.length ? '' : t('The assistant gave no answer.'));
  } catch (e) {
    if (e.name === 'AbortError') reply.content = `${reply.content.trim()}${reply.content.trim() ? '\n\n' : ''}_${t('Stopped.')}_`;
    else { reply.content = e.message || t('The assistant could not answer'); reply.error = true; }
  } finally {
    reply.done = true;
    busy = null;
    setBusy(false);
    cancelAnimationFrame(paint);
    save();
    draw();
    input.focus();
  }
}

// ---- the panel ----
function grow() { input.style.height = 'auto'; input.style.height = `${Math.min(input.scrollHeight, 160)}px`; }

function build() {
  panel = el('aside', 'chat glass hidden');
  panel.id = 'chat';
  panel.setAttribute('aria-label', t('Assistant'));
  const head = el('div', 'chat-top');
  head.append(el('h2', 'chat-title', t('Assistant')));
  const clear = el('button', 'btn ghost small', t('New chat'));
  clear.type = 'button';
  clear.addEventListener('click', () => { if (busy) busy.abort(); messages = []; save(); draw(); input.focus(); });
  const close = el('button', 'chat-close', '×');
  close.type = 'button';
  close.title = t('Close');
  close.setAttribute('aria-label', t('Close'));
  close.addEventListener('click', () => toggle(false));
  head.append(clear, close);
  log = el('div', 'chat-log');
  log.setAttribute('aria-live', 'polite');
  const form = el('form', 'chat-form');
  input = el('textarea', 'chat-input');
  input.rows = 1;
  input.placeholder = t('Ask anything about your homelab');
  input.setAttribute('aria-label', t('Ask anything about your homelab'));
  input.addEventListener('input', grow);
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); form.requestSubmit(); }
    if (e.key === 'Escape') toggle(false);
  });
  sendBtn = el('button', 'btn chat-send', t('Send'));
  sendBtn.type = 'submit';
  form.append(input, sendBtn);
  // Enter sends; while an answer is being written it waits, and only the Stop button stops it
  form.addEventListener('submit', (e) => { e.preventDefault(); if (!busy) ask(input.value); });
  sendBtn.addEventListener('click', (e) => { if (busy) { e.preventDefault(); busy.abort(); } });
  panel.append(head, log, form);
  document.body.append(panel);
  draw();
}

/** Opens or closes the chat; `question` (from the command palette) is asked straight away. */
export function toggle(open, question) {
  if (!panel) build();
  const show = open ?? panel.classList.contains('hidden');
  panel.classList.toggle('hidden', !show);
  $('ask').setAttribute('aria-expanded', String(show));
  document.documentElement.classList.toggle('chat-open', show);
  if (show) {
    if (question) ask(question);
    setTimeout(() => input.focus(), 0);
  } else $('ask').focus();
}

export const available = () => !!st.data?.assistant;

$('ask').addEventListener('click', () => toggle());
