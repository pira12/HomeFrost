// Immich: library statistics from /api/server/statistics (admin API key).
import { joinUrl, WidgetError } from '../http.js';

const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);

export default {
  id: 'immich',
  name: 'Immich',
  category: 'Files & Photos',
  icon: 'immich',
  description: 'How many photos and videos you have, and how much storage they use.',
  fields: [
    { key: 'url', label: 'URL', type: 'url', required: true, placeholder: 'http://immich:2283' },
    { key: 'apiKey', label: 'API key', type: 'secret', required: true, help: 'Immich -> Account settings -> API Keys. It must belong to an admin and include the "server.statistics" permission.' },
  ],
  views: { stats: 'Library' },
  sizes: ['small', 'medium', 'large'],
  interval: 300,
  async fetch(ctx) {
    const auth = { type: 'header', name: 'x-api-key', value: ctx.secrets.apiKey };
    const { data: s } = await ctx.http.get(joinUrl(ctx.config.url, 'api/server/statistics'), { auth });
    if (!s || typeof s !== 'object' || typeof s.photos !== 'number') throw new WidgetError('Immich returned unexpected data');
    let version = null;
    try {
      const { data: v } = await ctx.http.get(joinUrl(ctx.config.url, 'api/server/version'), { auth });
      if (v && typeof v.major === 'number') version = `${v.major}.${num(v.minor)}.${num(v.patch)}`;
    } catch { /* version is optional */ }
    const users = (Array.isArray(s.usageByUser) ? s.usageByUser : []).map((u) => ({
      name: String(u.userName || ''), photos: num(u.photos), videos: num(u.videos), usage: num(u.usage),
      quota: typeof u.quotaSizeInBytes === 'number' ? u.quotaSizeInBytes : null,
    })).sort((a, b) => b.usage - a.usage).slice(0, 20);
    return { data: { photos: num(s.photos), videos: num(s.videos), usage: num(s.usage), usagePhotos: num(s.usagePhotos), usageVideos: num(s.usageVideos), version, users } };
  },
  demo() {
    return { photos: 12450, videos: 320, usage: 214748364800, usagePhotos: 150000000000, usageVideos: 64748364800, version: '2.3.1', users: [
      { name: 'Alice', photos: 9000, videos: 200, usage: 150000000000, quota: null },
      { name: 'Bob', photos: 3450, videos: 120, usage: 64748364800, quota: 107374182400 },
    ] };
  },
};
