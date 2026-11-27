// Seerr / Overseerr / Jellyseerr (API-compatible), X-Api-Key on /api/v1.
import { WidgetError, joinUrl } from '../http.js';

const REQ_STATUS = { 1: 'pending', 2: 'approved', 3: 'declined' };
const STATE = { pending: 'warn', approved: 'ok', declined: 'error' };

// Request objects carry only a TMDB id, so titles are looked up per media item and cached.
const titles = new Map();
const cacheKey = (base, type, id) => `${base}|${type}|${id}`;
function remember(k, v) {
  if (titles.size >= 500) titles.delete(titles.keys().next().value);
  titles.set(k, v);
}

const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const day = (n) => new Date(Date.now() - n * 86400000).toISOString();

export default {
  id: 'seerr',
  name: 'Seerr',
  category: 'Media',
  icon: 'overseerr',
  description: 'Media requests from Seerr, Overseerr or Jellyseerr: pending and approved.',
  fields: [
    { key: 'url', label: 'URL', type: 'url', required: true, placeholder: 'http://seerr:5055', help: 'Address of your Seerr, Overseerr or Jellyseerr instance.' },
    { key: 'apiKey', label: 'API key', type: 'secret', required: true, help: 'Settings → General → API Key (in Seerr, Overseerr or Jellyseerr)' },
    { key: 'posters', label: 'Show posters', type: 'boolean', default: false, help: 'Loads posters through your instance\'s image proxy. Needs Settings → General → "Enable Image Caching" to be on.' },
  ],
  views: { requests: 'Requests', stats: 'Stats' },
  sizes: ['small', 'medium', 'large'],
  badge: 'Pending requests',
  interval: 60,
  async fetch({ view, config, secrets, http, image }) {
    const key = secrets.apiKey;
    const auth = { type: 'header', name: 'X-Api-Key', value: key };
    const get = async (path, query) => (await http.get(joinUrl(config.url, `api/v1/${path}`, query), { auth })).data;
    const bad = () => new WidgetError('Seerr returned unexpected data');
    const count = await get('request/count');
    if (!count || typeof count !== 'object') throw bad();
    const c = Object.fromEntries(['total', 'movie', 'tv', 'pending', 'approved', 'declined', 'processing', 'available', 'completed'].map((k) => [k, num(count[k])]));
    const badge = c.pending;

    if (view === 'stats') return { data: c, badge };

    const list = async (filter, take) => {
      const d = await get('request', { take, skip: 0, filter, sort: 'added' });
      if (!d || !Array.isArray(d.results)) throw bad();
      return d.results;
    };
    const [pending, approved] = await Promise.all([list('pending', 8), list('approved', 6)]);
    const merged = [...pending, ...approved.filter((r) => !pending.some((p) => p.id === r.id))].slice(0, 12);

    const items = await Promise.all(merged.map(async (r) => {
      const type = r.type === 'tv' ? 'tv' : 'movie';
      const tmdb = r.media?.tmdbId;
      let info = null;
      if (Number.isInteger(tmdb)) {
        const k = cacheKey(config.url, type, tmdb);
        info = titles.get(k) || null;
        if (!info) {
          try {
            const d = await get(`${type}/${tmdb}`);
            info = { title: d.title || d.name || '', year: String(d.releaseDate || d.firstAirDate || '').slice(0, 4), poster: typeof d.posterPath === 'string' ? d.posterPath : '' };
            remember(k, info);
          } catch (e) {
            if (e.status === 401 || e.status === 403) throw e;
          }
        }
      }
      const status = REQ_STATUS[r.status] || 'pending';
      let img = null;
      if (config.posters && info?.poster && /^\/[\w.-]+$/.test(info.poster)) {
        img = image(joinUrl(config.url, `imageproxy/tmdb/t/p/w185${info.poster}`));
      }
      // never an email: Seerr's displayName itself falls back to the email when no username is set
      const name = [r.requestedBy?.displayName, r.requestedBy?.username].find((v) => typeof v === 'string' && v.trim() && !v.includes('@'));
      const who = r.requestedBy ? name || 'Someone' : '';
      return {
        title: info?.title || `${type === 'tv' ? 'Series' : 'Movie'} #${tmdb ?? '?'}`,
        subtitle: [info?.year, type === 'tv' ? 'Series' : 'Movie', who && `by ${who}`].filter(Boolean).join(' · '),
        status, state: STATE[status], date: r.createdAt || '', image: img,
      };
    }));
    return { data: { counts: { pending: c.pending, approved: c.approved, total: c.total }, items }, badge };
  },
  demo(view) {
    if (view === 'stats') return { total: 214, movie: 131, tv: 83, pending: 4, approved: 9, declined: 3, processing: 6, available: 188, completed: 190 };
    return {
      counts: { pending: 4, approved: 9, total: 214 },
      items: [
        { title: 'Dune: Part Two', subtitle: '2024 · Movie · by sam', status: 'pending', state: 'warn', date: day(0), image: null },
        { title: 'Shogun', subtitle: '2024 · Series · by alex', status: 'pending', state: 'warn', date: day(1), image: null },
        { title: 'Past Lives', subtitle: '2023 · Movie · by jo', status: 'pending', state: 'warn', date: day(2), image: null },
        { title: 'Arcane', subtitle: '2021 · Series · by sam', status: 'pending', state: 'warn', date: day(3), image: null },
        { title: 'Poor Things', subtitle: '2023 · Movie · by alex', status: 'approved', state: 'ok', date: day(4), image: null },
        { title: 'The Bear', subtitle: '2022 · Series · by jo', status: 'approved', state: 'ok', date: day(5), image: null },
      ],
    };
  },
};
