// data: { running, stopped, unhealthy, stacks, environments, down, envs? }
import { stats, rows } from './kit.js';

export function render(body, d, { size, view }) {
  const items = [{ label: 'Running', value: d.running, state: 'ok' }, { label: 'Stopped', value: d.stopped }];
  if (size !== 'small') items.push({ label: 'Unhealthy', value: d.unhealthy, state: d.unhealthy ? 'error' : undefined }, { label: 'Stacks', value: d.stacks });
  body.append(stats(items));
  if (view === 'environments' && size !== 'small' && Array.isArray(d.envs)) {
    body.append(rows(d.envs.map((e) => ({
      title: e.name, state: e.up ? (e.unhealthy ? 'warn' : 'ok') : 'error',
      subtitle: e.up ? `${e.running} running · ${e.stopped} stopped${e.unhealthy ? ` · ${e.unhealthy} unhealthy` : ''}` : 'Unreachable',
      right: e.version ? `Docker ${e.version}` : '',
    })), { max: size === 'large' ? 10 : 3 }));
  }
}
