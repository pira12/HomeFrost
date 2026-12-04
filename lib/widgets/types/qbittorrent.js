// qBittorrent WebUI API: https://github.com/qbittorrent/qBittorrent/wiki/WebUI-API-(qBittorrent-5.0)
import { joinUrl, WidgetError } from '../http.js';
import { pauseResume } from '../actions.js';
import { VIEWS, SIZES, num, unexpected, etaOrNull, clamp01, secretOf, sortItems, trimName } from './_downloads.js';

const sessions = new WeakMap(); // per-widget Http -> true once the cookie jar holds a session
const ACTIVE = new Set(['downloading', 'forcedDL', 'metaDL', 'forcedMetaDL']);
const STATE = { stalledDL: 'warn', error: 'error', missingFiles: 'error', pausedDL: 'idle', stoppedDL: 'idle', queuedDL: 'idle', checkingDL: 'idle', allocating: 'idle', checkingResumeData: 'idle' };

const stateOf = (s) => (ACTIVE.has(s) ? 'ok' : STATE[s] || 'idle');

async function login({ http, config, secrets }, origin) {
  const username = config.username || '';
  const password = secretOf(secrets, 'password');
  if (!username && !password) { sessions.set(http, true); return; } // "bypass authentication" setups
  const res = await http.post(joinUrl(config.url, 'api/v2/auth/login'), new URLSearchParams({ username, password }), { headers: { referer: origin, origin }, as: 'text' });
  // qBittorrent up to 5.1 answers 200 "Ok." (or 200 "Fails."); 5.2 and later answer 204 with no body.
  if (res.status !== 204 && String(res.data ?? '').trim() !== 'Ok.') throw new WidgetError('Access denied: check the username and password', { status: 401 });
  sessions.set(http, true);
}

const BIG = 8 * 1024 * 1024; // full torrent lists can be large

async function api(ctx, path, query, opts = {}) {
  const origin = new URL(ctx.config.url).origin;
  const get = () => ctx.http.get(joinUrl(ctx.config.url, path, query), { ...opts, headers: { referer: origin, origin } }).then((r) => r.data);
  if (!sessions.has(ctx.http)) await login(ctx, origin);
  try {
    return await get();
  } catch (e) {
    if (e.status !== 403) throw e;
    sessions.delete(ctx.http);
    await login(ctx, origin);
    return get();
  }
}

// A form POST with the same session handling. qBittorrent 5 renamed pause/resume to stop/start: try the new name,
// and fall back to the old one when the server doesn't know it (404).
async function command(ctx, names, form) {
  const origin = new URL(ctx.config.url).origin;
  const post = (name) => ctx.http.post(joinUrl(ctx.config.url, `api/v2/torrents/${name}`), new URLSearchParams(form), { headers: { referer: origin, origin }, as: 'text' });
  const tryAll = async () => {
    for (let i = 0; i < names.length; i++) {
      try { return await post(names[i]); } catch (e) { if (e.status !== 404 || i === names.length - 1) throw e; }
    }
  };
  if (!sessions.has(ctx.http)) await login(ctx, origin);
  try { return await tryAll(); } catch (e) {
    if (e.status !== 403) throw e;
    sessions.delete(ctx.http);
    await login(ctx, origin);
    return tryAll();
  }
}

export default {
  id: 'qbittorrent',
  name: 'qBittorrent',
  category: 'Downloads',
  icon: 'qbittorrent',
  description: 'Live speeds and progress of your torrents.',
  fields: [
    { key: 'url', label: 'URL', type: 'url', required: true, placeholder: 'http://192.168.1.10:8080', help: 'Address of the qBittorrent Web UI.' },
    { key: 'username', label: 'Username', type: 'text', placeholder: 'admin', help: 'qBittorrent → Options → Web UI → Authentication. Leave empty if authentication is bypassed for Butler.' },
    { key: 'password', label: 'Password', type: 'secret', help: 'The Web UI password (same place).' },
  ],
  views: VIEWS,
  sizes: SIZES,
  badge: 'Downloads in progress',
  interval: 15,
  actions: pauseResume({
    what: 'all torrents', timed: false,
    pause: (ctx) => command(ctx, ['stop', 'pause'], { hashes: 'all' }),
    resume: (ctx) => command(ctx, ['start', 'resume'], { hashes: 'all' }),
  }),
  async fetch(ctx) {
    const xfer = await api(ctx, 'api/v2/transfer/info');
    if (!xfer || typeof xfer !== 'object') throw unexpected('qBittorrent');
    const down = num(xfer.dl_info_speed);
    const up = num(xfer.up_info_speed);
    if (ctx.view === 'overview') {
      const [dl, seed] = await Promise.all([api(ctx, 'api/v2/torrents/info', { filter: 'downloading' }, { maxBytes: BIG }), api(ctx, 'api/v2/torrents/info', { filter: 'seeding' }, { maxBytes: BIG })]);
      if (!Array.isArray(dl) || !Array.isArray(seed)) throw unexpected('qBittorrent');
      const active = dl.filter((t) => ACTIVE.has(t.state)).length;
      return { data: { down, up, active, seeding: seed.length, total: null, free: null }, badge: active };
    }
    const list = await api(ctx, 'api/v2/torrents/info', { filter: 'downloading', sort: 'dlspeed', reverse: 'true' });
    if (!Array.isArray(list)) throw unexpected('qBittorrent');
    const items = sortItems(list.map((t) => ({
      name: trimName(t.name),
      progress: clamp01(num(t.progress)),
      down: num(t.dlspeed) || 0,
      up: num(t.upspeed) || 0,
      eta: etaOrNull(t.eta),
      state: stateOf(t.state),
    })));
    const active = list.filter((t) => ACTIVE.has(t.state)).length;
    return { data: { down, up, active, items }, badge: active };
  },
  demo(view) {
    if (view === 'overview') return { down: 10500000, up: 1700000, active: 3, seeding: 24, total: null, free: null };
    return {
      down: 10500000, up: 1700000, active: 3,
      items: [
        { name: 'ubuntu-24.04.2-desktop-amd64.iso', progress: 0.42, down: 6400000, up: 120000, eta: 420, state: 'ok' },
        { name: 'archlinux-2026.11.01-x86_64.iso', progress: 0.81, down: 3100000, up: 0, eta: 95, state: 'ok' },
        { name: 'Big.Buck.Bunny.2008.2160p', progress: 0.1, down: 1000000, up: 0, eta: 3600, state: 'ok' },
        { name: 'debian-12.9.0-netinst.iso', progress: 0.9, down: 0, up: 0, eta: null, state: 'warn' },
      ],
    };
  },
};
