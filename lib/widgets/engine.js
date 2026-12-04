// Runs widget instances on the server and keeps their latest results in memory.
// The dashboard only ever reads cached results, so a slow or dead service can never
// slow it down. Polling runs only while someone has looked at the dashboard recently.
import { createHash } from 'node:crypto';
import { createHttp, WidgetError } from './http.js';
import { sanitizeOutput } from './sanitize.js';
import { registerImage } from './images.js';
import { cleanResults, demoMatches } from './search.js';

const TICK_MS = 5000;
const IDLE_MS = 5 * 60 * 1000;
const RUN_TIMEOUT_MS = 30000;
const SEARCH_TIMEOUT_MS = 5000;
const UNEXPECTED = 'Widget failed: unexpected error';

const empty = () => ({ data: null, badge: null, error: null, updatedAt: null, lastAttempt: 0, inflight: false, http: null, httpKey: '' });

function cleanBadge(v) {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v === 'string') return v.slice(0, 20);
  return null;
}

// Seconds between runs: the saved value, or the type default if it is unusable, never below the type minimum.
function intervalOf(widget, type) {
  let n = Number(widget.interval);
  if (!Number.isFinite(n) || n <= 0) n = type.interval || 30;
  return Math.max(type.minInterval || 10, Math.min(3600, n));
}

// Removes any secret value that a type may have put into an error message.
function redact(message, secrets) {
  let m = message;
  const walk = (v) => {
    if (typeof v === 'string') { if (v.length >= 3) m = m.replaceAll(v, '•••'); }
    else if (v && typeof v === 'object') Object.values(v).forEach(walk);
  };
  walk(secrets);
  return m;
}

export class WidgetEngine {
  #state = new Map(); // widget id -> run state
  #lastTouch = 0;
  #timer = null;
  #demoList = null;

  constructor({ registry, getWidgets, getSettings, services = {}, demo = false, now = Date.now, log = console.warn, runTimeout = RUN_TIMEOUT_MS, searchTimeout = SEARCH_TIMEOUT_MS, watched = () => new Set() }) {
    this.registry = registry;
    this.getWidgets = getWidgets;
    this.getSettings = getSettings;
    this.services = services;
    this.demo = demo;
    this.now = now;
    this.log = log;
    this.runTimeout = runTimeout;
    this.searchTimeout = searchTimeout;
    this.watched = watched;   // () => Set of widget ids that keep running with nobody looking (a rule watches them)
  }

