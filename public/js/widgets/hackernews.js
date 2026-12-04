// Hacker News renderer. data = { items: [{ title, points, comments, site, date, link }] }.
import { rows, empty, fmt } from './kit.js';
import { t } from '../i18n.js';

export function render(body, d, { size }) {
  const items = Array.isArray(d.items) ? d.items : [];
  if (!items.length) { body.append(empty(t('No stories'))); return; }
  const max = size === 'small' ? 3 : size === 'medium' ? 6 : 10;
  body.append(rows(items.map((s) => ({
    title: s.title, href: s.link,
    subtitle: [t('{n} points', { n: s.points }), t('{n} comments', { n: s.comments }), s.site].filter(Boolean).join(' · '),
    right: s.date ? fmt.relTime(Date.parse(s.date)) : '',
  })), { max }));
}
