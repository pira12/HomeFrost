// Nextcloud: the serverinfo app's OCS endpoint (ships with Nextcloud).
// serverinfo reports mem_total/mem_free in MiB.
import { joinUrl, WidgetError } from '../http.js';

const n = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

export default {
  id: 'nextcloud',
  name: 'Nextcloud',
  category: 'Files & Photos',
  icon: 'nextcloud',
  description: 'Users, files, shares and server load of your Nextcloud.',
  fields: [
    { key: 'url', label: 'URL', type: 'url', required: true, placeholder: 'https://cloud.example.com' },
    { key: 'token', label: 'Monitoring token', type: 'secret', help: 'Nextcloud -> Administration settings -> System -> Server info -> Authentication token. Easiest option; leave the user fields empty.' },
    { key: 'username', label: 'Admin username', type: 'text', help: 'Only if you do not use the token: an admin account and an app password.' },
    { key: 'appPassword', label: 'App password', type: 'secret', help: 'Personal settings -> Security -> Devices & sessions -> Create new app password.' },
  ],
  views: { overview: 'Overview', system: 'System' },
  sizes: ['small', 'medium', 'large'],
  interval: 120,
  async fetch(ctx) {
    const { token, appPassword } = ctx.secrets;
    const headers = { 'OCS-APIRequest': 'true' };
    let auth;
    if (token) auth = { type: 'header', name: 'NC-Token', value: token };
    else if (ctx.config.username && appPassword) auth = { type: 'basic', user: ctx.config.username, pass: appPassword };
    else throw new WidgetError('Missing credentials: add the monitoring token, or an admin username and app password');
    const { data } = await ctx.http.get(joinUrl(ctx.config.url, 'ocs/v2.php/apps/serverinfo/api/v1/info', { format: 'json' }), { headers, auth });
    const d = data && data.ocs && data.ocs.data;
    const nc = d && d.nextcloud;
    if (!nc || !nc.system || !nc.storage) throw new WidgetError('Nextcloud returned unexpected data');
    const sys = nc.system;
    const mt = n(sys.mem_total), mf = n(sys.mem_free);
    const out = {
      version: String(sys.version || ''),
      users: n(nc.storage.num_users), files: n(nc.storage.num_files), shares: n(nc.shares && nc.shares.num_shares),
      active24h: n(d.activeUsers && d.activeUsers.last24hours), freeSpace: n(sys.freespace),
      cpuload: Array.isArray(sys.cpuload) ? sys.cpuload.slice(0, 3).map(n) : [],
      memTotal: mt != null ? mt * 1024 * 1024 : null, memUsed: mt != null && mf != null ? (mt - mf) * 1024 * 1024 : null,
      php: String((d.server && d.server.php && d.server.php.version) || ''),
      db: d.server && d.server.database ? `${d.server.database.type || ''} ${d.server.database.version || ''}`.trim() : '',
      updates: n(sys.apps && sys.apps.num_updates_available),
    };
    return { data: out };
  },
  demo(view) {
    return { version: '31.0.4.1', users: 12, files: 482113, shares: 58, active24h: 9, freeSpace: 512110190592, cpuload: [0.42, 0.5, 0.61], memTotal: 8363159552, memUsed: 6206357504, php: '8.3.12', db: 'mysql 10.11.6', updates: 2 };
  },
};
