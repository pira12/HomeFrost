// Glances (https://nicolargo.github.io/glances/): CPU, memory, load, disks and sensors of any host
// running `glances -w`. API v4 (Glances 4) or v3 (Glances 3).
import { WidgetError, joinUrl } from '../http.js';
import { text, num } from '../sanitize.js';

export default {
  id: 'glances',
  name: 'Glances',
  category: 'Home & Monitoring',
  icon: 'glances',
  description: 'CPU, memory, load, disks and temperatures of a host running Glances.',
  fields: [
    { key: 'url', label: 'URL', type: 'url', required: true, placeholder: 'http://192.168.1.2:61208', help: 'Glances in web server mode (glances -w).' },
    { key: 'version', label: 'API version', type: 'select', options: [{ value: '4', label: 'Glances 4 (API v4)' }, { value: '3', label: 'Glances 3 (API v3)' }], default: '4' },
    { key: 'username', label: 'Username', type: 'text', help: 'Only if Glances runs with --password.' },
    { key: 'password', label: 'Password', type: 'secret' },
  ],
  views: { overview: 'Overview', disks: 'Disks', sensors: 'Sensors' },
  sizes: ['small', 'medium', 'large'],
  interval: 15,
  async fetch({ view, config, secrets, http }) {
    const v = config.version === '3' ? '3' : '4';
    const opts = config.username ? { auth: { type: 'basic', user: config.username, pass: secrets.password ?? '' } } : {};
    const get = async (p) => (await http.get(joinUrl(config.url, `api/${v}/${p}`), opts)).data;
    if (view === 'disks') {
      const fs = await get('fs');
      if (!Array.isArray(fs)) throw new WidgetError('Glances returned unexpected data');
      return { data: { disks: fs.filter((d) => num(d.size) > 0).slice(0, 12).map((d) => ({ mount: text(d.mnt_point, 120), used: num(d.used), size: num(d.size), percent: num(d.percent) })) } };
    }
    if (view === 'sensors') {
      const s = await get('sensors');
      if (!Array.isArray(s)) throw new WidgetError('Glances returned unexpected data');
      return { data: { sensors: s.filter((x) => num(x.value) != null && x.type === 'temperature_core').slice(0, 16).map((x) => ({
        label: text(x.label, 60), value: num(x.value), warning: num(x.warning), critical: num(x.critical),
      })) } };
    }
    const [cpu, mem, load, up] = await Promise.all([get('cpu'), get('mem'), get('load').catch(() => null), get('uptime').catch(() => null)]);
    if (!cpu || num(cpu.total) == null || !mem) throw new WidgetError('Glances returned unexpected data');
    return { data: {
      cpu: num(cpu.total), mem: num(mem.percent), memUsed: num(mem.used), memTotal: num(mem.total),
      load: load ? num(load.min1) : null, cores: load ? num(load.cpucore) : null, uptime: typeof up === 'string' ? up.slice(0, 40) : '',
    } };
  },
  demo(view) {
    if (view === 'disks') return { disks: [{ mount: '/', used: 41e9, size: 120e9, percent: 34.2 }, { mount: '/mnt/media', used: 9.1e12, size: 12e12, percent: 75.8 }, { mount: '/mnt/backup', used: 2.2e12, size: 4e12, percent: 55 }] };
    if (view === 'sensors') return { sensors: [{ label: 'Package id 0', value: 52, warning: 80, critical: 100 }, { label: 'Core 0', value: 49, warning: 80, critical: 100 }, { label: 'Core 1', value: 51, warning: 80, critical: 100 }] };
    return { cpu: 14.6, mem: 47.3, memUsed: 15.1e9, memTotal: 32e9, load: 0.84, cores: 8, uptime: '12 days, 3:04:11' };
  },
};
