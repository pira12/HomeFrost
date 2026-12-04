// What makes the chat's input box quicker to use:
//   /commands   "/status", "/downloads", "/pause pi-hole 10": a menu as soon as the box starts with "/"
//   @mentions   "@" then a few letters lists the apps and widgets on the dashboard, to name one exactly
//   voice       the microphone button dictates a question (the browser's speech recognition), and answers can be
//               read aloud (the browser's own voices, on the device)
import { el, iconEl } from '../common.js';
import { st } from './state.js';
import { t, lang } from '../i18n.js';

// ---- commands ----
// `prompt(args)` is the question sent for it; `local` ones are handled here; `args` shows what may follow.
export function commands() {
  const admin = !!st.data?.admin;
  return [
    { name: 'status', about: t('What is down, and how the server is doing'), prompt: () => t('Give me a short status: is anything down, and how is the server doing?') },
    { name: 'downloads', about: t('What is downloading right now'), prompt: () => t('What is downloading right now?') },
    { name: 'playing', about: t('What is playing right now'), prompt: () => t('What is playing right now?') },
    ...(admin ? [
      { name: 'pause', args: t('service [minutes]'), about: t('Pause a service; you approve it first'), prompt: pauseLike(true) },
      { name: 'resume', args: t('service'), about: t('Resume a paused service; you approve it first'), prompt: pauseLike(false) },
      { name: 'rule', args: t('when…'), about: t('Get a message when something happens; you approve it first'), prompt: (args) => (args ? t('Tell me when {what}', { what: args.replace(/^when\s+/i, '') }) : null) },
      { name: 'rules', about: t('The rules you have set up'), prompt: () => t('What rules do I have?') },
    ] : []),
    { name: 'new', about: t('Start a new chat'), local: 'new' },
    { name: 'help', about: t('What you can type here'), local: 'help' },
  ];
}

function pauseLike(pause) {
  return (args) => {
    const m = /^(.*?)(?:\s+(\d{1,4}))?\s*$/.exec(args);
    const what = m?.[1]?.trim();
    if (!what) return null;
    if (!pause) return t('Resume {what}', { what });
    return m[2] ? t('Pause {what} for {n} minutes', { what, n: Number(m[2]) }) : t('Pause {what}', { what });
  };
}

/** "/pause pihole 5" -> { command, args: 'pihole 5' }, or null when it isn't one of ours. */
export function parseCommand(text) {
  const m = /^\/([a-z]+)(?:\s+([\s\S]*))?$/i.exec(String(text).trim());
  if (!m) return null;
  const command = commands().find((c) => c.name === m[1].toLowerCase());
  return command ? { command, args: (m[2] || '').trim() } : null;
}

/** The help text, as Markdown. */
export function helpText() {
  const lines = commands().map((c) => `- \`/${c.name}${c.args ? ` ${c.args}` : ''}\`: ${c.about}`);
  return `${t('Commands:')}\n${lines.join('\n')}\n\n${t('Type @ and a few letters to name an app or a widget exactly.')}`;
}

// ---- things to mention: apps and widgets, by the name the dashboard shows ----
function mentionables() {
  const out = new Map();
  for (const a of st.data?.apps || []) if (a.title && !out.has(a.title.toLowerCase())) out.set(a.title.toLowerCase(), { name: a.title, kind: t('App'), app: a });
  for (const w of st.widgetList || []) {
    const name = w.title || w.typeName || '';
    if (name && !out.has(name.toLowerCase())) out.set(name.toLowerCase(), { name, kind: t('Widget'), app: { title: name, icon: w.icon || '' } });
  }
  return [...out.values()];
}

function rank(list, q, nameOf) {
  const s = q.toLowerCase();
  if (!s) return list;   // in their own order until there is something to match
  return list.map((x) => ({ x, n: nameOf(x).toLowerCase() }))
    .filter(({ n }) => n.includes(s))
    .sort((a, b) => (a.n.startsWith(s) ? 0 : 1) - (b.n.startsWith(s) ? 0 : 1) || a.n.localeCompare(b.n))
    .map(({ x }) => x);
}

// ---- the menu under (well, above) the input ----
/**
 * Watches the input for "/" at the start and "@" before the caret, and offers what fits. `run(command)` is called when
 * a command that needs nothing more is picked. Returns { open(), handleKey(e) -> true if the menu used the key }.
 */
