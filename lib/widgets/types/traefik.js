// Traefik: needs the API enabled (api: {} / --api, with api.insecure for the :8080 entrypoint).
import { joinUrl, WidgetError } from '../http.js';

const bad = () => new WidgetError('Traefik returned unexpected data');
const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
const group = (g) => ({ total: num(g?.total), warnings: num(g?.warnings), errors: num(g?.errors) });

export function hosts(rule) {
  const out = [];
  for (const m of String(rule || '').matchAll(/Host(?:Regexp)?\(([^)]*)\)/g)) {
    for (const h of m[1].matchAll(/[`"]([^`"]+)[`"]/g)) out.push(h[1]);
  }
  return out;
}

const ORDER = { error: 0, warning: 1, disabled: 2, enabled: 3 };

export default {
  id: 'traefik',
  name: 'Traefik',
  category: 'Network',
  icon: 'traefik',
  description: 'Routers, services and middlewares, with errors and warnings.',
  fields: [
    { key: 'url', label: 'API URL', type: 'url', required: true, placeholder: 'http://192.168.1.2:8080', help: 'Traefik must have its API enabled (api.insecure: true for port 8080, or a router for api@internal). Use the address that serves /api.' },
    { key: 'username', label: 'Username', type: 'text', help: 'Only if the API is behind basic auth.' },
    { key: 'password', label: 'Password', type: 'secret', help: 'Basic auth password.' },
  ],
  views: { overview: 'Overview', routers: 'Routers' },
  sizes: ['small', 'medium', 'large'],
  badge: 'Number of routers with errors',
  interval: 30,
  async fetch({ view, config, secrets, http }) {
    const auth = config.username ? { type: 'basic', user: config.username, pass: secrets.password ?? '' } : undefined;
    const ov = (await http.get(joinUrl(config.url, '/api/overview'), { auth })).data;
    if (!ov || typeof ov !== 'object' || !ov.http) throw bad();
    const routers = group(ov.http.routers);
    const badge = routers.errors || null;
    if (view === 'routers') {
      const list = (await http.get(joinUrl(config.url, '/api/http/routers', { per_page: 100 }), { auth })).data;
      if (!Array.isArray(list)) throw bad();
      const items = list
        .filter((r) => r && typeof r.name === 'string')
        .map((r) => ({ name: r.name.replace(/@.*$/, ''), host: hosts(r.rule)[0] || null, status: ORDER[r.status] !== undefined ? r.status : 'error', provider: typeof r.provider === 'string' ? r.provider : null }))
        .sort((a, b) => ORDER[a.status] - ORDER[b.status] || a.name.localeCompare(b.name))
        .slice(0, 50);
      return { data: { routers: items, total: routers.total }, badge };
    }
    return { data: { routers, services: group(ov.http.services), middlewares: group(ov.http.middlewares) }, badge };
  },
  demo(view) {
    if (view === 'routers') {
      const r = [['jellyfin', 'jellyfin.home.lan', 'enabled'], ['sonarr', 'sonarr.home.lan', 'enabled'], ['old-wiki', 'wiki.home.lan', 'warning'], ['nextcloud', 'cloud.home.lan', 'enabled'], ['grafana', 'grafana.home.lan', 'enabled'], ['broken-app', 'app.home.lan', 'error']]
        .map(([name, host, status]) => ({ name, host, status, provider: 'docker' }));
      r.sort((a, b) => ORDER[a.status] - ORDER[b.status]);
      return { routers: r, total: 24 };
    }
    return { routers: { total: 24, warnings: 1, errors: 1 }, services: { total: 22, warnings: 0, errors: 0 }, middlewares: { total: 9, warnings: 0, errors: 0 } };
  },
};
