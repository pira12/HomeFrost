// Up/down checks for app tiles: one small HTTP request per app, on the server.
// Any HTTP answer below 500 counts as up (a login page answering 401 is up). No credentials
// are ever sent, so certificates are not verified: the check only asks "does it answer?".
import http from 'node:http';
import https from 'node:https';

const INTERVAL_MS = 60 * 1000;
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
  #lastTouch = 0;
  #running = null;

  constructor({ getTargets, check = checkUrl, now = Date.now }) {
    this.getTargets = getTargets; // () => [url]
    this.check = check;
    this.now = now;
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
    if (this.now() - this.#lastTouch > IDLE_MS) return null;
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
      }
    };
    await Promise.all(Array.from({ length: Math.min(CONCURRENCY, urls.length) }, worker));
  }

  get(url) { return this.#results.get(url) || null; }
}
