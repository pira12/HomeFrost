// Tautulli (https://tautulli.com): Plex activity and recently added media.
import { WidgetError, joinUrl } from '../http.js';
import { text, num } from '../sanitize.js';

export default {
  id: 'tautulli',
  name: 'Tautulli',
  category: 'Media',
  icon: 'tautulli',
  description: 'Who is streaming from Plex right now, bandwidth, and recently added media.',
  fields: [
    { key: 'url', label: 'URL', type: 'url', required: true, placeholder: 'http://192.168.1.2:8181' },
    { key: 'apiKey', label: 'API key', type: 'secret', required: true, help: 'Tautulli → Settings → Web Interface → API key.' },
  ],
  views: { activity: 'Activity', recent: 'Recently added' },
  sizes: ['small', 'medium', 'large'],
  badge: 'Active streams',
  interval: 15,
  async fetch({ view, config, secrets, http, image }) {
    const call = async (cmd, query = {}) => {
      const r = (await http.get(joinUrl(config.url, 'api/v2', { cmd, ...query }), { auth: { type: 'query', name: 'apikey', value: secrets.apiKey } })).data;
      if (!r || !r.response || r.response.result !== 'success') throw new WidgetError(r?.response?.message ? `Tautulli: ${String(r.response.message).slice(0, 120)}` : 'Tautulli returned unexpected data');
      return r.response.data;
    };
    const thumb = (path) => (path ? image(joinUrl(config.url, 'api/v2', { cmd: 'pms_image_proxy', img: path, width: 150, height: 225, apikey: secrets.apiKey })) : null);
    const act = await call('get_activity');
    const streams = num(act?.stream_count) ?? 0;
    if (view === 'recent') {
      const rec = await call('get_recently_added', { count: 12 });
      const list = Array.isArray(rec?.recently_added) ? rec.recently_added : [];
      return { data: { items: list.slice(0, 12).map((i) => ({
        title: text(i.grandparent_title || i.parent_title || i.title, 120),
        subtitle: i.media_type === 'episode' ? text(`S${i.parent_media_index}E${i.media_index} · ${i.title}`, 120) : text(i.year, 10),
        added: num(i.added_at), image: thumb(i.grandparent_thumb || i.thumb),
      })) }, badge: streams };
    }
    const sessions = Array.isArray(act?.sessions) ? act.sessions : [];
    return { data: {
      streams, direct: num(act.stream_count_direct_play) ?? 0, transcodes: num(act.stream_count_transcode) ?? 0,
      bandwidth: num(act.total_bandwidth), // kbit/s
      sessions: sessions.slice(0, 12).map((s) => ({
        title: text(s.grandparent_title || s.title, 120),
        subtitle: s.media_type === 'episode' ? text(`S${s.parent_media_index}E${s.media_index} · ${s.title}`, 120) : text(s.year, 10),
        user: text(s.friendly_name || s.user, 60), player: text(s.player, 60), progress: (num(s.progress_percent) ?? 0) / 100,
        paused: s.state === 'paused', transcode: s.transcode_decision === 'transcode', image: thumb(s.grandparent_thumb || s.thumb),
      })),
    }, badge: streams };
  },
  demo(view) {
    if (view === 'recent') return { items: [
      { title: 'Severance', subtitle: 'S3E4 · Cold Harbor', added: Date.now() / 1000 - 3600, image: null },
      { title: 'Dune: Part Two', subtitle: '2024', added: Date.now() / 1000 - 86400, image: null },
      { title: 'The Bear', subtitle: 'S4E1 · Groundhog', added: Date.now() / 1000 - 2 * 86400, image: null },
    ] };
    return { streams: 2, direct: 1, transcodes: 1, bandwidth: 24300, sessions: [
      { title: 'Severance', subtitle: 'S3E2 · Goodbye, Mrs. Selvig', user: 'maya', player: 'Living Room TV', progress: 0.41, paused: false, transcode: false, image: null },
      { title: 'Dune: Part Two', subtitle: '2024', user: 'jonas', player: 'iPhone', progress: 0.73, paused: true, transcode: true, image: null },
    ] };
  },
};
