// Alerts: a message to ntfy, Gotify, Discord, Telegram or any webhook when an app goes down, and when it is back.
// "Down" is what the tile's dot shows: a stopped or unhealthy container, or a link whose status check fails.
// An app must stay down for a grace period first, so a container restart doesn't wake anyone.
import { createHttp, joinUrl } from './widgets/http.js';
import { telegramCall, DEFAULT_API } from './telegram.js';

export const ALERT_KINDS = {
  ntfy: 'ntfy',
  gotify: 'Gotify',
  discord: 'Discord',
  telegram: 'Telegram',
  webhook: 'Webhook (JSON)',
};
const MAX_PER_MESSAGE = 5; // more apps than this at once (a host reboot) become one summary message

const minutes = (ms) => {
  const m = Math.round(ms / 60000);
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`;
};

/** Builds the HTTP request for one message. Exported for tests. */
export function buildRequest(cfg, msg) {
  const auth = cfg.token ? { Authorization: `Bearer ${cfg.token}` } : {};
  switch (cfg.kind) {
    case 'ntfy': {
      // JSON publishing (to the server root, with the topic inside) keeps titles with any characters intact.
      const u = new URL(cfg.url);
      const parts = u.pathname.split('/').filter(Boolean);
      const topic = parts.pop() || '';
      u.pathname = `/${parts.join('/')}`;
      u.search = '';
      return {
        url: u.toString(),
        headers: auth,
        body: { topic, title: msg.title, message: msg.text, tags: [msg.event === 'down' ? 'red_circle' : msg.event === 'up' ? 'green_circle' : 'bell'], priority: msg.event === 'down' ? 4 : 3 },
      };
    }
    case 'gotify':
      return {
        url: joinUrl(cfg.url, '/message'),
        headers: cfg.token ? { 'X-Gotify-Key': cfg.token } : {},
        body: { title: msg.title, message: msg.text, priority: msg.event === 'down' ? 8 : 4 },
      };
    case 'telegram':
      return {
        url: joinUrl(cfg.url || DEFAULT_API, `/bot${cfg.token}/sendMessage`),
        headers: {},
        body: { chat_id: cfg.chatId, text: `${msg.event === 'down' ? '🔴' : msg.event === 'up' || msg.event === 'rule-ok' ? '🟢' : '🔔'} ${msg.title}\n${msg.text}`, disable_web_page_preview: true },
      };
    case 'discord':
      return { url: cfg.url, headers: {}, body: { content: `**${msg.title}**\n${msg.text}`, allowed_mentions: { parse: [] } } };
    default:
      return {
        url: cfg.url,
        headers: auth,
        body: { event: msg.event, title: msg.title, text: msg.text, apps: msg.apps, at: new Date(msg.at).toISOString() },
      };
  }
}

export async function sendAlert(cfg, msg, { http = createHttp({ timeout: 10000, maxBytes: 64 * 1024 }) } = {}) {
  const r = buildRequest(cfg, msg);
  if (cfg.kind === 'telegram') { await telegramCall(cfg, 'sendMessage', r.body, { http }); return; }   // its errors say why
  await http.request(r.url, { method: 'POST', headers: r.headers, body: r.body, as: 'text', sameOriginRedirects: true });
}

export class AlertMonitor {
  #apps = new Map(); // id -> { down, since, notified, quiet }

  constructor({ getConfig, send = sendAlert, now = Date.now, log = console }) {
    this.getConfig = getConfig; // () => settings.alerts
    this.send = send;
    this.now = now;
    this.log = log;
    this.lastError = null;
  }

  /**
   * Looks at the apps as they are now: [{ id, title, url, group, down, error }]. `down: null` means "in between"
   * (a container restarting): it keeps the state it had, so a crash loop still counts as down.
   * Returns the messages it sent (for tests).
   */
  async observe(apps) {
    const cfg = this.getConfig();
    if (!cfg?.enabled || !cfg.url) { this.#apps.clear(); return []; }
    const now = this.now();
    const grace = Math.max(0, Number(cfg.graceMinutes) || 0) * 60000;
    const wentDown = [];
    const cameUp = [];
    const seen = new Set();
    for (let app of apps) {
      if (!app.id) continue;
      seen.add(app.id);
      let s = this.#apps.get(app.id);
      if (app.down == null) { if (!s) continue; app = { ...app, down: s.down }; }
      if (!s) {
        // An app that is already down when first seen (alerts just turned on, HomeFrost restarted, a container
        // that never started) is where things stand, not news. Its recovery isn't announced either.
        s = { down: app.down, since: now, notified: false, quiet: app.down };
        this.#apps.set(app.id, s);
      }
      if (app.down) {
        if (!s.down) { s.down = true; s.since = now; s.notified = false; s.quiet = false; }
        if (!s.notified && !s.quiet && now - s.since >= grace) { s.notified = true; wentDown.push({ ...app, since: s.since }); }
      } else if (s.down) {
        if (s.notified && cfg.recovery !== false) cameUp.push({ ...app, downFor: now - s.since });
        s.down = false; s.notified = false; s.quiet = false; s.since = now;
      }
    }
    for (const id of this.#apps.keys()) if (!seen.has(id)) this.#apps.delete(id); // removed or hidden: forget it

    const messages = [...this.#messages('down', wentDown, now), ...this.#messages('up', cameUp, now)];
    for (const msg of messages) {
      try { await this.send(cfg, msg); this.lastError = null; }
      catch (e) { this.lastError = { message: e.message, at: now }; this.log.warn?.(`[homefrost] alert not sent: ${e.message}`); }
    }
    return messages;
  }

  #messages(event, apps, now) {
    if (!apps.length) return [];
    const info = (a) => ({ id: a.id, title: a.title, url: a.url || '', group: a.group || '', error: a.error || '' });
    const line = (a) => (event === 'down' ? `${a.title}${a.error ? `: ${a.error}` : ''}` : `${a.title}, after ${minutes(a.downFor)}`);
    if (apps.length > MAX_PER_MESSAGE) {
      const title = event === 'down' ? `${apps.length} apps are down` : `${apps.length} apps are back up`;
      return [{ event, title, text: apps.map(line).join('\n'), apps: apps.map(info), at: now }];
    }
    return apps.map((a) => ({
      event,
      title: event === 'down' ? `${a.title} is down` : `${a.title} is back up`,
      text: event === 'down' ? `${a.error || 'Not responding'}${a.group ? ` · ${a.group}` : ''}` : `Down for ${minutes(a.downFor)}`,
      apps: [info(a)],
      at: now,
    }));
  }
}

export function testMessage(now = Date.now()) {
  return { event: 'test', title: 'HomeFrost test alert', text: 'Alerts work. You will hear from HomeFrost when an app goes down.', apps: [], at: now };
}