  start() {
    if (this.#timer) return;
    this.#timer = setInterval(() => this.tick(), TICK_MS);
    this.#timer.unref();
  }

  stop() {
    clearInterval(this.#timer);
    this.#timer = null;
  }

  // The widgets to run: the saved ones, or in demo mode with none saved, one of each demo-able type
  // (hand-made types only: the service catalog would add a hundred more cards).
  widgets() {
    const saved = this.getWidgets();
    if (!this.demo || saved.length) return saved;
    this.#demoList ||= [...this.registry.values()].filter((t) => t.renderer !== 'catalog' && (typeof t.demo === 'function' || typeof t.local === 'function')).map((t, i) => ({
      id: `demo-${t.id}`, type: t.id, view: Object.keys(t.views)[0], title: t.name, size: t.sizes[0], order: i,
      interval: t.interval || 30, verifyTls: true, config: {}, options: {}, secrets: {}, badgeApp: '',
    }));
    return this.#demoList;
  }

  // Called whenever the dashboard reads results; the first look after an idle spell runs everything due right away.
  touch() {
    const wasIdle = !this.#active();
    this.#lastTouch = this.now();
    if (wasIdle) this.tick();
  }

  // Drops cached state for a widget (edited or deleted) so it runs fresh with a new client.
  forget(id) {
    this.#state.delete(id);
  }

  tick() {
    const list = this.widgets();
    const ids = new Set(list.map((w) => w.id));
    for (const id of this.#state.keys()) if (!ids.has(id)) this.#state.delete(id);
    const active = this.#active();
    const watched = active ? null : this.watched();
    if (!active && !watched.size) return;
    const now = this.now();
    for (const w of list) {
      if (watched && !watched.has(w.id)) continue;
      const type = this.registry.get(w.type);
      if (!type || typeof type.local === 'function') continue;
      let st = this.#state.get(w.id);
      if (!st) { st = empty(); this.#state.set(w.id, st); }
      if (st.inflight || now - st.lastAttempt < intervalOf(w, type) * 1000) continue;
      this.#schedule(w, type, st);
    }
  }

  // Synchronous snapshot; never waits on a fetch.
  results() {
    const out = new Map();
    const now = this.now();
    for (const w of this.widgets()) {
      const type = this.registry.get(w.type);
      if (!type) continue;
      if (typeof type.local === 'function') { out.set(w.id, this.#local(w, type)); continue; }
      const st = this.#state.get(w.id) || empty();
      out.set(w.id, {
        data: st.data, badge: st.badge, error: st.error,
        stale: st.updatedAt !== null && now - st.updatedAt > 3 * intervalOf(w, type) * 1000,
        updatedAt: st.updatedAt,
      });
    }
    return out;
  }

  // One run with a fresh client, for the admin "Test" button.
  runOnce(widget) {
    const type = this.registry.get(widget.type);
    if (!type) return Promise.reject(new WidgetError('Unknown widget type'));
    if (typeof type.local === 'function') {
      const r = this.#local(widget, type);
      return r.error ? Promise.reject(new WidgetError(r.error)) : Promise.resolve({ data: r.data, badge: r.badge });
    }
    return this.#execute(widget, type, createHttp({ verifyTls: widget.verifyTls !== false }));
  }

  /** Runs one of a widget's actions (after an admin approved it) with the widget's own client, then refreshes the
   *  widget so the dashboard shows the result. Resolves to a short result line; rejects with a WidgetError. */
  async act(widgetId, actionId, args = {}) {
    const widget = this.widgets().find((w) => w.id === widgetId);
    const type = widget && this.registry.get(widget.type);
    const action = type?.actions?.[actionId];
    if (!action) throw new WidgetError('That widget has no such action');
    if (this.demo) return 'Demo mode, so nothing really changed.';
    const { st, ctx } = this.#ctxFor(widget);
    let timer;
    const timeout = new Promise((_, reject) => { timer = setTimeout(() => reject(new WidgetError('The service took too long to answer')), this.runTimeout); timer.unref(); });
    try {
      const out = await Promise.race([action.run(ctx, args), timeout]);
      return typeof out === 'string' && out ? out.slice(0, 300) : 'Done.';
    } catch (e) {
      if (e instanceof WidgetError) throw new WidgetError(redact(e.message, widget.secrets), { status: e.status });
      this.log(`[widgets] ${widget.id} (${widget.type}) action ${actionId}: ${e?.name || 'Error'}`);
      throw new WidgetError(UNEXPECTED);
    } finally {
      clearTimeout(timer);
      st.lastAttempt = 0;   // fetch again on the next tick, so the card shows the new state
      setTimeout(() => this.tick(), 500).unref();
    }
  }

  // The widget's cached client (made anew when its address or login changed) and a fresh ctx, as fetch gets it.
  #ctxFor(widget) {
    let st = this.#state.get(widget.id);
    if (!st) { st = empty(); this.#state.set(widget.id, st); }
    const key = createHash('sha256').update(JSON.stringify([widget.verifyTls !== false, widget.config, widget.secrets])).digest('hex');
    if (!st.http || st.httpKey !== key) { st.http = createHttp({ verifyTls: widget.verifyTls !== false }); st.httpKey = key; }
    const ctx = {
      widgetId: widget.id, view: widget.view, size: widget.size, http: st.http, services: this.services,
      config: structuredClone(widget.config || {}), secrets: structuredClone(widget.secrets || {}), options: structuredClone(widget.options || {}),
    };
    return { st, ctx };
  }

  /** Searches every widget whose service can be searched, at the same time, each for at most a few seconds. A
   *  service is asked once even if several widgets show it. Resolves to [{ widgetId, type, title, results, error? }]
   *  in dashboard order; services with nothing found are left out. */
  async search(term) {
    const seen = new Set();
    const jobs = [];
    for (const w of this.widgets()) {
      const type = this.registry.get(w.type);
      if (!type?.search) continue;
      const same = JSON.stringify([w.type, w.config?.url || w.id, w.secrets]);
      if (seen.has(same)) continue;
      seen.add(same);
      jobs.push(this.#searchOne(w, type, term));
    }
    const all = await Promise.all(jobs);
    return all.filter((r) => r.results.length || r.error);
  }

  async #searchOne(widget, type, term) {
    const out = { widgetId: widget.id, type: widget.type, title: widget.title || type.name, results: [] };
    if (this.demo) { out.results = cleanResults(demoMatches(type.search.demo, term)); return out; }
    const { ctx } = this.#ctxFor(widget);
    ctx.image = (url, opts = {}) => registerImage(url, { headers: opts.headers, verifyTls: widget.verifyTls !== false });
    let timer;
    const timeout = new Promise((_, reject) => { timer = setTimeout(() => reject(new WidgetError('The service took too long to answer')), this.searchTimeout); timer.unref?.(); });
    try {
      out.results = cleanResults(await Promise.race([type.search.run(ctx, term), timeout]));
    } catch (e) {
      out.error = e instanceof WidgetError ? redact(e.message, widget.secrets) : UNEXPECTED;
      if (!(e instanceof WidgetError)) this.log(`[widgets] ${widget.id} (${widget.type}) search: ${e?.name || 'Error'}`);
    } finally {
      clearTimeout(timer);
    }
    return out;
  }

  // Local types (notes, to-do) read HomeFrost's own data: computed on every read, never polled.
  #local(widget, type) {
    try {
      const r = type.local({ widgetId: widget.id, view: widget.view, config: widget.config || {}, services: this.services }) || {};
      return { data: sanitizeOutput(r.data ?? null), badge: cleanBadge(r.badge), error: null, stale: false, updatedAt: this.now() };
    } catch (e) {
      return { data: null, badge: null, error: e instanceof WidgetError ? e.message : UNEXPECTED, stale: false, updatedAt: null };
    }
  }

  #active() {
    return this.#lastTouch > 0 && this.now() - this.#lastTouch < IDLE_MS;
  }

  #schedule(widget, type, st) {
    st.inflight = true;
    st.lastAttempt = this.now();
    const key = createHash('sha256').update(JSON.stringify([widget.verifyTls !== false, widget.config, widget.secrets])).digest('hex');
    if (!st.http || st.httpKey !== key) { st.http = createHttp({ verifyTls: widget.verifyTls !== false }); st.httpKey = key; }
    this.#execute(widget, type, st.http, { useDemo: this.demo }).then(
      ({ data, badge }) => { Object.assign(st, { data, badge, error: null, updatedAt: this.now() }); },
      (e) => {
        if (st.error !== e.message) this.log(`[widgets] ${widget.id} (${widget.type}): ${e.message}`);
        st.error = e.message;
      },
    ).finally(() => { st.inflight = false; });
  }

  async #execute(widget, type, http, { useDemo = this.demo } = {}) {
    try {
      let result;
      if (useDemo && typeof type.demo === 'function') {
        result = { data: type.demo(widget.view, widget.size) };
      } else {
        const ctx = {
          widgetId: widget.id,
          view: widget.view,
          size: widget.size,
          config: structuredClone(widget.config || {}),
          secrets: structuredClone(widget.secrets || {}),
          options: structuredClone(widget.options || {}),
          http,
          image: (url, opts = {}) => registerImage(url, { headers: opts.headers, verifyTls: widget.verifyTls !== false }),
          settings: { units: this.getSettings()?.units === 'imperial' ? 'imperial' : 'metric' },
          services: this.services,
        };
        let timer;
        const timeout = new Promise((_, reject) => {
          timer = setTimeout(() => reject(new WidgetError(`Timed out after ${Math.round(this.runTimeout / 1000)}s`)), this.runTimeout);
          timer.unref();
        });
        try { result = await Promise.race([type.fetch(ctx), timeout]); } finally { clearTimeout(timer); }
      }
      const r = result && typeof result === 'object' ? result : {};
      return { data: sanitizeOutput(r.data === undefined ? null : r.data), badge: cleanBadge(r.badge) };
    } catch (e) {
      if (e instanceof WidgetError) throw new WidgetError(redact(e.message, widget.secrets), { status: e.status, code: e.code });
      // Only the error class and the first stack frame: messages can carry config or secret values.
      const frame = String(e?.stack || '').split('\n').find((l) => /^\s+at /.test(l))?.trim() || '';
      this.log(`[widgets] ${widget.id} (${widget.type}): ${UNEXPECTED} (${e?.name || 'Error'}${frame ? ` ${frame}` : ''})`);
      throw new WidgetError(UNEXPECTED);
    }
  }
}
