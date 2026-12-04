// Telegram: alerts and rule messages to a chat, and (when turned on) questions to the assistant from that chat.
//
// Alerts → Send to: Telegram takes a bot token (from @BotFather), a chat id, and the Bot API address (normally
// https://api.telegram.org; a self-hosted Bot API server works too). With "Answer questions in this chat" on,
// Butler long-polls getUpdates and answers messages from that one chat with the assistant, read-only: it can look
// things up but never pause, add or change anything, since nobody there can approve a change. Messages from any
// other chat are ignored.
import { createHttp, joinUrl } from './widgets/http.js';

export const DEFAULT_API = 'https://api.telegram.org';
export const CHAT_ID = /^(-?\d{1,20}|@[A-Za-z][A-Za-z0-9_]{4,31})$/;
const MAX_TEXT = 4000;            // Telegram allows 4096 characters per message
const POLL_SECONDS = 25;
const HISTORY = 10;               // messages remembered per chat
const FORGET_MS = 30 * 60_000;    // a chat quiet this long starts afresh
const PER_10_MIN = 30;            // questions per 10 minutes

/** Calls one Bot API method. Throws an Error with Telegram's own reason ("Bad Request: chat not found"). */
export async function telegramCall(cfg, method, body, { http = createHttp({ timeout: 10000, maxBytes: 1024 * 1024 }), timeout } = {}) {
  if (!cfg.token) throw new Error('Telegram needs the bot token from @BotFather');
  const url = joinUrl(cfg.url || DEFAULT_API, `/bot${cfg.token}/${method}`);
  const r = await http.request(url, { method: 'POST', body: body || {}, okStatus: [400, 401, 403, 404, 409, 429], sameOriginRedirects: true, ...(timeout ? { timeout } : {}) });
  if (!r.data?.ok) {
    const why = String(r.data?.description || `HTTP ${r.status}`).slice(0, 200);
    throw new Error(r.status === 401 || r.status === 404 ? `Telegram did not accept the bot token (${why})` : `Telegram: ${why}`);
  }
  return r.data.result;
}

/** Splits a long answer into messages Telegram takes, at line breaks where it can. */
export function chunks(text, max = MAX_TEXT) {
  const out = [];
  let rest = String(text).trim();
  while (rest.length > max) {
    let cut = rest.lastIndexOf('\n', max);
    if (cut < max / 2) cut = rest.lastIndexOf(' ', max);
    if (cut < max / 2) cut = max;
    out.push(rest.slice(0, cut).trim());
    rest = rest.slice(cut).trim();
  }
  if (rest) out.push(rest);
  return out;
}

/** Markdown from the assistant, as plain text: Telegram's own markup is too strict to pass it through safely. */
export function plain(md) {
  return String(md)
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/__([^_]+)__/g, '$1')
    .replace(/(^|\s)[_*]([^_*\n]+)[_*](?=\s|$|[.,;:!?])/g, '$1$2')   // _italic_ and *italic*, not snake_case
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, label, href) => (label === href ? href : `${label} (${href})`))
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/^\s*[-*]\s+/gm, '• ')
    .trim();
}

const HELP = 'Butler, at your service. Ask me about the homelab: "is anything down?", "what is downloading?", "how full is the NAS?". I can look things up from here; changes (pausing, adding widgets, rules) are made in the dashboard. /new starts afresh.';

/**
 * Answers questions from one chat. `getConfig()` is the alert settings; `enabled()` says whether chatting is on (alerts
 * through Telegram, the switch on, the assistant set up); `ask(history)` returns the assistant's answer as text.
 */
export class TelegramChat {
  #offset = 0;
  #running = false;
  #stop = null;
  #history = new Map();   // chat id -> { messages, at }
  #asked = [];

  constructor({ getConfig, enabled, ask, http = createHttp({ timeout: (POLL_SECONDS + 10) * 1000, maxBytes: 4 * 1024 * 1024 }), now = Date.now, log = console, wait = (ms, signal) => sleep(ms, signal) }) {
    Object.assign(this, { getConfig, enabled, ask, http, now, log, wait });
    this.lastError = null;
  }

