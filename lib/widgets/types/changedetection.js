// changedetection.io: the pages you watch, which changed since you last looked and which fail to load.
import { joinUrl, WidgetError } from '../http.js';

const iso = (s) => (Number(s) > 0 ? new Date(Number(s) * 1000).toISOString() : '');
const nameOf = (w) => String(w.title || w.page_title || String(w.url || '').replace(/^https?:\/\/(www\.)?/, '')).slice(0, 120) || 'Untitled';

export default {
  id: 'changedetection',
  name: 'changedetection.io',
  category: 'Home & Monitoring',
  icon: 'changedetection',
  description: 'Web pages watched by changedetection.io: what changed and what fails.',
  fields: [
    { key: 'url', label: 'URL', type: 'url', required: true, placeholder: 'http://changedetection:5000' },
    { key: 'apiKey', label: 'API key', type: 'secret', required: true, help: 'changedetection.io → Settings → API' },
  ],
  views: { watches: 'Watches', summary: 'Summary' },
  sizes: ['small', 'medium', 'large'],
  badge: 'Changes you haven\'t seen',
  interval: 120,
  minInterval: 30,
  async fetch({ config, secrets, http }) {
    let d;
    try {
      d = (await http.get(joinUrl(config.url, 'api/v1/watch'), { auth: { type: 'header', name: 'x-api-key', value: secrets.apiKey } })).data;
    } catch (e) {
      if (e.status === 401 || e.status === 403) throw new WidgetError('changedetection.io did not accept the API key', { status: e.status });
      throw e;
    }
    if (!d || typeof d !== 'object' || Array.isArray(d)) throw new WidgetError('changedetection.io returned unexpected data');
    const watches = Object.values(d).filter((w) => w && typeof w === 'object').map((w) => {
      const changed = !!w.last_changed && !w.viewed;
      return {
        title: nameOf(w), url: /^https?:\/\//i.test(String(w.url || '')) ? String(w.url) : '',
        changedAt: iso(w.last_changed), checkedAt: iso(w.last_checked), error: w.last_error ? String(w.last_error).slice(0, 200) : '', changed,
        state: w.last_error ? 'error' : changed ? 'warn' : 'ok',
      };
    });
    const rank = (w) => (w.error ? 0 : w.changed ? 1 : 2);
    watches.sort((a, b) => rank(a) - rank(b) || b.changedAt.localeCompare(a.changedAt));
    const changed = watches.filter((w) => w.changed).length;
    const failing = watches.filter((w) => w.error).length;
    return { data: { total: watches.length, changed, failing, watches: watches.slice(0, 40) }, badge: changed };
  },
  demo(view) {
    const ago = (h) => new Date(Date.now() - h * 3600e3).toISOString();
    const watches = [
      { title: 'Router firmware page', url: 'https://example.com/firmware', changedAt: ago(30), checkedAt: ago(1), error: 'Timed out', changed: false, state: 'error' },
      { title: 'GPU price', url: 'https://example.com/gpu', changedAt: ago(3), checkedAt: ago(0.2), error: '', changed: true, state: 'warn' },
      { title: 'Concert tickets', url: 'https://example.com/tickets', changedAt: ago(20), checkedAt: ago(0.3), error: '', changed: true, state: 'warn' },
      { title: 'Library opening hours', url: 'https://example.com/hours', changedAt: ago(400), checkedAt: ago(1), error: '', changed: false, state: 'ok' },
    ];
    const data = { total: 4, changed: 2, failing: 1, watches };
    return view === 'summary' ? { ...data, watches: [] } : data;
  },
};
