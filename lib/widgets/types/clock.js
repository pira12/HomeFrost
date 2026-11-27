// Clock: no service, the browser draws the time. Task 6 adds the full options and analog view.
export default {
  id: 'clock',
  name: 'Clock',
  category: 'Built-in',
  icon: 'clock',
  description: 'The current time, in your timezone or another one.',
  builtin: true,
  fields: [
    { key: 'timezone', label: 'Timezone', type: 'text', placeholder: 'Europe/Amsterdam', help: 'Leave empty to use the browser\'s timezone.' },
  ],
  views: { digital: 'Digital' },
  sizes: ['small', 'medium'],
  interval: 3600,
  async fetch({ config }) {
    return { data: { tz: config.timezone || null } };
  },
  demo() {
    return { tz: null };
  },
};
