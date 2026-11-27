// Uptime Kuma: reads a public status page (no login). Create one in Uptime Kuma -> Status Pages.
import { joinUrl, WidgetError } from '../http.js';

const STATE = { 0: 'error', 1: 'ok', 2: 'warn', 3: 'idle' };
const ORDER = { error: 0, warn: 1, idle: 2, ok: 3 };

export default {
  id: 'uptime-kuma',
  name: 'Uptime Kuma',
  category: 'Home & Monitoring',
  icon: 'uptime-kuma',
  description: 'Monitor status from one of your Uptime Kuma status pages.',
  fields: [
    { key: 'url', label: 'URL', type: 'url', required: true, placeholder: 'http://uptime-kuma:3001' },
    { key: 'slug', label: 'Status page slug', type: 'text', required: true, placeholder: 'default', help: 'The last part of the status page address: /status/<slug>. Only monitors on that page are shown. The page must be published.' },
  ],
  views: { monitors: 'Monitors', summary: 'Summary' },
  sizes: ['small', 'medium', 'large'],
  badge: 'Monitors that are down',
  interval: 30,
  async fetch(ctx) {
    const slug = encodeURIComponent(String(ctx.config.slug || '').trim());
    if (!slug) throw new WidgetError('Uptime Kuma: enter the status page slug');
    let page, beats;
    try {
      page = (await ctx.http.get(joinUrl(ctx.config.url, `api/status-page/${slug}`))).data;
      beats = (await ctx.http.get(joinUrl(ctx.config.url, `api/status-page/heartbeat/${slug}`))).data;
    } catch (e) {
      if (e.status === 404) throw new WidgetError('Status page not found: check the slug and that the page is published', { status: 404 });
      throw e;
    }
    if (!page || !Array.isArray(page.publicGroupList) || !beats || typeof beats !== 'object') throw new WidgetError('Uptime Kuma returned unexpected data');
    const list = beats.heartbeatList || {};
    const up24 = beats.uptimeList || {};
    const monitors = [];
    for (const g of page.publicGroupList) {
      for (const m of Array.isArray(g.monitorList) ? g.monitorList : []) {
        const hb = Array.isArray(list[m.id]) ? list[m.id] : [];
        const last = hb[hb.length - 1];
        const u = up24[`${m.id}_24`];
        monitors.push({
          name: String(m.name || ''), group: String(g.name || ''),
          state: last ? STATE[last.status] || 'idle' : 'idle',
          ping: last && typeof last.ping === 'number' ? last.ping : null,
          uptime: typeof u === 'number' ? u : null,
        });
      }
    }
    monitors.sort((a, b) => ORDER[a.state] - ORDER[b.state] || a.name.localeCompare(b.name));
    const n = (s) => monitors.filter((m) => m.state === s).length;
    const down = n('error');
    const state = down ? 'error' : n('warn') ? 'warn' : 'ok';
    const data = { title: String(page.config?.title || ''), up: n('ok'), down, pending: n('warn'), maintenance: n('idle'), total: monitors.length, state, monitors: monitors.slice(0, 50) };
    return { data, badge: down };
  },
  demo(view) {
    const monitors = [
      { name: 'Jellyfin', group: 'Media', state: 'error', ping: null, uptime: 0.91 },
      { name: 'Backup job', group: 'Media', state: 'warn', ping: null, uptime: 0.97 },
      { name: 'Nextcloud', group: 'Services', state: 'ok', ping: 38, uptime: 0.9998 },
      { name: 'Router', group: 'Services', state: 'ok', ping: 2, uptime: 1 },
      { name: 'Vaultwarden', group: 'Services', state: 'ok', ping: 21, uptime: 1 },
      { name: 'Pi-hole', group: 'Network', state: 'ok', ping: 4, uptime: 0.9991 },
    ];
    const data = { title: 'Homelab', up: 4, down: 1, pending: 1, maintenance: 0, total: 6, state: 'error', monitors };
    return view === 'summary' ? { ...data, monitors: [] } : data;
  },
};
