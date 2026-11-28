// Portainer (https://www.portainer.io): environments and their containers.
import { WidgetError, joinUrl } from '../http.js';
import { text, num } from '../sanitize.js';

export function envOf(e) {
  const s = Array.isArray(e.Snapshots) && e.Snapshots.length ? e.Snapshots[e.Snapshots.length - 1] : {};
  return {
    name: text(e.Name, 80), up: e.Status === 1,
    running: num(s.RunningContainerCount) ?? 0, stopped: num(s.StoppedContainerCount) ?? 0,
    healthy: num(s.HealthyContainerCount) ?? 0, unhealthy: num(s.UnhealthyContainerCount) ?? 0,
    stacks: num(s.StackCount) ?? 0, images: num(s.ImageCount), version: text(s.DockerVersion, 30),
  };
}

export default {
  id: 'portainer',
  name: 'Portainer',
  category: 'Home & Monitoring',
  icon: 'portainer',
  description: 'Running, stopped and unhealthy containers per environment.',
  fields: [
    { key: 'url', label: 'URL', type: 'url', required: true, placeholder: 'https://192.168.1.2:9443' },
    { key: 'apiKey', label: 'Access token', type: 'secret', required: true, help: 'Portainer → My account → Access tokens → Add access token.' },
  ],
  views: { overview: 'Overview', environments: 'Environments' },
  sizes: ['small', 'medium', 'large'],
  badge: 'Unhealthy containers',
  interval: 60,
  async fetch({ view, config, secrets, http }) {
    const list = (await http.get(joinUrl(config.url, 'api/endpoints'), { auth: { type: 'header', name: 'X-API-Key', value: secrets.apiKey } })).data;
    if (!Array.isArray(list)) throw new WidgetError('Portainer returned unexpected data');
    const envs = list.slice(0, 30).map(envOf);
    const sum = (k) => envs.reduce((s, e) => s + (e[k] || 0), 0);
    const totals = { running: sum('running'), stopped: sum('stopped'), unhealthy: sum('unhealthy'), stacks: sum('stacks'), environments: envs.length, down: envs.filter((e) => !e.up).length };
    return { data: view === 'environments' ? { ...totals, envs } : totals, badge: totals.unhealthy };
  },
  demo(view) {
    const envs = [
      { name: 'local', up: true, running: 28, stopped: 3, healthy: 12, unhealthy: 1, stacks: 9, images: 54, version: '28.4.0' },
      { name: 'pi', up: true, running: 6, stopped: 0, healthy: 2, unhealthy: 0, stacks: 2, images: 11, version: '28.4.0' },
    ];
    const t = { running: 34, stopped: 3, unhealthy: 1, stacks: 11, environments: 2, down: 0 };
    return view === 'environments' ? { ...t, envs } : t;
  },
};
