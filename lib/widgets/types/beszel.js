// Beszel (https://beszel.dev): lightweight server monitoring hub, built on PocketBase.
// Logs in as a Beszel user (users collection), then reads the systems collection.
import { WidgetError, joinUrl } from '../http.js';
import { text, num } from '../sanitize.js';

const STATE = { up: 'ok', down: 'error', paused: 'idle', pending: 'warn' };

export function systemOf(r) {
  const i = r && typeof r.info === 'object' && r.info ? r.info : {};
  return {
    name: text(r.name, 80), host: text(r.host, 120), status: text(r.status, 20), state: STATE[r.status] || 'idle',
    cpu: num(i.cpu), mem: num(i.mp), disk: num(i.dp), uptime: num(i.u), net: num(i.b), temp: num(i.dt), version: text(i.v, 20),
  };
}

export default {
  id: 'beszel',
  name: 'Beszel',
  category: 'Home & Monitoring',
  icon: 'beszel',
  description: 'CPU, memory, disk and status of the systems Beszel monitors.',
  fields: [
    { key: 'url', label: 'URL', type: 'url', required: true, placeholder: 'http://192.168.1.2:8090', help: 'The Beszel hub address.' },
    { key: 'email', label: 'Email', type: 'text', required: true, help: 'A Beszel user. A read-only user is enough: Settings → Users in the PocketBase admin (/_/).' },
    { key: 'password', label: 'Password', type: 'secret', required: true },
    { key: 'system', label: 'Only this system', type: 'text', placeholder: 'Optional: system name', help: 'For the Details view. Empty shows the first system.' },
  ],
  views: { systems: 'Systems', details: 'Details' },
  sizes: ['small', 'medium', 'large'],
  badge: 'Systems down',
  interval: 30,
  async fetch({ view, config, secrets, http }) {
    const login = (await http.post(joinUrl(config.url, 'api/collections/users/auth-with-password'), { identity: config.email, password: secrets.password })).data;
    if (!login || typeof login.token !== 'string') throw new WidgetError('Beszel did not accept the login');
    const res = (await http.get(joinUrl(config.url, 'api/collections/systems/records', { perPage: 200, sort: 'name' }), { headers: { authorization: login.token } })).data;
    if (!res || !Array.isArray(res.items)) throw new WidgetError('Beszel returned unexpected data');
    const systems = res.items.map(systemOf);
    const down = systems.filter((s) => s.status === 'down').length;
    if (view === 'details') {
      const want = String(config.system || '').toLowerCase();
      const one = systems.find((s) => !want || s.name.toLowerCase() === want);
      if (!one) throw new WidgetError(want ? `No system called ${config.system}` : 'Beszel has no systems yet');
      return { data: { system: one }, badge: down };
    }
    return { data: { systems: systems.slice(0, 50), up: systems.filter((s) => s.status === 'up').length, down, total: systems.length }, badge: down };
  },
  demo(view) {
    const s = (name, cpu, mem, disk, status = 'up') => ({ name, host: '', status, state: STATE[status], cpu, mem, disk, uptime: 1036800, net: 1.2, temp: 48, version: '0.12.1' });
    const systems = [s('nas', 12.5, 61.2, 72.4), s('pve-1', 34.1, 48.9, 40.1), s('pi-hole', 2.1, 31.4, 22.8), s('backup', 0, 0, 0, 'down')];
    return view === 'details' ? { system: systems[0] } : { systems, up: 3, down: 1, total: 4 };
  },
};
