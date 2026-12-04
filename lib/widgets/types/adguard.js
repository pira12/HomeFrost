// AdGuard Home: DNS stats via the control API (basic auth).
import { joinUrl, WidgetError } from '../http.js';
import { pauseResume } from '../actions.js';

const authOf = (config, secrets) => (config.username ? { type: 'basic', user: config.username, pass: secrets.password ?? '' } : undefined);

const bad = () => new WidgetError('AdGuard Home returned unexpected data');
const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);

export function topList(arr, max = 10) {
  if (!Array.isArray(arr)) return [];
  const out = [];
  for (const e of arr) {
    if (!e || typeof e !== 'object') continue;
    const [name, count] = Object.entries(e)[0] || [];
    if (name !== undefined) out.push({ name: String(name), count: num(count) });
  }
  return out.slice(0, max);
}

export default {
  id: 'adguard',
  name: 'AdGuard Home',
  category: 'Network',
  icon: 'adguard-home',
  description: 'DNS queries, blocked requests and protection state.',
  fields: [
    { key: 'url', label: 'URL', type: 'url', required: true, placeholder: 'http://192.168.1.2:3000', help: 'The AdGuard Home web interface address.' },
    { key: 'username', label: 'Username', type: 'text', help: 'The AdGuard Home login (set in its first-run setup or in AdGuardHome.yaml under users). Leave empty if you have no login.' },
    { key: 'password', label: 'Password', type: 'secret', help: 'The password of that user.' },
  ],
  views: { overview: 'Overview', top: 'Top blocked domains' },
  sizes: ['small', 'medium', 'large'],
  badge: 'Percentage of queries blocked',
  interval: 30,
  // POST /control/protection { enabled, duration (ms) }: AdGuard turns protection back on after the duration
  actions: pauseResume({
    what: 'ad blocking',
    pause: ({ http, config, secrets }, minutes) => http.post(joinUrl(config.url, '/control/protection'), { enabled: false, ...(minutes ? { duration: minutes * 60_000 } : {}) }, { auth: authOf(config, secrets), as: 'text' }),
    resume: ({ http, config, secrets }) => http.post(joinUrl(config.url, '/control/protection'), { enabled: true }, { auth: authOf(config, secrets), as: 'text' }),
  }),
  async fetch({ view, config, secrets, http }) {
    const auth = config.username ? { type: 'basic', user: config.username, pass: secrets.password ?? '' } : undefined;
    const stats = (await http.get(joinUrl(config.url, '/control/stats'), { auth })).data;
    if (!stats || typeof stats !== 'object') throw bad();
    const queries = num(stats.num_dns_queries);
    const blocked = num(stats.num_blocked_filtering) + num(stats.num_replaced_safebrowsing) + num(stats.num_replaced_parental);
    const percent = queries ? (blocked / queries) * 100 : 0;
    const badge = Math.round(percent * 10) / 10;
    if (view === 'top') return { data: { domains: topList(stats.top_blocked_domains, 20), blocked }, badge };
    const status = (await http.get(joinUrl(config.url, '/control/status'), { auth })).data;
    if (!status || typeof status !== 'object') throw bad();
    return {
      data: {
        protection: typeof status.protection_enabled === 'boolean' ? status.protection_enabled : null,
        queries, blocked, percent,
        extra: [{ label: 'Avg response', value: `${Math.round(num(stats.avg_processing_time) * 1000)} ms` }],
      },
      badge,
    };
  },
  demo(view) {
    const domains = [['doubleclick.net', 1840], ['googleadservices.com', 1210], ['graph.facebook.com', 954], ['app-measurement.com', 702], ['telemetry.example.io', 433], ['ads.tiktok.com', 301]].map(([name, count]) => ({ name, count }));
    if (view === 'top') return { domains, blocked: 6200 };
    return { protection: true, queries: 28450, blocked: 6200, percent: 21.8, extra: [{ label: 'Avg response', value: '14 ms' }] };
  },
};
