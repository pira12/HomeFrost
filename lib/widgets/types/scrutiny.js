// Scrutiny: S.M.A.R.T. health of your disks. Scrutiny has no login of its own.
import { joinUrl, WidgetError } from '../http.js';

const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

export default {
  id: 'scrutiny',
  name: 'Scrutiny',
  category: 'Home & Monitoring',
  icon: 'scrutiny',
  description: 'Health of every disk Scrutiny watches.',
  fields: [
    { key: 'url', label: 'URL', type: 'url', required: true, placeholder: 'http://scrutiny:8080' },
  ],
  views: { disks: 'Disks' },
  sizes: ['small', 'medium', 'large'],
  badge: 'Failing disks',
  interval: 60,
  async fetch(ctx) {
    const { data } = await ctx.http.get(joinUrl(ctx.config.url, 'api/summary'));
    const sum = data && data.data && data.data.summary;
    if (!sum || typeof sum !== 'object') throw new WidgetError('Scrutiny returned unexpected data');
    const disks = Object.values(sum).filter((x) => x && x.device).map(({ device: dv, smart }) => ({
      name: String(dv.device_name || dv.wwn || ''), model: String(dv.model_name || ''), host: String(dv.host_id || ''),
      capacity: num(dv.capacity), protocol: String(dv.device_protocol || ''),
      state: dv.device_status === 0 ? 'ok' : 'error',
      temp: smart ? num(smart.temp) : null, hours: smart ? num(smart.power_on_hours) : null,
    })).sort((a, b) => (a.state === b.state ? 0 : a.state === 'error' ? -1 : 1));
    const failing = disks.filter((d) => d.state === 'error').length;
    return { data: { disks: disks.slice(0, 50), failing, total: disks.length }, badge: failing };
  },
  demo() {
    return { failing: 1, total: 5, disks: [
      { name: 'sdb', model: 'ST8000VN004', host: 'nas', capacity: 8001563222016, protocol: 'ATA', state: 'error', temp: 41, hours: 9000 },
      { name: 'sda', model: 'WDC WD40EFRX', host: 'nas', capacity: 4000787030016, protocol: 'ATA', state: 'ok', temp: 34, hours: 41000 },
      { name: 'sdc', model: 'WDC WD40EFRX', host: 'nas', capacity: 4000787030016, protocol: 'ATA', state: 'ok', temp: 35, hours: 40800 },
      { name: 'sdd', model: 'ST8000VN004', host: 'nas', capacity: 8001563222016, protocol: 'ATA', state: 'ok', temp: 38, hours: 9000 },
      { name: 'nvme0', model: 'Samsung 980', host: 'nas', capacity: 1000204886016, protocol: 'NVMe', state: 'ok', temp: 44, hours: 5200 },
    ] };
  },
};
