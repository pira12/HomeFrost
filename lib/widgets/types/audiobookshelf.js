// Audiobookshelf (https://www.audiobookshelf.org): libraries and who is listening.
import { WidgetError, joinUrl } from '../http.js';
import { text, num } from '../sanitize.js';

export default {
  id: 'audiobookshelf',
  name: 'Audiobookshelf',
  category: 'Media',
  icon: 'audiobookshelf',
  description: 'Books and podcasts per library, and who is listening right now.',
  fields: [
    { key: 'url', label: 'URL', type: 'url', required: true, placeholder: 'http://192.168.1.2:13378' },
    { key: 'token', label: 'API token', type: 'secret', required: true, help: 'Settings → Users → your user → API token (an admin user, to see who is listening).' },
  ],
  views: { libraries: 'Libraries', listening: 'Listening now' },
  sizes: ['small', 'medium', 'large'],
  badge: 'People listening',
  interval: 60,
  async fetch({ view, config, secrets, http }) {
    const auth = { type: 'bearer', token: secrets.token };
    const get = async (p) => (await http.get(joinUrl(config.url, p), { auth })).data;
    const online = await get('api/users/online').catch(() => null);
    const sessions = Array.isArray(online?.openSessions) ? online.openSessions : [];
    if (view === 'listening') {
      return { data: { sessions: sessions.slice(0, 12).map((s) => ({
        title: text(s.displayTitle, 160), author: text(s.displayAuthor, 120), user: text(s.user?.username, 60),
        progress: num(s.duration) > 0 ? Math.min(1, (num(s.currentTime) ?? 0) / num(s.duration)) : null,
      })) }, badge: sessions.length };
    }
    const libs = await get('api/libraries');
    const list = Array.isArray(libs?.libraries) ? libs.libraries : Array.isArray(libs) ? libs : null;
    if (!list) throw new WidgetError('Audiobookshelf returned unexpected data');
    const stats = await Promise.all(list.slice(0, 10).map((l) => get(`api/libraries/${encodeURIComponent(l.id)}/stats`).catch(() => null)));
    return { data: { libraries: list.slice(0, 10).map((l, i) => ({
      name: text(l.name, 80), type: l.mediaType === 'podcast' ? 'podcast' : 'book',
      items: num(stats[i]?.totalItems), authors: num(stats[i]?.totalAuthors), duration: num(stats[i]?.totalDuration), size: num(stats[i]?.totalSize),
    })) }, badge: sessions.length };
  },
  demo(view) {
    if (view === 'listening') return { sessions: [{ title: 'Project Hail Mary', author: 'Andy Weir', user: 'maya', progress: 0.62 }] };
    return { libraries: [
      { name: 'Audiobooks', type: 'book', items: 412, authors: 233, duration: 4.1e6, size: 610e9 },
      { name: 'Podcasts', type: 'podcast', items: 38, authors: 0, duration: 1.2e6, size: 120e9 },
    ] };
  },  // GET /api/libraries/<id>/search?q=…: books and podcasts by title or author, in the first few libraries
  search: {
    async run({ config, secrets, http, image }, term) {
      const auth = { type: 'bearer', token: secrets.token };
      const get = async (p, q) => (await http.get(joinUrl(config.url, p, q), { auth })).data;
      const libs = await get('api/libraries');
      const list = (Array.isArray(libs?.libraries) ? libs.libraries : Array.isArray(libs) ? libs : []).filter((l) => typeof l?.id === 'string').slice(0, 4);
      const found = await Promise.all(list.map((l) => get(`api/libraries/${encodeURIComponent(l.id)}/search`, { q: term, limit: 6 }).catch(() => null)));
      return found.flatMap((r) => [...(Array.isArray(r?.book) ? r.book : []), ...(Array.isArray(r?.podcast) ? r.podcast : [])])
        .map((x) => x?.libraryItem).filter((it) => it && typeof it.id === 'string')
        .map((it) => {
          const m = it.media?.metadata || {};
          return {
            title: m.title, subtitle: m.authorName || m.author || '', url: joinUrl(config.url, `item/${encodeURIComponent(it.id)}`),
            image: image(joinUrl(config.url, `api/items/${encodeURIComponent(it.id)}/cover`, { width: 120 }), { headers: { authorization: `Bearer ${secrets.token}` } }),
          };
        });
    },
    demo: [{ title: 'Project Hail Mary', subtitle: 'Andy Weir' }, { title: 'Dune', subtitle: 'Frank Herbert' }, { title: 'The Martian', subtitle: 'Andy Weir' }],
  },
};
