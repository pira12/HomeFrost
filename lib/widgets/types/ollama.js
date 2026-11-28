// Ollama (https://ollama.com): which models are loaded right now and which are installed.
import { WidgetError, joinUrl } from '../http.js';
import { text, num } from '../sanitize.js';

export default {
  id: 'ollama',
  name: 'Ollama',
  category: 'Other',
  icon: 'ollama',
  description: 'Models loaded in memory and the models you have installed.',
  fields: [
    { key: 'url', label: 'URL', type: 'url', required: true, placeholder: 'http://192.168.1.2:11434' },
    { key: 'apiKey', label: 'Bearer token', type: 'secret', help: 'Only if Ollama sits behind a proxy that asks for one.' },
  ],
  views: { running: 'Running', models: 'Installed models' },
  sizes: ['small', 'medium', 'large'],
  badge: 'Models loaded',
  interval: 30,
  async fetch({ view, config, secrets, http }) {
    const opts = secrets.apiKey ? { auth: { type: 'bearer', token: secrets.apiKey } } : {};
    const [ps, tags, ver] = await Promise.all([
      http.get(joinUrl(config.url, 'api/ps'), opts).then((r) => r.data),
      view === 'models' ? http.get(joinUrl(config.url, 'api/tags'), opts).then((r) => r.data) : null,
      http.get(joinUrl(config.url, 'api/version'), opts).then((r) => r.data, () => null),
    ]);
    if (!ps || !Array.isArray(ps.models)) throw new WidgetError('Ollama returned unexpected data');
    const running = ps.models.slice(0, 20).map((m) => ({
      name: text(m.name, 120), size: num(m.size), vram: num(m.size_vram), until: text(m.expires_at, 40),
      params: text(m.details?.parameter_size, 20),
    }));
    const out = { running, version: text(ver?.version, 20) };
    if (view === 'models') {
      if (!tags || !Array.isArray(tags.models)) throw new WidgetError('Ollama returned unexpected data');
      out.models = tags.models.slice(0, 50).map((m) => ({
        name: text(m.name, 120), size: num(m.size), modified: text(m.modified_at, 40),
        params: text(m.details?.parameter_size, 20), quant: text(m.details?.quantization_level, 20),
      }));
      out.total = tags.models.length;
    }
    return { data: out, badge: running.length };
  },
  demo(view) {
    const soon = new Date(Date.now() + 4 * 60e3).toISOString();
    const running = [{ name: 'llama3.2:3b', size: 3.4e9, vram: 3.4e9, until: soon, params: '3.2B' }];
    if (view !== 'models') return { running, version: '0.9.6' };
    return { running, version: '0.9.6', total: 4, models: [
      { name: 'llama3.2:3b', size: 2.0e9, modified: '', params: '3.2B', quant: 'Q4_K_M' },
      { name: 'qwen2.5-coder:7b', size: 4.7e9, modified: '', params: '7.6B', quant: 'Q4_K_M' },
      { name: 'nomic-embed-text:latest', size: 2.7e8, modified: '', params: '137M', quant: 'F16' },
      { name: 'gemma3:12b', size: 8.1e9, modified: '', params: '12.2B', quant: 'Q4_K_M' },
    ] };
  },
};
