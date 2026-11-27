// Test-only widget type with a secret, loaded by test/widgets/api.test.js via GLASSBOARD_WIDGET_TYPES_DIR.
import { WidgetError, joinUrl } from '../../../lib/widgets/http.js';

export default {
  id: 'vault', name: 'Vault', category: 'Other', icon: 'vault', description: 'Test type with a secret.',
  fields: [
    { key: 'url', label: 'URL', type: 'url', required: true },
    { key: 'apiKey', label: 'API key', type: 'secret', required: true },
  ],
  views: { real: 'Real request', leak: 'Leaky error', crash: 'Crash' },
  sizes: ['small', 'medium'],
  badge: 'Items',
  async fetch({ view, config, secrets, http }) {
    if (view === 'leak') throw new WidgetError(`bad key ${secrets.apiKey} for ${config.url}`);
    if (view === 'crash') throw new Error(`crash with ${secrets.apiKey} at ${config.url}`);
    const r = await http.get(joinUrl(config.url, '/api/items'), { auth: { type: 'header', name: 'X-Api-Key', value: secrets.apiKey } });
    return { data: r.data, badge: Array.isArray(r.data) ? r.data.length : null };
  },
};
