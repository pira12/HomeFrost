// Plex Media Server. Auth: X-Plex-Token header, Accept: application/json.
import { joinUrl, WidgetError } from '../http.js';
import { mediaDemo, mediaSearchDemo } from './_media-demo.js';

const KINDS = { movie: 'Movie', show: 'Series', artist: 'Artist', album: 'Album', collection: 'Collection' };
const machines = new Map();   // server URL -> machineIdentifier, which Plex Web needs in its links


const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const bad = () => new WidgetError('Plex returned unexpected data');

export default {
  id: 'plex', name: 'Plex', category: 'Media', icon: 'plex',
  description: 'Who is watching what, library counts and recent additions.',
  fields: [
    { key: 'url', label: 'Server URL', type: 'url', required: true, placeholder: 'http://plex.lan:32400' },
    { key: 'token', label: 'Plex token', type: 'secret', required: true, help: 'Plex Web → any item → ⋯ → Get Info → View XML; copy X-Plex-Token from the URL.' },
  ],
  views: { 'now-playing': 'Now playing', library: 'Library', recent: 'Recently added' },
  sizes: ['small', 'medium', 'large'],
  badge: 'Active streams',
  interval: 15,
  async fetch(ctx) {
    const headers = { 'X-Plex-Token': ctx.secrets.token, Accept: 'application/json' };
    const call = async (path, query) => {
      const { data } = await ctx.http.get(joinUrl(ctx.config.url, path, query), { headers });
      if (!data || typeof data.MediaContainer !== 'object' || data.MediaContainer === null) throw bad();
      return data.MediaContainer;
    };
    const poster = (m, ...keys) => {
      const p = keys.map((k) => m[k]).find((v) => typeof v === 'string' && v.startsWith('/library/'));
      // a small poster from Plex's photo transcoder instead of the full-size original
      return p ? ctx.image(joinUrl(ctx.config.url, '/photo/:/transcode', { width: 240, height: 360, minSize: 1, upscale: 1, url: p }), { headers }) : null;
    };
    const thumbKeys = (m) => [m.type === 'episode' ? 'grandparentThumb' : 'thumb', 'thumb'];
    const heading = (m) => (m.type === 'episode' ? m.grandparentTitle || m.title : m.title) || 'Unknown';
    const sub = (m) => {
      if (m.type === 'episode') return (m.parentIndex != null && m.index != null ? `S${m.parentIndex}E${m.index} · ` : '') + (m.title || '');
      return m.year ? String(m.year) : '';
    };

    const sess = await call('/status/sessions');
    const active = Array.isArray(sess.Metadata) ? sess.Metadata : [];
    const badge = active.length;

    if (ctx.view === 'library') {
      const secs = await call('/library/sections');
      const dirs = (Array.isArray(secs.Directory) ? secs.Directory : []).filter((d) => /^[0-9]+$/.test(String(d.key))).slice(0, 20);
      const total = async (key, type) => {
        const q = { 'X-Plex-Container-Start': 0, 'X-Plex-Container-Size': 0 };
        if (type) q.type = type;
        const c = await call(`/library/sections/${key}/all`, q);
        return num(c.totalSize ?? c.size);
      };
      const sum = { Movies: 0, Series: 0, Episodes: 0 };
      await Promise.all(dirs.map(async (d) => {
        if (d.type === 'movie') sum.Movies += await total(d.key);
        else if (d.type === 'show') {
          const [s, e] = await Promise.all([total(d.key), total(d.key, 4)]);
          sum.Series += s; sum.Episodes += e;
        }
      }));
      return { data: { counts: Object.entries(sum).map(([label, value]) => ({ label, value })) }, badge };
    }
    if (ctx.view === 'recent') {
      const c = await call('/library/recentlyAdded', { 'X-Plex-Container-Start': 0, 'X-Plex-Container-Size': 20 });
      const items = (Array.isArray(c.Metadata) ? c.Metadata : []).slice(0, 20).map((m) => ({
        title: heading(m), subtitle: sub(m), image: poster(m, ...thumbKeys(m)),
        added: m.addedAt ? new Date(num(m.addedAt) * 1000).toISOString() : null,
      }));
      return { data: { items }, badge };
    }
    const list = active.slice(0, 20).map((m) => {
      const dec = m.TranscodeSession?.videoDecision || m.Media?.[0]?.Part?.[0]?.decision;
      const st = m.Player?.state;
      return {
        user: m.User?.title || 'Unknown',
        device: m.Player?.title || m.Player?.product || '',
        title: heading(m), subtitle: sub(m),
        image: poster(m, ...thumbKeys(m)),
        progress: num(m.duration) > 0 ? Math.min(1, num(m.viewOffset) / num(m.duration)) : null,
        remaining: num(m.duration) > 0 ? Math.max(0, Math.round((num(m.duration) - num(m.viewOffset)) / 1000)) : null,
        state: st === 'paused' ? 'paused' : st === 'buffering' ? 'buffering' : 'playing',
        method: dec === 'transcode' ? 'Transcode' : dec === 'copy' ? 'Direct stream' : 'Direct play',
      };
    });
    return { data: { streams: badge, sessions: list }, badge };
  },
  demo: mediaDemo,
  // GET /hubs/search?query=…: Plex's own search, grouped in hubs (movies, shows, …)
  search: {
    async run(ctx, term) {
      const headers = { 'X-Plex-Token': ctx.secrets.token, Accept: 'application/json' };
      const get = async (path, query) => (await ctx.http.get(joinUrl(ctx.config.url, path, query), { headers })).data?.MediaContainer;
      const c = await get('/hubs/search', { query: term, limit: 6 });
      if (!c || typeof c !== 'object') throw bad();
      let machine = machines.get(ctx.config.url);
      if (!machine) {
        machine = String((await get('/identity').catch(() => null))?.machineIdentifier || '');
        if (/^[a-z0-9]{8,64}$/i.test(machine)) { if (machines.size > 20) machines.clear(); machines.set(ctx.config.url, machine); } else machine = '';
      }
      const found = (Array.isArray(c.Hub) ? c.Hub : []).filter((h) => KINDS[h?.type]).flatMap((h) => (Array.isArray(h.Metadata) ? h.Metadata : []));
      return found.slice(0, 6).map((m) => ({
        title: m.title, subtitle: [KINDS[m.type], m.year || m.parentTitle].filter(Boolean).join(' · '),
        url: machine && typeof m.key === 'string' && m.key.startsWith('/library/')
          ? `${joinUrl(ctx.config.url, '/web/index.html')}#!/server/${machine}/details?key=${encodeURIComponent(m.key)}` : '',
        image: typeof m.thumb === 'string' && m.thumb.startsWith('/library/')
          ? ctx.image(joinUrl(ctx.config.url, '/photo/:/transcode', { width: 120, height: 180, minSize: 1, upscale: 1, url: m.thumb }), { headers }) : null,
      }));
    },
    demo: mediaSearchDemo,
  },
};
