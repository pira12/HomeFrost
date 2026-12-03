// Hacker News: the front page, the newest stories or the best ones, from the public Algolia API. No key needed.
import { WidgetError } from '../http.js';

const API = 'https://hn.algolia.com/api/v1/';
const hostOf = (u) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return ''; } };

export default {
  id: 'hackernews',
  name: 'Hacker News',
  category: 'Other',
  icon: 'builtin:rss',
  description: 'Stories from Hacker News: the front page, the newest or the best.',
  builtin: true,
  fields: [
    { key: 'sort', label: 'Stories', type: 'select', default: 'top', options: [
      { value: 'top', label: 'Front page' }, { value: 'new', label: 'Newest' }, { value: 'best', label: 'Best (200+ points)' },
    ] },
    { key: 'limit', label: 'Number of stories', type: 'number', default: 10, min: 1, max: 30 },
    { key: 'comments', label: 'Open the discussion instead of the article', type: 'boolean', default: false },
  ],
  views: { stories: 'Stories' },
  sizes: ['small', 'medium', 'large'],
  interval: 600,
  minInterval: 300,
  async fetch({ config, http }) {
    const limit = Math.max(1, Math.min(30, Number(config.limit) || 10));
    const url = config.sort === 'new' ? `${API}search_by_date?tags=story&hitsPerPage=${limit}`
      : config.sort === 'best' ? `${API}search?tags=story&numericFilters=points%3E200&hitsPerPage=${limit}`
        : `${API}search?tags=front_page&hitsPerPage=${limit}`;
    const d = (await http.get(url)).data;
    if (!d || !Array.isArray(d.hits)) throw new WidgetError('Hacker News returned unexpected data');
    const items = d.hits.filter((h) => h && /^\d+$/.test(String(h.objectID)) && h.title).slice(0, limit).map((h) => {
      const discussion = `https://news.ycombinator.com/item?id=${h.objectID}`;
      const article = /^https?:\/\//i.test(String(h.url || '')) ? String(h.url) : '';
      return {
        title: String(h.title).slice(0, 200), points: Number(h.points) || 0, comments: Number(h.num_comments) || 0,
        site: hostOf(article), date: String(h.created_at || ''), link: config.comments || !article ? discussion : article,
      };
    });
    return { data: { items } };
  },
  demo() {
    const ago = (h) => new Date(Date.now() - h * 3600e3).toISOString();
    return { items: [
      { title: 'Show HN: I replaced my NAS with three Raspberry Pis', points: 412, comments: 198, site: 'example.com', date: ago(3), link: 'https://news.ycombinator.com/' },
      { title: 'The case for boring technology, ten years on', points: 288, comments: 140, site: 'example.org', date: ago(6), link: 'https://news.ycombinator.com/' },
      { title: 'SQLite is the most deployed database in the world', points: 251, comments: 96, site: 'sqlite.org', date: ago(9), link: 'https://news.ycombinator.com/' },
      { title: 'How we cut our cloud bill by moving home', points: 199, comments: 220, site: 'example.net', date: ago(12), link: 'https://news.ycombinator.com/' },
    ] };
  },
};
