// data: { running, stopped, unhealthy, stacks, environments, down, envs? }
import { stats, rows } from './kit.js';
import { t } from '../i18n.js';

export function render(body, d, { size, view }) {
  const items = [{ label: t('Running'), value: d.running, state: 'ok' }, { label: t('Stopped'), value: d.stopped }];
  if (size !== 'small') items.push({ label: t('Unhealthy'), value: d.unhealthy, state: d.unhealthy ? 'error' : undefined }, { label: t('Stacks'), value: d.stacks });
  body.append(stats(items));
  if (view === 'environments' && size !== 'small' && Array.isArray(d.envs)) {
    body.append(rows(d.envs.map((e) => ({
      title: e.name, state: e.up ? (e.unhealthy ? 'warn' : 'ok') : 'error',
      subtitle: e.up ? t('{running} running · {stopped} stopped', { running: e.running, stopped: e.stopped }) + (e.unhealthy ? ` · ${t('{n} unhealthy', { n: e.unhealthy })}` : '') : t('Unreachable'),
      right: e.version ? `Docker ${e.version}` : '',
    })), { max: size === 'large' ? 10 : 3 }));
  }
}
