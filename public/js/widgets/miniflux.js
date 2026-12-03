// Miniflux renderer. data = { unread, read, feeds, items: [{ title, source, date, link }] }.
import { stats, rows, empty, fmt } from './kit.js';
import { t } from '../i18n.js';

export function render(body, d, { size, view }) {
  if (view === 'summary' || size === 'small') {
    const items = [{ label: t('Unread'), value: fmt.number(d.unread) }];
    if (size !== 'small') items.push({ label: t('Feeds'), value: fmt.number(d.feeds) }, { label: t('Read'), value: fmt.number(d.read) });
    body.append(stats(items));
    return;
  }
  if (!d.items.length) { body.append(empty(t('All caught up'))); return; }
  body.append(rows(d.items.map((i) => ({
    title: i.title, href: i.link,
    subtitle: [i.source, i.date ? fmt.relTime(Date.parse(i.date)) : ''].filter(Boolean).join(' · '),
  })), { max: size === 'large' ? 10 : 5 }));
}
