// News feeds: RSS, Atom and JSON Feed, merged newest first.
import { WidgetError } from '../http.js';
import { parseFeed } from '../feed.js';

const MAX_FEEDS = 10;

export default {
  id: 'rss',
  name: 'RSS feeds',
  category: 'Built-in',
  icon: 'builtin:rss',
  description: 'Latest posts from RSS, Atom or JSON feeds: news, blogs, release notes.',
  builtin: true,
  fields: [
    { key: 'feeds', label: 'Feeds', type: 'list', addLabel: 'Add feed', help: 'Up to 10. HomeFrost\'s server fetches them, so your browser never contacts the sites.', itemFields: [
      { key: 'url', label: 'Feed URL', type: 'url', required: true, placeholder: 'https://example.com/feed.xml' },
      { key: 'label', label: 'Name', type: 'text', placeholder: 'Optional' },
    ] },
    { key: 'limit', label: 'Number of items', type: 'number', default: 10, min: 1, max: 30 },
    { key: 'showSource', label: 'Show which feed each item is from', type: 'boolean', default: true },
  ],
  validate(config) {
    const n = Array.isArray(config.feeds) ? config.feeds.length : 0;
    if (!n) return ['Add at least one feed'];
    return n > MAX_FEEDS ? [`You can add at most ${MAX_FEEDS} feeds`] : [];
  },
  views: { list: 'Latest' },
  sizes: ['small', 'medium', 'large'],
  interval: 900,
  minInterval: 300,
  async fetch({ config, http }) {
    const feeds = (Array.isArray(config.feeds) ? config.feeds : []).slice(0, MAX_FEEDS);
    const results = await Promise.allSettled(feeds.map(async (f) => {
      const res = await http.get(f.url, { as: 'text', maxBytes: 3 * 1024 * 1024, headers: { accept: 'application/rss+xml, application/atom+xml, application/feed+json, application/xml;q=0.9, */*;q=0.5' } });
      const feed = parseFeed(res.data, f.url);
      return feed.items.map((i) => ({ ...i, source: f.label || feed.title || new URL(f.url).hostname }));
    }));
    const ok = results.filter((r) => r.status === 'fulfilled');
    if (!ok.length) {
      const first = results.find((r) => r.status === 'rejected')?.reason;
      throw first instanceof WidgetError ? first : new WidgetError(first?.message ? `Could not read the feed: ${first.message}` : 'Could not read any feed');
    }
    const limit = Math.max(1, Math.min(30, Number(config.limit) || 10));
    const items = ok.flatMap((r) => r.value)
      .sort((a, b) => (b.date || '').localeCompare(a.date || ''))
      .slice(0, limit)
      .map((i) => ({ title: i.title, link: i.link, date: i.date, source: config.showSource === false ? '' : i.source }));
    return { data: { items, failed: results.length - ok.length } };
  },
  demo() {
    const ago = (h) => new Date(Date.now() - h * 3600e3).toISOString();
    return { failed: 0, items: [
      { title: 'Jellyfin 10.11 released with a faster library scanner', link: 'https://jellyfin.org/', date: ago(2), source: 'Jellyfin' },
      { title: 'Self-hosting weekly: backups you can actually restore', link: 'https://selfh.st/', date: ago(5), source: 'selfh.st' },
      { title: 'Proxmox VE 9.1: what\'s new', link: 'https://www.proxmox.com/', date: ago(20), source: 'Proxmox' },
      { title: 'Home Assistant 2026.12 release party', link: 'https://www.home-assistant.io/', date: ago(30), source: 'Home Assistant' },
      { title: 'Immich now supports shared albums with links', link: 'https://immich.app/', date: ago(52), source: 'Immich' },
    ] };
  },
};
