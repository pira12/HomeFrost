// Shared by the Jellyfin and Emby widgets (their APIs are near-identical). Auth: each passes its own header for the API key
// (Emby: X-Emby-Token; Jellyfin: Authorization: MediaBrowser Token="…", since newer Jellyfin turns the legacy headers off).
import { joinUrl, WidgetError } from '../http.js';

const TICKS_PER_SEC = 10_000_000;
const safeId = (v) => (typeof v === 'string' && /^[A-Za-z0-9-]{1,64}$/.test(v) ? v : null);
const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const bad = () => new WidgetError('Unexpected data from the server');

const KINDS = { Movie: 'Movie', Series: 'Series', MusicAlbum: 'Album', MusicArtist: 'Artist', Audio: 'Song', Book: 'Book', AudioBook: 'Audiobook', BoxSet: 'Collection' };

export const embyAuth = (key) => ({ 'X-Emby-Token': key });

export function makeMediaServer({ id, name, icon, prefix, keyHelp, description, demo, searchDemo, link, auth = embyAuth }) {
  const call = (ctx, path, query) => ctx.http.get(joinUrl(ctx.config.url, prefix + path, query), { headers: { ...auth(ctx.secrets.apiKey), Accept: 'application/json' } });
  const poster = (ctx, item) => {
    const type = item.Type;
    const src = type === 'Episode' ? (safeId(item.SeriesId) || safeId(item.Id)) : type === 'Audio' ? (safeId(item.AlbumId) || safeId(item.Id)) : safeId(item.Id);
    if (!src) return null;
    const url = joinUrl(ctx.config.url, `${prefix}/Items/${encodeURIComponent(src)}/Images/Primary`, { maxHeight: 160, quality: 80 });
    return ctx.image(url, { headers: auth(ctx.secrets.apiKey) });
  };
  const subtitle = (item) => {
    if (item.Type === 'Episode') {
      const se = item.ParentIndexNumber != null && item.IndexNumber != null ? `S${item.ParentIndexNumber}E${item.IndexNumber} · ` : '';
      return se + (item.Name || '');
    }
    if (item.Type === 'Audio') return [item.Artists?.[0], item.Album].filter(Boolean).join(' · ');
    return item.ProductionYear ? String(item.ProductionYear) : '';
  };
  const heading = (item) => (item.Type === 'Episode' ? item.SeriesName || item.Name : item.Name) || 'Unknown';

  async function sessions(ctx) {
    const { data } = await call(ctx, '/Sessions');
    if (!Array.isArray(data)) throw bad();
    return data.filter((s) => s && s.NowPlayingItem);
  }

  return {
    id, name, category: 'Media', icon, description,
    fields: [
      { key: 'url', label: 'Server URL', type: 'url', required: true, placeholder: `http://${id}.lan:8096` },
      { key: 'apiKey', label: 'API key', type: 'secret', required: true, help: keyHelp },
    ],
    views: { 'now-playing': 'Now playing', library: 'Library', recent: 'Recently added' },
    sizes: ['small', 'medium', 'large'],
    badge: 'Active streams',
    interval: 15,
    async fetch(ctx) {
      const active = await sessions(ctx);
      const badge = active.length;
      if (ctx.view === 'library') {
        const { data: c } = await call(ctx, '/Items/Counts');
        if (!c || typeof c !== 'object') throw bad();
        const counts = [['Movies', c.MovieCount], ['Series', c.SeriesCount], ['Episodes', c.EpisodeCount], ['Songs', c.SongCount]]
          .filter(([, v], i) => i < 3 || num(v) > 0).map(([label, v]) => ({ label, value: num(v) }));
        return { data: { counts }, badge };
      }
      if (ctx.view === 'recent') {
        const { data } = await call(ctx, '/Items', { SortBy: 'DateCreated', SortOrder: 'Descending', Recursive: true, IncludeItemTypes: 'Movie,Episode', Limit: 20, Fields: 'DateCreated' });
        if (!data || !Array.isArray(data.Items)) throw bad();
        return { data: { items: data.Items.slice(0, 20).map((i) => ({ title: heading(i), subtitle: subtitle(i), image: poster(ctx, i), added: i.DateCreated || null })) }, badge };
      }
      const list = active.slice(0, 20).map((s) => {
        const item = s.NowPlayingItem;
        const ps = s.PlayState || {};
        const total = num(item.RunTimeTicks);
        const m = ps.PlayMethod;
        return {
          user: s.UserName || 'Unknown',
          device: s.DeviceName || s.Client || '',
          title: heading(item),
          subtitle: subtitle(item),
          image: poster(ctx, item),
          progress: total > 0 ? Math.min(1, num(ps.PositionTicks) / total) : null,
          remaining: total > 0 ? Math.max(0, Math.round((total - num(ps.PositionTicks)) / TICKS_PER_SEC)) : null,
          state: ps.IsPaused ? 'paused' : 'playing',
          method: m === 'Transcode' ? 'Transcode' : m === 'DirectStream' ? 'Direct stream' : 'Direct play',
        };
      });
      return { data: { streams: badge, sessions: list }, badge };
    },
    demo,
    // GET /Items?searchTerm=…: titles across the libraries the API key can see
    search: {
      async run(ctx, term) {
        const { data } = await call(ctx, '/Items', { searchTerm: term, Recursive: true, Limit: 6, IncludeItemTypes: Object.keys(KINDS).join(','), Fields: 'ProductionYear' });
        if (!data || !Array.isArray(data.Items)) throw bad();
        return data.Items.map((i) => ({
          title: i.Name, subtitle: [KINDS[i.Type], i.ProductionYear].filter(Boolean).join(' · '),
          url: safeId(i.Id) ? link(ctx.config.url, i.Id, safeId(i.ServerId)) : '',
          image: poster(ctx, i),
        }));
      },
      demo: searchDemo,
    },
  };
}
