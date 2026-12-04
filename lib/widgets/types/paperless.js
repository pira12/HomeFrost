// Paperless-ngx (https://docs.paperless-ngx.com): document counts, inbox, and recent documents.
import { WidgetError, joinUrl } from '../http.js';
import { text, num } from '../sanitize.js';

export default {
  id: 'paperless',
  name: 'Paperless-ngx',
  category: 'Files & Photos',
  icon: 'paperless-ngx',
  description: 'Documents, inbox count and the latest documents.',
  fields: [
    { key: 'url', label: 'URL', type: 'url', required: true, placeholder: 'http://192.168.1.2:8000' },
    { key: 'token', label: 'API token', type: 'secret', required: true, help: 'Paperless → your profile (top right) → My Profile → API Auth Token.' },
  ],
  views: { stats: 'Overview', recent: 'Recent documents' },
  sizes: ['small', 'medium', 'large'],
  badge: 'Documents in inbox',
  interval: 120,
  async fetch({ view, config, secrets, http }) {
    const opts = { headers: { authorization: `Token ${secrets.token}`, accept: 'application/json; version=5' } };
    const st = (await http.get(joinUrl(config.url, 'api/statistics/'), opts)).data;
    if (!st || num(st.documents_total) == null) throw new WidgetError('Paperless returned unexpected data');
    const inbox = num(st.documents_inbox) ?? 0;
    if (view === 'recent') {
      const r = (await http.get(joinUrl(config.url, 'api/documents/', { ordering: '-added', page_size: 10, fields: 'id,title,added,created' }), opts)).data;
      if (!r || !Array.isArray(r.results)) throw new WidgetError('Paperless returned unexpected data');
      return { data: { docs: r.results.slice(0, 10).map((d) => ({ title: text(d.title, 160), added: text(d.added, 40), link: joinUrl(config.url, `documents/${Number(d.id) || 0}/details`) })) }, badge: inbox };
    }
    return { data: {
      total: num(st.documents_total), inbox, tags: num(st.tag_count), correspondents: num(st.correspondent_count),
      types: num(st.document_type_count), characters: num(st.character_count),
    }, badge: inbox };
  },
  demo(view) {
    const ago = (h) => new Date(Date.now() - h * 3600e3).toISOString();
    if (view === 'recent') return { docs: [
      { title: 'Energy bill November', added: ago(3), link: '' }, { title: 'Car insurance renewal', added: ago(28), link: '' },
      { title: 'Payslip October', added: ago(60), link: '' }, { title: 'Dentist invoice', added: ago(100), link: '' },
    ] };
    return { total: 1832, inbox: 4, tags: 41, correspondents: 126, types: 18, characters: 9120443 };
  },
  // GET /api/documents/?query=…: Paperless's full-text search (title, content, tags, correspondent)
  search: {
    async run({ config, secrets, http, image }, term) {
      const opts = { headers: { authorization: `Token ${secrets.token}`, accept: 'application/json; version=5' } };
      const r = (await http.get(joinUrl(config.url, 'api/documents/', { query: term, page_size: 6, fields: 'id,title,created' }), opts)).data;
      if (!r || !Array.isArray(r.results)) throw new WidgetError('Paperless returned unexpected data');
      return r.results.map((d) => ({
        title: d.title, subtitle: typeof d.created === 'string' ? d.created.slice(0, 10) : '',
        url: Number.isInteger(d.id) ? joinUrl(config.url, `documents/${d.id}/details`) : '',
        image: Number.isInteger(d.id) ? image(joinUrl(config.url, `api/documents/${d.id}/thumb/`), { headers: { authorization: `Token ${secrets.token}` } }) : null,
      }));
    },
    demo: [{ title: 'Energy bill November', subtitle: '2026-11-28' }, { title: 'Car insurance renewal', subtitle: '2026-11-20' }, { title: 'Dentist invoice', subtitle: '2026-10-14' }, { title: 'Payslip October', subtitle: '2026-10-25' }],
  },
};
