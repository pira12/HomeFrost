// data: { items: [{ title, link, date, source }], failed }
import { rows, empty, fmt } from './kit.js';
import { t } from '../i18n.js';

export function render(body, d, { size }) {
  const items = Array.isArray(d.items) ? d.items : [];
  if (!items.length) { body.append(empty(t('No posts'))); return; }
  const max = size === 'small' ? 3 : size === 'medium' ? 6 : 10;
  body.append(rows(items.map((i) => ({
    title: i.title,
    subtitle: [i.source, i.date ? fmt.relTime(Date.parse(i.date)) : ''].filter(Boolean).join(' · '),
    href: i.link,
  })), { max }));
}
