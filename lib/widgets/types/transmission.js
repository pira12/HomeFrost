// Transmission RPC (legacy protocol, still accepted by 4.x): https://github.com/transmission/transmission/blob/main/docs/rpc-spec.md
import { joinUrl } from '../http.js';
import { pauseResume } from '../actions.js';
import { VIEWS, SIZES, num, unexpected, etaOrNull, clamp01, secretOf, sortItems, trimName } from './_downloads.js';

const sessionIds = new WeakMap(); // per-widget Http -> X-Transmission-Session-Id
const DOWNLOADING = 4;
const QUEUED_DL = 3;

async function rpc({ http, config, secrets }, method, args = {}) {
  const url = joinUrl(config.url, 'transmission/rpc');
  const pass = secretOf(secrets, 'password');
  const auth = config.username ? { type: 'basic', user: config.username, pass } : undefined;
  const send = () => http.post(url, { method, arguments: args }, { auth, as: 'text', okStatus: [409], headers: sessionIds.has(http) ? { 'x-transmission-session-id': sessionIds.get(http) } : {} });
  let res = await send();
  if (res.status === 409) {
    const id = res.headers['x-transmission-session-id'];
    if (!id) throw unexpected('Transmission');
    sessionIds.set(http, id);
    res = await send();
  }
  let d = res.data;
  if (typeof d === 'string') { try { d = JSON.parse(d); } catch { throw unexpected('Transmission'); } }
  if (!d || d.result !== 'success' || typeof d.arguments !== 'object' || d.arguments === null) throw unexpected('Transmission');
  return d.arguments;
}

export default {
  id: 'transmission',
  name: 'Transmission',
  category: 'Downloads',
  icon: 'transmission',
  description: 'Live speeds and progress of your torrents.',
  fields: [
    { key: 'url', label: 'URL', type: 'url', required: true, placeholder: 'http://192.168.1.10:9091', help: 'Address of Transmission (without /transmission/rpc).' },
    { key: 'username', label: 'Username', type: 'text', help: 'Only if RPC authentication is on: Transmission → Preferences → Remote / settings.json "rpc-username".' },
    { key: 'password', label: 'Password', type: 'secret', help: 'The RPC password ("rpc-password" in settings.json).' },
  ],
  views: VIEWS,
  sizes: SIZES,
  badge: 'Downloads in progress',
  interval: 15,
  // torrent-stop / torrent-start without ids act on every torrent
  actions: pauseResume({ what: 'all torrents', timed: false, pause: (ctx) => rpc(ctx, 'torrent-stop'), resume: (ctx) => rpc(ctx, 'torrent-start') }),
  async fetch(ctx) {
    if (ctx.view === 'overview') {
      const stats = await rpc(ctx, 'session-stats');
      const [list, session] = await Promise.all([rpc(ctx, 'torrent-get', { fields: ['status'] }), rpc(ctx, 'session-get', { fields: ['download-dir'] })]);
      if (!Array.isArray(list.torrents)) throw unexpected('Transmission');
      let free = null;
      if (typeof session['download-dir'] === 'string') free = num((await rpc(ctx, 'free-space', { path: session['download-dir'] }))['size-bytes']);
      const active = list.torrents.filter((t) => t.status === DOWNLOADING).length;
      const seeding = list.torrents.filter((t) => t.status === 5 || t.status === 6).length;
      return { data: { down: num(stats.downloadSpeed), up: num(stats.uploadSpeed), active, seeding, total: num(stats.torrentCount), free }, badge: active };
    }
    const list = await rpc(ctx, 'torrent-get', { fields: ['name', 'percentDone', 'rateDownload', 'rateUpload', 'eta', 'status'] });
    const sess = await rpc(ctx, 'session-stats');
    if (!Array.isArray(list.torrents)) throw unexpected('Transmission');
    const wanted = list.torrents.filter((t) => t.status === DOWNLOADING || t.status === QUEUED_DL);
    const items = sortItems(wanted.map((t) => {
      const down = num(t.rateDownload) || 0;
      return {
        name: trimName(t.name),
        progress: clamp01(num(t.percentDone)),
        down,
        up: num(t.rateUpload) || 0,
        eta: etaOrNull(t.eta),
        state: t.status === QUEUED_DL ? 'idle' : down > 0 ? 'ok' : 'warn',
      };
    }));
    const active = wanted.filter((t) => t.status === DOWNLOADING).length;
    return { data: { down: num(sess.downloadSpeed), up: num(sess.uploadSpeed), active, items }, badge: active };
  },
  demo(view) {
    if (view === 'overview') return { down: 7300000, up: 410000, active: 2, seeding: 18, total: 31, free: 812000000000 };
    return {
      down: 7300000, up: 410000, active: 2,
      items: [
        { name: 'ubuntu-24.04.2-live-server-amd64.iso', progress: 0.5, down: 5000000, up: 10000, eta: 300, state: 'ok' },
        { name: 'Sintel.2010.1080p', progress: 0.23, down: 2300000, up: 0, eta: 1210, state: 'ok' },
        { name: 'queued-iso', progress: 0, down: 0, up: 0, eta: null, state: 'idle' },
      ],
    };
  },
};
