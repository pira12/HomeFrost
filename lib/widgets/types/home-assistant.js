// Home Assistant: REST API with a long-lived access token (Profile -> Security).
import { joinUrl, WidgetError } from '../http.js';

const TOGGLE = new Set(['on', 'off']);
const ENTITY_ID = /^[a-z0-9_]+\.[a-z0-9_]+$/i;
const bad =() => new WidgetError('Home Assistant returned unexpected data');

async function entity(ctx, auth, item) {
  const id = String(item.entityId || '').trim();
  if (!ENTITY_ID.test(id)) return { id: id.slice(0, 100), name: String(item.label || id).slice(0, 100), state: 'not found', unit: '', kind: 'value' };
  try {
    const { data: s } = await ctx.http.get(joinUrl(ctx.config.url, `api/states/${encodeURIComponent(id)}`), { auth });
    if (!s || typeof s.state !== 'string') throw bad();
    const a = s.attributes || {};
    return {
      id, name: String(item.label || a.friendly_name || id), state: s.state,
      unit: typeof a.unit_of_measurement === 'string' ? a.unit_of_measurement : '',
      kind: TOGGLE.has(s.state) ? 'toggle' : 'value',
    };
  } catch (e) {
    if (e.status === 401 || e.status === 403) throw e;
    if (e.status === 404) return { id, name: String(item.label || id), state: 'not found', unit: '', kind: 'value' };
    throw e;
  }
}

export default {
  id: 'home-assistant',
  name: 'Home Assistant',
  category: 'Home & Monitoring',
  icon: 'home-assistant',
  description: 'States of the entities you pick, or an overview of your instance.',
  fields: [
    { key: 'url', label: 'URL', type: 'url', required: true, placeholder: 'http://homeassistant.local:8123' },
    { key: 'token', label: 'Long-lived access token', type: 'secret', required: true, help: 'Home Assistant -> your profile -> Security -> Long-lived access tokens -> Create token.' },
    {
      key: 'entities', label: 'Entities', type: 'list', help: 'Up to 20. Used by the Entities view. Find IDs in Settings -> Devices & services -> Entities.',
      itemFields: [
        { key: 'entityId', label: 'Entity ID', type: 'text', required: true, placeholder: 'sensor.outdoor_temperature' },
        { key: 'label', label: 'Label', type: 'text', placeholder: 'Optional display name' },
      ],
    },
  ],
  views: { entities: 'Entities', overview: 'Overview' },
  sizes: ['small', 'medium', 'large'],
  interval: 30,
  async fetch(ctx) {
    const auth = { type: 'bearer', token: ctx.secrets.token };
    if (ctx.view === 'overview') {
      const [cfg, st] = await Promise.all([
        ctx.http.get(joinUrl(ctx.config.url, 'api/config'), { auth }),
        ctx.http.get(joinUrl(ctx.config.url, 'api/states'), { auth, maxBytes: 8 * 1024 * 1024 }), // every entity: can be large
      ]);
      if (!cfg.data || !Array.isArray(st.data)) throw bad();
      const counts = new Map();
      let unavailable = 0;
      for (const s of st.data) {
        const d = String(s.entity_id || '').split('.')[0];
        if (d) counts.set(d, (counts.get(d) || 0) + 1);
        if (s.state === 'unavailable') unavailable++;
      }
      const domains = [...counts].map(([domain, count]) => ({ domain, count })).sort((a, b) => b.count - a.count || a.domain.localeCompare(b.domain)).slice(0, 8);
      return { data: { name: String(cfg.data.location_name || 'Home'), version: String(cfg.data.version || ''), total: st.data.length, unavailable, domains } };
    }
    const items = (Array.isArray(ctx.config.entities) ? ctx.config.entities : []).filter((e) => e && e.entityId).slice(0, 20);
    const entities = await Promise.all(items.map((it) => entity(ctx, auth, it)));
    return { data: { entities } };
  },
  demo(view) {
    if (view === 'overview') return { name: 'Home', version: '2025.11.2', total: 412, unavailable: 3, domains: [{ domain: 'sensor', count: 168 }, { domain: 'light', count: 34 }, { domain: 'switch', count: 22 }, { domain: 'binary_sensor', count: 61 }, { domain: 'automation', count: 18 }] };
    return { entities: [
      { id: 'light.living_room', name: 'Living Room', state: 'on', unit: '', kind: 'toggle' },
      { id: 'sensor.outdoor_temp', name: 'Outdoor', state: '7.4', unit: '°C', kind: 'value' },
      { id: 'sensor.power', name: 'Power usage', state: '412', unit: 'W', kind: 'value' },
      { id: 'lock.front_door', name: 'Front door', state: 'locked', unit: '', kind: 'value' },
      { id: 'switch.pump', name: 'Garden pump', state: 'off', unit: '', kind: 'toggle' },
      { id: 'sensor.humidity', name: 'Humidity', state: '58', unit: '%', kind: 'value' },
    ] };
  },
};
