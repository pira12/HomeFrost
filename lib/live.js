// Live updates for open dashboards, over Server-Sent Events (GET /api/live).
//
// The page keeps one connection open. While anyone is connected, the hub looks every couple of seconds at what the
// dashboard would show and tells the pages what changed:
//   event: dashboard   apps, their status or the settings changed      → the page reloads /api/dashboard
//   event: widgets     a widget has new data (or a new error)         → the page reloads /api/widgets
//   event: system      { cpu, memory, storage } fractions, every few seconds → the status pill moves
// Events carry no private data beyond what /api/dashboard already shows, and the page fetches the rest through the
// usual endpoints (with their usual sign-in rules). Being connected counts as looking at the dashboard, so status
// checks and widgets keep running while a page is open.
import { createHash } from 'node:crypto';

const MAX_CLIENTS = 100;
const HEARTBEAT_MS = 25_000;   // a comment line, so proxies don't close a quiet connection

const digest = (s) => createHash('sha1').update(s).digest('base64');

export class LiveHub {
  #clients = new Set();
  #timer = null;
  #ticks = 0;
  #last = { dashboard: '', widgets: '' };

  /**
   * snapshot.dashboard() / snapshot.widgets(): strings that change exactly when the page should reload that part.
   * stats(): the system numbers, or null when server info is off. touch(): keeps checks and widgets running.
   */
  constructor({ snapshot, stats = async () => null, touch = () => {}, every = 2000, statsEvery = 5000, log = console.warn }) {
    this.snapshot = snapshot;
    this.stats = stats;
    this.touch = touch;
    this.every = every;
    this.statsEvery = Math.max(1, Math.round(statsEvery / every));
    this.log = log;
  }

  get size() { return this.#clients.size; }

  /** Takes over an HTTP request as an event stream. Returns false when there are too many connections already. */
  handle(req, res, headers = {}) {
    if (this.#clients.size >= MAX_CLIENTS) return false;
    res.writeHead(200, {
      ...headers,
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-store',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',   // nginx: send each event at once
    });
    res.write('retry: 5000\n\n');
    const client = { res, beat: setInterval(() => res.write(': \n\n'), HEARTBEAT_MS) };
    client.beat.unref?.();
    this.#clients.add(client);
    const bye = () => { clearInterval(client.beat); this.#clients.delete(client); if (!this.#clients.size) this.#stop(); };
    req.on('close', bye);
    res.on('error', bye);
    this.touch();
    this.#start();
    // the new page has just loaded everything; it only needs the system numbers to start with
    this.#sendStats(client);
    return true;
  }

  /** Tell every page now (for example right after an admin saved something). */
  nudge(kind = 'dashboard') {
    this.#broadcast(kind);
  }

  #start() {
    if (this.#timer) return;
    this.#last = { dashboard: this.#safe('dashboard'), widgets: this.#safe('widgets') };
    this.#timer = setInterval(() => this.#tick(), this.every);
    this.#timer.unref?.();
  }

  #stop() {
    clearInterval(this.#timer);
    this.#timer = null;
  }

  #safe(kind) {
    try { return digest(this.snapshot[kind]()); } catch (e) { this.log(`[live] ${kind}: ${e?.message}`); return this.#last[kind]; }
  }

  #tick() {
    this.touch();
    for (const kind of ['dashboard', 'widgets']) {
      const now = this.#safe(kind);
      if (now !== this.#last[kind]) { this.#last[kind] = now; this.#broadcast(kind); }
    }
    if (++this.#ticks % this.statsEvery === 0) this.#sendStats();
  }

  async #sendStats(only) {
    let v = null;
    try { v = await this.stats(); } catch { v = null; }
    if (!v) return;
    const line = `event: system\ndata: ${JSON.stringify(v)}\n\n`;
    for (const c of only ? [only] : this.#clients) if (this.#clients.has(c)) c.res.write(line);
  }

  #broadcast(kind, data = '{}') {
    const line = `event: ${kind}\ndata: ${data}\n\n`;
    for (const c of this.#clients) c.res.write(line);
  }

  close() {
    this.#stop();
    for (const c of this.#clients) { clearInterval(c.beat); c.res.end(); }
    this.#clients.clear();
  }
}
