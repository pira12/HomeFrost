// Up/down checks for app tiles: one small HTTP request per app, on the server.
// Any HTTP answer below 500 counts as up (a login page answering 401 is up). No credentials
// are ever sent, so certificates are not verified: the check only asks "does it answer?".
import http from 'node:http';
import https from 'node:https';

const INTERVAL_MS = 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;
export const HISTORY_HOURS = 7 * 24; // uptime history kept per address, in hourly buckets
const MAX_HISTORY_URLS = 1000;
const IDLE_MS = 5 * 60 * 1000;
const TIMEOUT_MS = 6000;
const CONCURRENCY = 8;

/** One check. Resolves { up, ms, code, error }; never rejects. */
export function checkUrl(url, { timeout = TIMEOUT_MS, now = () => performance.now() } = {}) {
  return new Promise((resolve) => {
    let u;
    try { u = new URL(url); } catch { return resolve({ up: false, ms: null, code: null, error: 'Invalid URL' }); }
    if (!/^https?:$/.test(u.protocol)) return resolve({ up: false, ms: null, code: null, error: 'Not an http(s) URL' });
    const client = u.protocol === 'https:' ? https : http;
    const start = now();
    let done = false;
    const finish = (r) => { if (!done) { done = true; clearTimeout(timer); resolve(r); } };
    let req;
    try {
      req = client.request({
        method: 'GET', hostname: u.hostname.replace(/^\[|\]$/g, ''), port: u.port || undefined, path: u.pathname + u.search,
        headers: { 'user-agent': 'HomeFrost status check', accept: '*/*' }, rejectUnauthorized: false,
      }, (res) => {
        const code = res.statusCode;
        res.destroy();
        finish({ up: code < 500, ms: Math.round(now() - start), code, error: code >= 500 ? `HTTP ${code}` : null });
      });
    } catch (e) { return finish({ up: false, ms: null, code: null, error: e.code || 'Request failed' }); }
    const timer = setTimeout(() => { req.destroy(); finish({ up: false, ms: null, code: null, error: 'Timed out' }); }, timeout);
    req.on('error', (e) => finish({ up: false, ms: null, code: null, error: e.code === 'ECONNREFUSED' ? 'Connection refused' : e.code === 'ENOTFOUND' ? 'Host not found' : e.code || 'Request failed' }));
    req.end();
  });
}

/** The URL to check for an app, or '' when it should not be checked. */
export function checkTarget(app, publicHost) {
  if (app.check === false) return '';
  let url = app.checkUrl || app.url || '';
  if (url.includes('{host}')) {
    // Discovered Docker apps already report their container state; check them only with a fixed host.
    if (!publicHost || app.checkUrl) return app.checkUrl && !app.checkUrl.includes('{host}') ? app.checkUrl : '';
    url = url.replaceAll('{host}', publicHost.includes(':') && !publicHost.startsWith('[') ? `[${publicHost}]` : publicHost);
  }
  return /^https?:\/\//i.test(url) ? url : '';
}

export class StatusChecker {
  #results = new Map(); // url -> { up, ms, code, error, checkedAt }
  #history = new Map(); // url -> [{ h, n, up, ms }] hourly buckets, oldest first; h = hours since 1970
  #lastTouch = 0;
  #running = null;
  changed = false; // history changed since it was last exported

  constructor({ getTargets, check = checkUrl, now = Date.now, keepAwake = () => false }) {
    this.getTargets = getTargets; // () => [url]
    this.check = check;
    this.now = now;
    this.keepAwake = keepAwake; // () => true to keep checking while nobody looks at the dashboard (alerts)
    this.onRun = null; // called after each round of checks
  }

  start() {
    this.timer = setInterval(() => this.tick(), 5000);
    this.timer.unref();
  }

  touch() {
    const idle = this.now() - this.#lastTouch > IDLE_MS;
    this.#lastTouch = this.now();
    if (idle) this.tick();
  }

