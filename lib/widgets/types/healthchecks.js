// Healthchecks (healthchecks.io or self-hosted): every check, up, late or down, trouble first.
// A project's read-only API key is enough (Project → Settings → API Access).
import { joinUrl, WidgetError } from '../http.js';

const STATE = { down: 'error', grace: 'warn', up: 'ok', new: 'idle', paused: 'idle' };
const RANK = { down: 0, grace: 1, up: 2, new: 3, paused: 4 };
const when = (v) => { const t = Date.parse(String(v ?? '')); return Number.isFinite(t) ? new Date(t).toISOString() : ''; };

export default {
  id: 'healthchecks',
  name: 'Healthchecks',
  category: 'Home & Monitoring',
  icon: 'healthchecks',
  description: 'Your cron jobs and scripts from Healthchecks: which are up, late or down.',
  fields: [
    { key: 'url', label: 'URL', type: 'url', required: true, default: 'https://healthchecks.io', placeholder: 'https://healthchecks.io', help: 'https://healthchecks.io, or the address of your own Healthchecks.' },
    { key: 'apiKey', label: 'API key', type: 'secret', required: true, help: 'Project → Settings → API Access. The read-only key is enough.' },
  ],
  views: { checks: 'Checks', summary: 'Summary' },
  sizes: ['small', 'medium', 'large'],
  badge: 'Checks that are down',
  interval: 60,
  async fetch({ config, secrets, http }) {
    let d;
    try {
      d = (await http.get(joinUrl(config.url, 'api/v3/checks/'), { auth: { type: 'header', name: 'X-Api-Key', value: secrets.apiKey } })).data;
    } catch (e) {
      if (e.status === 401) throw new WidgetError('Healthchecks did not accept the API key', { status: 401 });
      throw e;
    }
    if (!d || !Array.isArray(d.checks)) throw new WidgetError('Healthchecks returned unexpected data');
    const checks = d.checks.map((c) => ({
      name: String(c?.name || c?.slug || 'Unnamed').slice(0, 120),
      status: Object.hasOwn(RANK, c?.status) ? c.status : 'new',
      lastPing: when(c?.last_ping), nextPing: when(c?.next_ping), running: !!c?.started,
    })).sort((a, b) => RANK[a.status] - RANK[b.status] || a.name.localeCompare(b.name));
    const n = (s) => checks.filter((c) => c.status === s).length;
    const down = n('down');
    const state = down ? 'error' : n('grace') ? 'warn' : 'ok';
    const data = { up: n('up'), down, late: n('grace'), paused: n('paused'), total: checks.length, state,
      checks: checks.slice(0, 50).map((c) => ({ ...c, state: STATE[c.status] })) };
    return { data, badge: down };
  },
  demo(view) {
    const ago = (m) => new Date(Date.now() - m * 60e3).toISOString();
    const checks = [
      { name: 'Offsite backup', status: 'down', state: 'error', lastPing: ago(1600), nextPing: '', running: false },
      { name: 'Certificate renewal', status: 'grace', state: 'warn', lastPing: ago(1450), nextPing: '', running: false },
      { name: 'Database dump', status: 'up', state: 'ok', lastPing: ago(42), nextPing: '', running: false },
      { name: 'Photo sync', status: 'up', state: 'ok', lastPing: ago(5), nextPing: '', running: true },
      { name: 'ZFS scrub', status: 'up', state: 'ok', lastPing: ago(3000), nextPing: '', running: false },
    ];
    const data = { up: 3, down: 1, late: 1, paused: 0, total: 5, state: 'error', checks };
    return view === 'summary' ? { ...data, checks: [] } : data;
  },
};
