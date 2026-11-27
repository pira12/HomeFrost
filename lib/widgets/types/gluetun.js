// Gluetun VPN container: control server. Auth is configured per route on the Gluetun side (none, API key, or basic).
import { joinUrl, WidgetError } from '../http.js';

const STATE = { running: 'ok', stopped: 'error', starting: 'warn', stopping: 'warn', crashed: 'error' };

export default {
  id: 'gluetun',
  name: 'Gluetun',
  category: 'Network',
  icon: 'gluetun',
  description: 'VPN connection state, public IP and location.',
  fields: [
    { key: 'url', label: 'Control server URL', type: 'url', required: true, placeholder: 'http://192.168.1.2:8000', help: 'Gluetun control server, port 8000 by default. Publish that port from the container.' },
    { key: 'apiKey', label: 'API key', type: 'secret', help: 'Only if your Gluetun auth config.toml uses an API key (sent as X-API-Key). Since v3.40 routes are private by default: allow "GET /v1/vpn/status" and "GET /v1/publicip/ip" for this key.' },
    { key: 'username', label: 'Username', type: 'text', help: 'Only if your Gluetun auth uses basic auth.' },
    { key: 'password', label: 'Password', type: 'secret', help: 'Basic auth password.' },
  ],
  views: { status: 'Status' },
  sizes: ['small', 'medium'],
  badge: '1 when the VPN is not running',
  interval: 30,
  async fetch({ config, secrets, http }) {
    const opts = secrets.apiKey ? { auth: { type: 'header', name: 'X-API-Key', value: secrets.apiKey } }
      : config.username ? { auth: { type: 'basic', user: config.username, pass: secrets.password ?? '' } } : {};
    const st = (await http.get(joinUrl(config.url, '/v1/vpn/status'), opts)).data;
    if (!st || typeof st.status !== 'string') throw new WidgetError('Gluetun returned unexpected data');
    const status = st.status.toLowerCase();
    let ip = {};
    try {
      ip = (await http.get(joinUrl(config.url, '/v1/publicip/ip'), opts)).data || {};
    } catch (e) {
      if (e && (e.status === 401 || e.status === 403)) throw e;
    }
    const s = (v) => (typeof v === 'string' && v ? v : null);
    return {
      data: {
        status, state: STATE[status] || 'idle', connected: status === 'running',
        ip: s(ip.public_ip), country: s(ip.country), region: s(ip.region), city: s(ip.city), org: s(ip.organization),
      },
      badge: status === 'running' ? null : 1,
    };
  },
  demo() {
    return { status: 'running', state: 'ok', connected: true, ip: '185.213.155.42', country: 'Netherlands', region: 'North Holland', city: 'Amsterdam', org: 'Mullvad VPN AB' };
  },
};
