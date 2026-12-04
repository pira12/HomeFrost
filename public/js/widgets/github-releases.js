// GitHub releases renderer. data = { items: [{ repo, name, tag, prerelease, date, link }], failed }.
import { rows, empty, fmt } from './kit.js';
import { t } from '../i18n.js';

export function render(body, d, { size }) {
  const items = Array.isArray(d.items) ? d.items : [];
  if (!items.length) { body.append(empty(t('No releases yet'))); return; }
  const max = size === 'small' ? 3 : size === 'medium' ? 6 : 12;
  body.append(rows(items.map((r) => ({
    icon: r.name.toLowerCase(), title: r.name, href: r.link,
    subtitle: [r.tag, r.prerelease ? t('pre-release') : '', r.repo].filter(Boolean).join(' · '),
    right: r.date ? fmt.relTime(Date.parse(r.date)) : '',
  })), { max }));
}
