// Clock: no service, the browser draws the time and ticks by itself.
import { WidgetError } from '../http.js';

const FORMATS = ['auto', '12h', '24h'];

export default {
  id: 'clock',
  name: 'Clock',
  category: 'Built-in',
  icon: 'builtin:clock',
  description: 'The current time, digital or analog, in your timezone or another one.',
  builtin: true,
  fields: [
    { key: 'timezone', label: 'Timezone', type: 'text', placeholder: 'Europe/Amsterdam', help: 'Leave empty to use the browser\'s timezone.' },
    { key: 'format', label: 'Time format', type: 'select', options: [{ value: 'auto', label: 'Automatic' }, { value: '12h', label: '12 hour' }, { value: '24h', label: '24 hour' }], default: 'auto' },
    { key: 'seconds', label: 'Show seconds', type: 'boolean', default: false },
  ],
  views: { digital: 'Digital', analog: 'Analog' },
  sizes: ['small', 'medium', 'large'],
  interval: 3600,
  async fetch({ config }) {
    const tz = config.timezone || null;
    if (tz) {
      try { new Intl.DateTimeFormat('en', { timeZone: tz }); }
      catch { throw new WidgetError('Unknown timezone: use a name like Europe/Amsterdam'); }
    }
    return { data: { tz, format: FORMATS.includes(config.format) ? config.format : 'auto', seconds: config.seconds === true } };
  },
  demo() {
    return { tz: null, format: 'auto', seconds: false };
  },
};
