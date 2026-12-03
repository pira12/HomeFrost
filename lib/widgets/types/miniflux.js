// Miniflux: how much is unread, and the newest unread articles. API key: Settings → API Keys.
import { joinUrl, WidgetError } from '../http.js';

const sum = (o) => Object.values(o && typeof o === 'object' ? o : {}).reduce((a, b) => a + (Number(b) || 0), 0);
const plain = (s) => String(s ?? '').replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim();

export default {
  id: 'miniflux',
  name: 'Miniflux',
  category: 'Other',
  icon: 'miniflux',
  description: 'Unread articles from your Miniflux feed reader.',
  fields: [
    { key: 'url', label: 'URL', type: 'url', required: true, placeholder: 'http://miniflux:8080' },
    { key: 'apiKey', label: 'API key', type: 'secret', required: true, help: 'Miniflux → Settings → API Keys → Create a new API key' },
    { key: 'limit', label: 'Number of articles', type: 'number', default: 10, min: 1, max: 30 },
  ],
  views: { unread: 'Unread articles', summary: 'Summary' },
  sizes: ['small', 'medium', 'large'],
  badge: 'Unread articles',
  interval: 300,
  minInterval: 60,
  async fetch({ view, config, secrets, http }) {
    const auth = { type: 'header', name: 'X-Auth-Token', value: secrets.apiKey };
    const get = async (path, query) => {
      try { return (await http.get(joinUrl(config.url, `v1/${path}`, query), { auth })).data; } catch (e) {
        if (e.status === 401 || e.status === 403) throw new WidgetError('Miniflux did not accept the API key', { status: e.status });
        throw e;
      }
    };
    const counters = await get('feeds/counters');
    if (!counters || typeof counters !== 'object') throw new WidgetError('Miniflux returned unexpected data');
    const unread = sum(counters.unreads);
    const data = { unread, read: sum(counters.reads), feeds: Object.keys(counters.unreads || {}).length, items: [] };
    if (view !== 'summary') {
      const limit = Math.max(1, Math.min(30, Number(config.limit) || 10));
      const r = await get('entries', { status: 'unread', order: 'published_at', direction: 'desc', limit });
      const base = String(config.url).replace(/\/+$/, '');
      data.items = (Array.isArray(r?.entries) ? r.entries : []).slice(0, limit).map((e) => ({
        title: plain(e.title).slice(0, 200) || 'Untitled',
        source: plain(e.feed?.title).slice(0, 80),
        date: String(e.published_at || ''),
        link: Number.isInteger(e.id) && Number.isInteger(e.feed_id) ? `${base}/feed/${e.feed_id}/entry/${e.id}` : String(e.url || ''),
      }));
    }
    return { data, badge: unread };
  },
  demo(view) {
    const ago = (h) => new Date(Date.now() - h * 3600e3).toISOString();
    const items = [
      { title: 'A practical guide to ZFS snapshots', source: 'Homelab weekly', date: ago(1), link: 'https://example.com/1' },
      { title: 'Release notes: Jellyfin 10.11', source: 'Jellyfin', date: ago(4), link: 'https://example.com/2' },
      { title: 'Why my Raspberry Pi runs cooler now', source: 'Tinkering', date: ago(9), link: 'https://example.com/3' },
      { title: 'The quiet rise of local-first apps', source: 'Long reads', date: ago(26), link: 'https://example.com/4' },
    ];
    return { unread: 37, read: 2841, feeds: 24, items: view === 'summary' ? [] : items };
  },
};