export function attachMenu(input, { run }) {
  const menu = el('ul', 'chat-menu hidden');
  menu.id = 'chat-menu';
  menu.setAttribute('role', 'listbox');
  input.setAttribute('aria-controls', 'chat-menu');
  input.setAttribute('aria-autocomplete', 'list');
  input.after(menu);
  let items = [];
  let index = 0;

  const close = () => { menu.classList.add('hidden'); items = []; input.setAttribute('aria-expanded', 'false'); input.removeAttribute('aria-activedescendant'); };

  function show(list) {
    items = list.slice(0, 8);
    if (!items.length) { close(); return; }
    index = Math.min(index, items.length - 1);
    menu.replaceChildren(...items.map((it, i) => {
      const li = el('li', 'chat-menu-item');
      li.id = `chat-menu-${i}`;
      li.setAttribute('role', 'option');
      li.setAttribute('aria-selected', String(i === index));
      if (it.app) { const ic = iconEl(it.app, true); ic.classList.add('chat-menu-icon'); li.append(ic); } else li.append(el('span', 'chat-menu-icon chat-menu-slash', '/'));
      const main = el('span', 'chat-menu-main');
      main.append(el('span', 'chat-menu-title', it.label));
      if (it.about) main.append(el('span', 'chat-menu-about', it.about));
      li.append(main);
      if (it.kind) li.append(el('span', 'chat-menu-kind', it.kind));
      li.addEventListener('pointerdown', (e) => { e.preventDefault(); index = i; pick(); });
      return li;
    }));
    menu.classList.remove('hidden');
    input.setAttribute('aria-expanded', 'true');
    input.setAttribute('aria-activedescendant', `chat-menu-${index}`);
  }

  function update() {
    const v = input.value;
    const cmd = /^\/([a-z]*)$/i.exec(v);
    if (cmd) {
      show(rank(commands(), cmd[1], (c) => c.name).map((c) => ({ label: `/${c.name}${c.args ? ` ${c.args}` : ''}`, about: c.about, command: c })));
      return;
    }
    const before = v.slice(0, input.selectionStart ?? v.length);
    const at = /(^|\s)@([^\s@]{0,30})$/.exec(before);
    if (at) {
      show(rank(mentionables(), at[2], (m) => m.name).map((m) => ({ label: m.name, kind: m.kind, app: m.app, mention: m, from: before.length - at[2].length - 1 })));
      return;
    }
    close();
  }

  function pick() {
    const it = items[index];
    if (!it) return;
    if (it.command) {
      if (it.command.args) { input.value = `/${it.command.name} `; close(); input.focus(); input.dispatchEvent(new Event('input')); return; }
      close();
      run(it.command);
      return;
    }
    const caret = input.selectionStart ?? input.value.length;
    const text = `@${it.mention.name} `;
    input.value = input.value.slice(0, it.from) + text + input.value.slice(caret);
    const end = it.from + text.length;
    input.setSelectionRange(end, end);
    close();
    input.dispatchEvent(new Event('input'));
  }

  function move(step) {
    index = (index + step + items.length) % items.length;
    [...menu.children].forEach((li, i) => li.setAttribute('aria-selected', String(i === index)));
    input.setAttribute('aria-activedescendant', `chat-menu-${index}`);
  }

  input.addEventListener('input', () => { index = 0; update(); });
  input.addEventListener('click', update);
  input.addEventListener('blur', () => setTimeout(close, 100));

  return {
    get open() { return !menu.classList.contains('hidden'); },
    handleKey(e) {
      if (menu.classList.contains('hidden') || e.isComposing) return false;
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); move(e.key === 'ArrowDown' ? 1 : -1); return true; }
      if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); pick(); return true; }
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); return true; }
      return false;
    },
    close,
  };
}

// ---- voice ----
const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
export const canListen = () => !!Recognition && window.isSecureContext;
export const canSpeak = () => 'speechSynthesis' in window && typeof window.SpeechSynthesisUtterance === 'function';

/** A microphone button: press, speak, and the question is asked when you stop talking. Press again to stop. */
export function micButton(input, done) {
  const btn = el('button', 'chat-mic');
  btn.type = 'button';
  btn.title = t('Ask by voice');
  btn.setAttribute('aria-label', t('Ask by voice'));
  btn.setAttribute('aria-pressed', 'false');
  btn.append(micIcon());
  let rec = null;
  let heard = '';
  const stop = () => { btn.classList.remove('listening'); btn.setAttribute('aria-pressed', 'false'); rec = null; };
  btn.addEventListener('click', () => {
    if (rec) { rec.stop(); return; }
    rec = new Recognition();
    rec.lang = document.documentElement.lang || lang || 'en';
    rec.interimResults = true;
    rec.continuous = false;
    heard = '';
    const before = input.value;
    rec.onresult = (e) => {
      heard = [...e.results].map((r) => r[0].transcript).join('');
      input.value = `${before}${before && heard ? ' ' : ''}${heard}`;
      input.dispatchEvent(new Event('input'));
    };
    rec.onerror = (e) => { if (e.error !== 'aborted' && e.error !== 'no-speech') done(null, e.error === 'not-allowed' ? t('The browser did not allow the microphone') : t('Could not hear that')); };
    rec.onend = () => { const said = heard.trim(); stop(); if (said) done(input.value); };
    try { rec.start(); btn.classList.add('listening'); btn.setAttribute('aria-pressed', 'true'); } catch { stop(); }
  });
  return btn;
}

function micIcon() {
  const ns = 'http://www.w3.org/2000/svg';
  const s = document.createElementNS(ns, 'svg');
  s.setAttribute('viewBox', '0 0 24 24');
  s.setAttribute('aria-hidden', 'true');
  for (const d of ['M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3z', 'M5 11a7 7 0 0 0 14 0', 'M12 18v3']) {
    const p = document.createElementNS(ns, 'path');
    p.setAttribute('d', d);
    s.append(p);
  }
  return s;
}

/** Reads an answer aloud with the device's own voices. Markdown marks and links are left out. */
export function speak(markdownText) {
  if (!canSpeak()) return;
  const plain = String(markdownText)
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/[*_`#>]/g, '')
    .replace(/^\s*[-•]\s+/gm, '')
    .trim();
  if (!plain) return;
  window.speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(plain.slice(0, 3000));
  u.lang = document.documentElement.lang || lang || 'en';
  window.speechSynthesis.speak(u);
}

export function stopSpeaking() { if (canSpeak()) window.speechSynthesis.cancel(); }
