import { stats, rows, empty, fmt } from './kit.js';
import { t } from '../i18n.js';

export function render(body, data, { size, view }) {
  if (view === 'stats') {
    const all = [
      { label: t('Pending'), value: fmt.number(data.pending), state: data.pending > 0 ? 'warn' : 'ok' },
      { label: t('Approved'), value: fmt.number(data.approved) },
      { label: t('Available'), value: fmt.number(data.available), state: 'ok' },
      { label: t('Processing'), value: fmt.number(data.processing) },
      { label: t('Movies'), value: fmt.number(data.movie) },
      { label: t('Series'), value: fmt.number(data.tv) },
    ];
    const n = size === 'small' ? 2 : size === 'medium' ? 4 : 6;
    return body.append(stats(all.slice(0, n)));
  }
  const items = data.items || [];
  if (size === 'small') {
    return body.append(stats([
      { label: t('Pending'), value: fmt.number(data.counts?.pending), state: data.counts?.pending > 0 ? 'warn' : 'ok' },
      { label: t('Approved'), value: fmt.number(data.counts?.approved) },
    ]));
  }
  if (!items.length) return body.append(empty(t('No pending requests')));
  body.append(rows(items.map((i) => ({
    image: i.image, imageShape: 'poster', title: i.title, subtitle: i.subtitle, state: i.state,
    right: i.status === 'pending' ? t('Pending') : i.status === 'approved' ? t('Approved') : t('Declined'),
  })), { max: size === 'large' ? 8 : 4 }));
}
