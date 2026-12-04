// Pi-hole v6: session auth (POST /api/auth -> sid, sent as X-FTL-SID).
// Pi-hole limits concurrent sessions, so the sid is cached and reused across polls; re-auth only on 401.
import { createHash } from 'node:crypto';
import { joinUrl, WidgetError } from '../http.js';
import { pauseResume } from '../actions.js';

const sids = new Map(); // sha256(url + password) -> sid
const MAX_SIDS = 50;
const bad = () => new WidgetError('Pi-hole returned unexpected data');
const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);

const pending = new Map(); // key -> in-flight login, so parallel requests share one session

function login(http, base, password, key) {
  if (!pending.has(key)) pending.set(key, doLogin(http, base, password, key).finally(() => pending.delete(key)));
  return pending.get(key);
}

async function doLogin(http, base, password, key) {
  const r = await http.post(joinUrl(base, '/api/auth'), { password });
  const s = r.data && r.data.session;
  if (!s || s.valid !== true || typeof s.sid !== 'string') throw new WidgetError('Access denied: Pi-hole rejected the password', { status: 401 });
  if (sids.size >= MAX_SIDS) sids.delete(sids.keys().next().value);
  sids.set(key, s.sid);
  return s.sid;
}

async function authed(http, base, password, path, query, { method = 'GET', body } = {}) {
  const send = (auth) => http.request(joinUrl(base, path, query), { method, body, auth });
  if (!password) return (await send()).data; // no password set on Pi-hole
  const key = createHash('sha256').update(base + '\n' + password).digest('hex');
  let sid = sids.get(key) || await login(http, base, password, key);
  for (let attempt = 0; ; attempt++) {
    try {
      return (await send({ type: 'header', name: 'X-FTL-SID', value: sid })).data;
    } catch (e) {
      if (attempt === 0 && e && e.status === 401) {
        // a parallel request may already have replaced this sid: keep and reuse the newer one
        const cur = sids.get(key);
        if (cur === sid) sids.delete(key);
        sid = cur && cur !== sid ? cur : await login(http, base, password, key);
        continue;
      }
      throw e;
    }
  }
}

const round1 = (n) => Math.round(num(n) * 10) / 10;

export default {
  id: 'pihole',
  name: 'Pi-hole',
  category: 'Network',
  icon: 'pi-hole',
  description: 'DNS queries, blocked requests and blocking state (Pi-hole v6).',
  fields: [
    { key: 'url', label: 'URL', type: 'url', required: true, placeholder: 'http://192.168.1.2', help: 'The Pi-hole web interface address (Pi-hole v6 or newer).' },
    { key: 'password', label: 'Password', type: 'secret', help: 'Your web interface password, or an app password from Pi-hole → Settings → Web interface / API. Leave empty if none is set.' },
  ],
  views: { overview: 'Overview', top: 'Top blocked domains' },
  sizes: ['small', 'medium', 'large'],
  badge: 'Percentage of queries blocked',
  interval: 30,
  // POST /api/dns/blocking { blocking, timer }: the timer (seconds) turns blocking back on by itself
  actions: pauseResume({
    what: 'ad blocking',
    pause: ({ http, config, secrets }, minutes) => authed(http, config.url, secrets.password || '', '/api/dns/blocking', undefined, { method: 'POST', body: { blocking: false, timer: minutes ? minutes * 60 : null } }),
    resume: ({ http, config, secrets }) => authed(http, config.url, secrets.password || '', '/api/dns/blocking', undefined, { method: 'POST', body: { blocking: true, timer: null } }),
  }),
  async fetch({ view, config, secrets, http }) {
    const pw = secrets.password || '';
    if (view === 'top') {
      const [sum, top] = await Promise.all([
        authed(http, config.url, pw, '/api/stats/summary'),
        authed(http, config.url, pw, '/api/stats/top_domains', { blocked: 'true', count: 20 }),
      ]);
      if (!sum || !sum.queries || !top || !Array.isArray(top.domains)) throw bad();
      return {
        data: { domains: top.domains.slice(0, 20).map((d) => ({ name: String(d.domain), count: num(d.count) })), blocked: num(sum.queries.blocked) },
        badge: round1(sum.queries.percent_blocked),
      };
    }
    const [sum, blk] = await Promise.all([
      authed(http, config.url, pw, '/api/stats/summary'),
      authed(http, config.url, pw, '/api/dns/blocking'),
    ]);
    if (!sum || !sum.queries || !blk || typeof blk !== 'object') throw bad();
    const extra = [];
    if (sum.clients) extra.push({ label: 'Active clients', value: String(num(sum.clients.active)) });
    if (sum.gravity) extra.push({ label: 'On blocklists', value: num(sum.gravity.domains_being_blocked).toLocaleString('en-US') });
    return {
      data: {
        protection: blk.blocking === 'enabled' ? true : blk.blocking === 'disabled' ? false : null,
        queries: num(sum.queries.total), blocked: num(sum.queries.blocked), percent: num(sum.queries.percent_blocked), extra,
      },
      badge: round1(sum.queries.percent_blocked),
    };
  },
  demo(view) {
    const domains = [['googleads.g.doubleclick.net', 2210], ['pagead2.googlesyndication.com', 1388], ['graph.facebook.com', 1002], ['ads.youtube.com', 640], ['analytics.example.com', 412]].map(([name, count]) => ({ name, count }));
    if (view === 'top') return { domains, blocked: 7300 };
    return { protection: true, queries: 41200, blocked: 7300, percent: 17.7, extra: [{ label: 'Active clients', value: '23' }, { label: 'On blocklists', value: '1,042,311' }] };
  },
};
