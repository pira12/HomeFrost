import { stats, rows, empty, fmt } from './kit.js';
import { t } from '../i18n.js';

export function render(body, data, { size }) {
  if (!data.total) return body.append(empty(t('No indexers configured')));
  const head = [
    { label: t('Failing'), value: fmt.number(data.failing), state: data.failing > 0 ? 'error' : 'ok' },
    { label: t('Enabled'), value: `${fmt.number(data.enabled)}/${fmt.number(data.total)}` },
  ];
  if (size === 'small') return body.append(stats(head));
  body.append(stats(head));
  const list = size === 'large' ? data.items : data.items.filter((i) => i.state === 'error').concat(data.items.filter((i) => i.state !== 'error')).slice(0, 4);
  body.append(rows(list.map((i) => ({
    title: i.name, state: i.state,
    subtitle: i.state === 'error' ? t('Retrying in {time}', { time: fmt.duration(i.retryIn) }) : i.state === 'idle' ? t('Disabled') : '',
    right: i.protocol,
  })), { max: size === 'large' ? 8 : 3 }));
}