  /** Keeps polling while enabled() is true; looks again every few seconds when it isn't. */
  start() {
    if (this.#running) return;
    this.#running = true;
    this.#stop = new AbortController();
    const loop = async () => {
      while (this.#running) {
        try {
          if (!this.enabled()) { this.#offset = 0; await this.wait(5000, this.#stop.signal); continue; }
          await this.poll();
          this.lastError = null;
        } catch (e) {
          if (!this.#running) break;
          this.lastError = { message: e.message, at: this.now() };
          this.log.warn?.(`[butler] telegram: ${e.message}`);
          await this.wait(30_000, this.#stop.signal);
        }
      }
    };
    loop();
  }

  stop() { this.#running = false; this.#stop?.abort(); }

  /** One round of getUpdates, and an answer to each message from the allowed chat. Returns how many it answered. */
  async poll({ timeout = POLL_SECONDS } = {}) {
    const cfg = this.getConfig();
    const updates = await telegramCall(cfg, 'getUpdates', { offset: this.#offset || undefined, timeout, allowed_updates: ['message'] }, { http: this.http, timeout: (timeout + 10) * 1000 });
    let answered = 0;
    for (const u of Array.isArray(updates) ? updates : []) {
      this.#offset = Math.max(this.#offset, Number(u.update_id) + 1);
      const msg = u.message;
      if (!msg || typeof msg.text !== 'string' || !this.#allowed(cfg, msg.chat)) continue;
      await this.#answer(cfg, msg);
      answered++;
    }
    return answered;
  }

  #allowed(cfg, chat) {
    if (!chat) return false;
    const want = String(cfg.chatId || '');
    return want.startsWith('@') ? `@${chat.username || ''}`.toLowerCase() === want.toLowerCase() : String(chat.id) === want;
  }

  async #answer(cfg, msg) {
    const chat = msg.chat.id;
    const text = msg.text.trim().slice(0, 2000);
    const reply = (t) => this.#send(cfg, chat, t);
    const cmd = /^\/([a-z]+)(@\w+)?\b/i.exec(text)?.[1]?.toLowerCase();
    if (cmd === 'start' || cmd === 'help') return reply(HELP);
    if (cmd === 'new') { this.#history.delete(chat); return reply('Starting afresh.'); }
    if (!text) return undefined;
    const now = this.now();
    this.#asked = this.#asked.filter((t) => now - t < 10 * 60_000);
    if (this.#asked.length >= PER_10_MIN) return reply('Too many questions for now. Try again in a few minutes.');
    this.#asked.push(now);
    let h = this.#history.get(chat);
    if (!h || now - h.at > FORGET_MS) h = { messages: [], at: now };
    h.messages.push({ role: 'user', content: text });
    h.at = now;
    this.#history.set(chat, h);
    telegramCall(cfg, 'sendChatAction', { chat_id: chat, action: 'typing' }, { http: this.http }).catch(() => {});
    let answer;
    try { answer = String(await this.ask(h.messages.slice(-HISTORY))).trim() || 'The assistant gave no answer.'; }
    catch (e) { h.messages.pop(); return reply(`Could not answer: ${e.message}`); }
    h.messages.push({ role: 'assistant', content: answer });
    h.messages = h.messages.slice(-HISTORY);
    return reply(plain(answer));
  }

  async #send(cfg, chat, text) {
    for (const part of chunks(text)) {
      await telegramCall(cfg, 'sendMessage', { chat_id: chat, text: part, disable_web_page_preview: true }, { http: this.http });
    }
  }
}

function sleep(ms, signal) {
  return new Promise((resolve) => {
    if (signal?.aborted) return resolve();
    const t = setTimeout(resolve, ms);
    t.unref?.();
    signal?.addEventListener('abort', () => { clearTimeout(t); resolve(); }, { once: true });
  });
}
