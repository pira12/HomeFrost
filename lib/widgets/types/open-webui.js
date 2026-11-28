// Open WebUI (https://openwebui.com): available models and the server version.
import { WidgetError, joinUrl } from '../http.js';
import { text } from '../sanitize.js';

export default {
  id: 'open-webui',
  name: 'Open WebUI',
  category: 'Other',
  icon: 'open-webui',
  description: 'The models Open WebUI offers, and its version.',
  fields: [
    { key: 'url', label: 'URL', type: 'url', required: true, placeholder: 'http://192.168.1.2:3000' },
    { key: 'apiKey', label: 'API key', type: 'secret', required: true, help: 'Settings → Account → API keys (enable API keys under Admin Panel → Settings → General first).' },
  ],
  views: { models: 'Models' },
  sizes: ['small', 'medium', 'large'],
  interval: 300,
  minInterval: 60,
  async fetch({ config, secrets, http }) {
    const auth = { type: 'bearer', token: secrets.apiKey };
    const [models, ver] = await Promise.all([
      http.get(joinUrl(config.url, 'api/models'), { auth }).then((r) => r.data),
      http.get(joinUrl(config.url, 'api/version'), { auth }).then((r) => r.data, () => null),
    ]);
    const list = Array.isArray(models?.data) ? models.data : Array.isArray(models) ? models : null;
    if (!list) throw new WidgetError('Open WebUI returned unexpected data');
    return { data: {
      version: text(ver?.version, 20), total: list.length,
      models: list.slice(0, 50).map((m) => ({ name: text(m.name || m.id, 120), owner: text(m.owned_by, 40) })),
    } };
  },
  demo() {
    return { version: '0.6.30', total: 5, models: [
      { name: 'llama3.2:3b', owner: 'ollama' }, { name: 'qwen2.5-coder:7b', owner: 'ollama' }, { name: 'gemma3:12b', owner: 'ollama' },
      { name: 'gpt-4.1-mini', owner: 'openai' }, { name: 'Homelab helper', owner: 'openai' },
    ] };
  },
};
