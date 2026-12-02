// data: stats { total, inbox, tags, correspondents, types } | recent { docs: [{ title, added, link }] }
import { stats, rows, empty, fmt } from './kit.js';
import { t } from '../i18n.js';

export function render(body, d, { size, view }) {
  if (view === 'recent') {
    const docs = Array.isArray(d.docs) ? d.docs : [];
    if (!docs.length) { body.append(empty(t('No documents'))); return; }
    body.append(rows(docs.map((x) => ({ title: x.title, right: fmt.relTime(x.added), href: x.link || undefined })), { max: size === 'small' ? 3 : size === 'medium' ? 5 : 10 }));
    return;
  }
  const items = [{ label: t('Documents'), value: fmt.number(d.total, { compact: size === 'small' }) }, { label: t('Inbox'), value: d.inbox, state: d.inbox ? 'warn' : undefined }];
  if (size !== 'small') items.push({ label: t('Correspondents'), value: d.correspondents }, { label: t('Tags'), value: d.tags });
  body.append(stats(items));
}
