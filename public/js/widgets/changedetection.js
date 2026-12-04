// changedetection.io renderer. data = { total, changed, failing, watches: [{ title, url, changedAt, error, changed, state }] }.
import { stats, rows, empty, fmt } from './kit.js';
import { t } from '../i18n.js';

export function render(body, d, { size, view }) {
  if (!d.total) { body.append(empty(t('No watches yet'))); return; }
  if (view === 'summary' || size === 'small') {
    const items = [{ label: t('Changed'), value: d.changed, state: d.changed ? 'warn' : 'ok' }];
    if (size !== 'small') items.push({ label: t('Watching'), value: d.total }, { label: t('Failing'), value: d.failing, state: d.failing ? 'error' : undefined });
    body.append(stats(items));
    return;
  }
  body.append(rows(d.watches.map((w) => ({
    title: w.title, state: w.state, href: w.url,
    subtitle: w.error || (w.changedAt ? t('Changed {time}', { time: fmt.relTime(Date.parse(w.changedAt)) }) : t('No changes yet')),
  })), { max: size === 'large' ? 10 : 5 }));
}
