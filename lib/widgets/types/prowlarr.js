// Prowlarr (API v1, X-Api-Key): indexers and their failure status.
import { WidgetError, joinUrl } from '../http.js';

export default {
  id: 'prowlarr',
  name: 'Prowlarr',
  category: 'Media',
  icon: 'prowlarr',
  description: 'How many indexers are enabled, and which ones are failing.',
  fields: [
    { key: 'url', label: 'URL', type: 'url', required: true, placeholder: 'http://prowlarr:9696', help: 'Address of your Prowlarr instance, including any URL base.' },
    { key: 'apiKey', label: 'API key', type: 'secret', required: true, help: 'Prowlarr → Settings → General → Security → API Key' },
  ],
  views: { indexers: 'Indexers' },
  sizes: ['small', 'medium', 'large'],
  badge: 'Failing indexers',
  interval: 60,
  async fetch({ config, secrets, http }) {
    const auth = { type: 'header', name: 'X-Api-Key', value: secrets.apiKey };
    const get = async (path) => (await http.get(joinUrl(config.url, `api/v1/${path}`), { auth })).data;
    const indexers = await get('indexer');
    if (!Array.isArray(indexers)) throw new WidgetError('Prowlarr returned unexpected data');
    let statuses = [];
    try { const s = await get('indexerstatus'); if (Array.isArray(s)) statuses = s; } catch (e) { if (e.status === 401 || e.status === 403) throw e; }
    const now = Date.now();
    const failing = new Map();
    for (const s of statuses) {
      const till = Date.parse(s?.disabledTill);
      if (Number.isFinite(till) && till > now) failing.set(s.indexerId, till);
    }
    const items = indexers.map((i) => {
      const enabled = i.enable !== false;
      const bad = enabled && failing.has(i.id);
      return {
        name: String(i.name || 'Indexer'), protocol: i.protocol === 'usenet' || i.protocol === 'torrent' ? i.protocol : '',
        state: !enabled ? 'idle' : bad ? 'error' : 'ok',
        retryIn: bad ? Math.max(0, Math.round((failing.get(i.id) - now) / 1000)) : null,
      };
    });
    const rank = { error: 0, ok: 1, idle: 2 };
    items.sort((a, b) => rank[a.state] - rank[b.state] || a.name.localeCompare(b.name));
    const nFail = items.filter((i) => i.state === 'error').length;
    const nOn = items.filter((i) => i.state !== 'idle').length;
    return { data: { total: items.length, enabled: nOn, failing: nFail, items: items.slice(0, 50) }, badge: nFail };
  },
  demo() {
    const items = [
      { name: '1337x', protocol: 'torrent', state: 'error', retryIn: 5400 },
      { name: 'NZBgeek', protocol: 'usenet', state: 'ok', retryIn: null },
      { name: 'NZBFinder', protocol: 'usenet', state: 'ok', retryIn: null },
      { name: 'The Pirate Bay', protocol: 'torrent', state: 'ok', retryIn: null },
      { name: 'TorrentGalaxy', protocol: 'torrent', state: 'ok', retryIn: null },
      { name: 'YTS', protocol: 'torrent', state: 'ok', retryIn: null },
      { name: 'EZTV', protocol: 'torrent', state: 'idle', retryIn: null },
    ];
    return { total: 7, enabled: 6, failing: 1, items };
  },
};
