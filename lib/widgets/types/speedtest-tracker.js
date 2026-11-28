// Speedtest Tracker (https://github.com/alexjustesen/speedtest-tracker): latest internet speed test.
// With an API token it uses the v1 API (/api/v1/results/latest); without one, the legacy public endpoint.
import { WidgetError, joinUrl } from '../http.js';
import { num, text } from '../sanitize.js';

export function parseResult(raw, v1) {
  const d = raw && typeof raw === 'object' ? raw.data : null;
  if (!d || typeof d !== 'object') throw new WidgetError('Speedtest Tracker returned unexpected data');
  // v1 reports bits per second; the legacy endpoint reports Mbit/s.
  const down = v1 ? num(d.download_bits) : num(d.download) != null ? num(d.download) * 1e6 : null;
  const up = v1 ? num(d.upload_bits) : num(d.upload) != null ? num(d.upload) * 1e6 : null;
  return { download: down, upload: up, ping: num(d.ping), at: text(d.created_at || d.updated_at, 40), server: text(d.data?.server?.name || d.server_name, 80), healthy: d.healthy !== false };
}

export default {
  id: 'speedtest-tracker',
  name: 'Speedtest Tracker',
  category: 'Network',
  icon: 'speedtest-tracker',
  description: 'Download, upload and ping from the latest speed test.',
  fields: [
    { key: 'url', label: 'URL', type: 'url', required: true, placeholder: 'http://192.168.1.2:8765' },
    { key: 'token', label: 'API token', type: 'secret', help: 'Speedtest Tracker 1.x: Settings → API Tokens (read results). Leave empty for older versions.' },
  ],
  views: { latest: 'Latest result' },
  sizes: ['small', 'medium'],
  interval: 300,
  minInterval: 60,
  async fetch({ config, secrets, http }) {
    if (secrets.token) {
      const r = await http.get(joinUrl(config.url, 'api/v1/results/latest'), { auth: { type: 'bearer', token: secrets.token }, headers: { accept: 'application/json' } });
      return { data: parseResult(r.data, true) };
    }
    const r = await http.get(joinUrl(config.url, 'api/speedtest/latest'), { headers: { accept: 'application/json' } });
    return { data: parseResult(r.data, false) };
  },
  demo() {
    return { download: 912.4e6, upload: 487.9e6, ping: 7.8, at: new Date(Date.now() - 42 * 60e3).toISOString(), server: 'Amsterdam', healthy: true };
  },
};
