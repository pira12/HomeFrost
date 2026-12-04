// Deluge WebUI JSON-RPC (deluge-web, POST /json): https://deluge.readthedocs.io/en/latest/reference/web.json.html
import { joinUrl, WidgetError } from '../http.js';
import { pauseResume } from '../actions.js';
import { VIEWS, SIZES, num, unexpected, etaOrNull, clamp01, secretOf, sortItems, trimName } from './_downloads.js';

const sessions = new WeakMap(); // per-widget Http -> true once logged in (cookie lives in the Http jar)
const KEYS = ['name', 'progress', 'state', 'download_payload_rate', 'upload_payload_rate', 'eta'];
const NOT_AUTH = 1; // json error code "Not authenticated"

let nextId = 1;
async function call(ctx, method, params = []) {
  const res = await ctx.http.post(joinUrl(ctx.config.url, 'json'), { method, params, id: nextId++ });
  const d = res.data;
  if (!d || typeof d !== 'object') throw unexpected('Deluge');
  if (d.error) {
    if (d.error.code === NOT_AUTH) { const e = new WidgetError('Not authenticated', { status: 401 }); e.notAuth = true; throw e; }
    throw unexpected('Deluge');
  }
  return d.result;
}

async function login(ctx) {
  const ok = await call(ctx, 'auth.login', [secretOf(ctx.secrets, 'password')]);
  if (ok !== true) throw new WidgetError('Access denied: check the Web UI password', { status: 401 });
  sessions.set(ctx.http, true);
}

async function ready(ctx) {
  if (!sessions.has(ctx.http)) await login(ctx);
  if ((await call(ctx, 'web.connected')) === true) return;
  const hosts = await call(ctx, 'web.get_hosts');
  const id = Array.isArray(hosts) && Array.isArray(hosts[0]) ? hosts[0][0] : null;
  if (typeof id !== 'string') throw new WidgetError('Deluge Web UI is not connected to a daemon');
  await call(ctx, 'web.connect', [id]);
}

async function update(ctx) {
  const run = async () => { await ready(ctx); return call(ctx, 'web.update_ui', [KEYS, {}]); };
  let r;
  try { r = await run(); } catch (e) {
    if (!e.notAuth) throw e;
    sessions.delete(ctx.http);
    try { r = await run(); } catch (e2) { throw e2.notAuth ? new WidgetError('Access denied: check the Web UI password', { status: 401 }) : e2; }
  }
  if (!r || typeof r.torrents !== 'object' || r.torrents === null || typeof r.stats !== 'object' || r.stats === null) throw unexpected('Deluge');
  return r;
}

const STATE = { Downloading: 'ok', Queued: 'idle', Checking: 'idle', Allocating: 'idle', Error: 'error' };

// core.pause_session / core.resume_session pause and resume every torrent; logs in again once if the session ended
async function session(ctx, method) {
  const run = async () => { await ready(ctx); return call(ctx, method); };
  try { return await run(); } catch (e) {
    if (!e.notAuth) throw e;
    sessions.delete(ctx.http);
    return run();
  }
}

export default {
  id: 'deluge',
  name: 'Deluge',
  category: 'Downloads',
  icon: 'deluge',
  description: 'Live speeds and progress of your torrents.',
  fields: [
    { key: 'url', label: 'URL', type: 'url', required: true, placeholder: 'http://192.168.1.10:8112', help: 'Address of the Deluge Web UI (deluge-web).' },
    { key: 'password', label: 'Password', type: 'secret', required: true, help: 'The Web UI password (default "deluge"). Deluge → Preferences → Interface.' },
  ],
  views: VIEWS,
  sizes: SIZES,
  badge: 'Downloads in progress',
  interval: 15,
  actions: pauseResume({ what: 'all torrents', timed: false, pause: (ctx) => session(ctx, 'core.pause_session'), resume: (ctx) => session(ctx, 'core.resume_session') }),
  async fetch(ctx) {
    const r = await update(ctx);
    const list = Object.values(r.torrents).filter((t) => t && typeof t === 'object');
    const down = num(r.stats.download_rate);
    const up = num(r.stats.upload_rate);
    const active = list.filter((t) => t.state === 'Downloading').length;
    if (ctx.view === 'overview') {
      return { data: { down, up, active, seeding: list.filter((t) => t.state === 'Seeding').length, total: list.length, free: num(r.stats.free_space) }, badge: active };
    }
    const items = sortItems(list.filter((t) => t.state in STATE).map((t) => {
      const rate = num(t.download_payload_rate) || 0;
      return {
        name: trimName(t.name),
        progress: clamp01((num(t.progress) || 0) / 100),
        down: rate,
        up: num(t.upload_payload_rate) || 0,
        eta: etaOrNull(t.eta),
        state: t.state === 'Downloading' && rate === 0 ? 'warn' : STATE[t.state],
      };
    }));
    return { data: { down, up, active, items }, badge: active };
  },
  demo(view) {
    if (view === 'overview') return { down: 6000000, up: 15000, active: 2, seeding: 9, total: 14, free: 107374182400 };
    return {
      down: 6000000, up: 15000, active: 2,
      items: [
        { name: 'opensuse-tumbleweed-dvd.iso', progress: 0.425, down: 4200000, up: 0, eta: 600, state: 'ok' },
        { name: 'linuxmint-22-cinnamon.iso', progress: 0.77, down: 1800000, up: 0, eta: 140, state: 'ok' },
        { name: 'stuck-iso', progress: 0.12, down: 0, up: 0, eta: null, state: 'warn' },
      ],
    };
  },
};