  // Checks every address that is new or whose last check is a minute old.
  tick() {
    if (this.now() - this.#lastTouch > IDLE_MS && !this.keepAwake()) return null;
    if (!this.#running) this.#running = this.run().finally(() => { this.#running = null; });
    return this.#running;
  }

  async run() {
    const all = [...new Set(this.getTargets())];
    for (const k of this.#results.keys()) if (!all.includes(k)) this.#results.delete(k);
    const urls = all.filter((u) => { const r = this.#results.get(u); return !r || this.now() - r.checkedAt >= INTERVAL_MS; });
    let i = 0;
    const worker = async () => {
      while (i < urls.length) {
        const url = urls[i++];
        const r = await this.check(url);
        this.#results.set(url, { ...r, checkedAt: this.now() });
        this.#record(url, r);
      }
    };
    await Promise.all(Array.from({ length: Math.min(CONCURRENCY, urls.length) }, worker));
    this.onRun?.();
  }

  get(url) { return this.#results.get(url) || null; }

  #record(url, r) {
    const h = Math.floor(this.now() / HOUR_MS);
    let list = this.#history.get(url);
    if (!list) {
      if (this.#history.size >= MAX_HISTORY_URLS) this.#history.delete(this.#history.keys().next().value);
      list = [];
      this.#history.set(url, list);
    }
    let b = list[list.length - 1];
    if (!b || b.h !== h) { b = { h, n: 0, up: 0, ms: 0 }; list.push(b); }
    b.n++;
    if (r.up) { b.up++; if (Number.isFinite(r.ms)) b.ms += r.ms; }
    while (list.length && list[0].h <= h - HISTORY_HOURS) list.shift();
    this.changed = true;
  }

  /** Share of checks that answered over the last `hours`, 0–100 with one decimal, or null without checks. */
  uptime(url, hours = 24) {
    const from = Math.floor(this.now() / HOUR_MS) - hours + 1;
    let n = 0, up = 0;
    for (const b of this.#history.get(url) || []) if (b.h >= from) { n += b.n; up += b.up; }
    return n ? Math.round((up / n) * 1000) / 10 : null;
  }

  /** One entry per hour, oldest first: { up: 0–100 or null when nothing was checked, ms: average answer time }. */
  history(url, hours = 24) {
    const now = Math.floor(this.now() / HOUR_MS);
    const byHour = new Map((this.#history.get(url) || []).map((b) => [b.h, b]));
    return Array.from({ length: hours }, (_, i) => {
      const b = byHour.get(now - hours + 1 + i);
      return b && b.n ? { up: Math.round((b.up / b.n) * 1000) / 10, ms: b.up ? Math.round(b.ms / b.up) : null } : { up: null, ms: null };
    });
  }

  /** The history as plain data, to save in the data folder. */
  exportHistory() {
    this.changed = false;
    return { version: 1, urls: Object.fromEntries(this.#history) };
  }

  importHistory(data) {
    const urls = data && typeof data === 'object' && data.version === 1 && data.urls && typeof data.urls === 'object' ? data.urls : {};
    const oldest = Math.floor(this.now() / HOUR_MS) - HISTORY_HOURS;
    const n = (v) => (Number.isFinite(v) && v >= 0 ? Math.floor(v) : 0);
    for (const [url, list] of Object.entries(urls).slice(0, MAX_HISTORY_URLS)) {
      if (typeof url !== 'string' || !/^https?:\/\//i.test(url) || !Array.isArray(list)) continue;
      const clean = list
        .map((b) => ({ h: n(b?.h), n: n(b?.n), up: n(b?.up), ms: n(b?.ms) }))
        .filter((b) => b.h > oldest && b.n > 0 && b.up <= b.n)
        .sort((a, b) => a.h - b.h)
        .slice(-HISTORY_HOURS);
      if (clean.length) this.#history.set(url, clean);
    }
  }
}
