// NZBGet JSON-RPC API: https://nzbget.com/documentation/api/  (POST /jsonrpc, basic auth, positional params)
import { joinUrl } from '../http.js';
import { pauseResume } from '../actions.js';
import { VIEWS, SIZES, num, unexpected, clamp01, secretOf, sortItems, trimName } from './_downloads.js';

const MB = 1048576;
const IDLE = new Set(['QUEUED', 'PAUSED', 'PP_QUEUED']);
const ACTIVE = new Set(['DOWNLOADING', 'FETCHING']);

async function rpc({ http, config, secrets }, method, params = []) {
  const pass = secretOf(secrets, 'password');
  const user = config.username || (pass ? 'nzbget' : ''); // NZBGet's default ControlUsername
  const auth = user ? { type: 'basic', user, pass } : undefined;
  const res = await http.post(joinUrl(config.url, 'jsonrpc'), { method, params, id: 1 }, { auth });
  const d = res.data;
  if (!d || d.error || d.result === undefined || d.result === null) throw unexpected('NZBGet');
  return d.result;
}

export default {
  id: 'nzbget',
  name: 'NZBGet',
  category: 'Downloads',
  icon: 'nzbget',
  description: 'Usenet download speed, queue and progress.',
  fields: [
    { key: 'url', label: 'URL', type: 'url', required: true, placeholder: 'http://192.168.1.10:6789', help: 'Address of the NZBGet web interface.' },
    { key: 'username', label: 'Username', type: 'text', placeholder: 'nzbget', help: 'NZBGet → Settings → Security → ControlUsername (default "nzbget").' },
    { key: 'password', label: 'Password', type: 'secret', help: 'NZBGet → Settings → Security → ControlPassword (default "tegbzn6789").' },
  ],
  views: VIEWS,
  sizes: SIZES,
  badge: 'Downloads in progress',
  interval: 15,
  // pausedownload, then scheduleresume(seconds) for a timed pause
  actions: pauseResume({
    what: 'downloads',
    pause: async (ctx, minutes) => { await rpc(ctx, 'pausedownload'); if (minutes) await rpc(ctx, 'scheduleresume', [minutes * 60]); },
    resume: (ctx) => rpc(ctx, 'resumedownload'),
  }),
  async fetch(ctx) {
    const [st, groups] = await Promise.all([rpc(ctx, 'status'), rpc(ctx, 'listgroups', [0])]);
    if (typeof st !== 'object' || !Array.isArray(groups)) throw unexpected('NZBGet');
    const rate = num(st.DownloadRate) ?? 0;
    const paused = st.DownloadPaused === true;
    const down = paused ? 0 : rate;
    const downloading = groups.filter((g) => ACTIVE.has(g.Status));
    const active = downloading.length;
    if (ctx.view === 'overview') {
      let free = num(st.FreeDiskSpaceMB);
      free = free === null ? null : free * MB;
      return { data: { down, up: null, active, total: groups.length, free }, badge: active };
    }
    const items = sortItems(groups.map((g) => {
      const size = num(g.FileSizeMB) || 0;
      const left = num(g.RemainingSizeMB) || 0;
      const isActive = ACTIVE.has(g.Status);
      return {
        name: trimName(g.NZBName),
        progress: size > 0 ? clamp01(1 - left / size) : 0,
        down: isActive && active === 1 ? down : null,
        up: null,
        // the global rate is shared by all active items, so with several this is a rough estimate
        eta: isActive && down > 0 ? Math.round((left * MB) / down) : null,
        state: IDLE.has(g.Status) ? 'idle' : 'ok',
      };
    }));
    return { data: { down, up: null, active, items }, badge: active };
  },
  demo(view) {
    if (view === 'overview') return { down: 5242880, up: null, active: 1, total: 3, free: 107374182400 };
    return {
      down: 5242880, up: null, active: 1,
      items: [
        { name: 'Some.Show.S02E03.1080p', progress: 0.75, down: 5242880, up: null, eta: 100, state: 'ok' },
        { name: 'Queued.Movie.2026', progress: 0, down: null, up: null, eta: null, state: 'idle' },
        { name: 'Paused.Release', progress: 0.1, down: null, up: null, eta: null, state: 'idle' },
      ],
    };
  },
};
