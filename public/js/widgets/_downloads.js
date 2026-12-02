// Shared renderer for the download-client widgets. Per-type files re-export `render` from here.
//   view 'active':   data = { down, up, active, items: [{ name, progress, down, up, eta, state }] }
//   view 'overview': data = { down, up, active, seeding, total, free }
import { stat, stats, rows, empty, fmt } from './kit.js';
import { t } from '../i18n.js';

function itemRows(items, max) {
  return rows(items.map((it) => ({
    title: it.name,
    subtitle: [fmt.percent(it.progress), it.eta != null ? t('ETA {time}', { time: fmt.duration(it.eta) }) : ''].filter(Boolean).join(' · '),
    right: it.down > 0 ? fmt.speed(it.down) : '',
    progress: it.progress,
    state: it.state,
  })), { max });
}

export function render(body, d, { size, view }) {
  if (view === 'overview') {
    if (size === 'small') {
      body.append(stat({ label: t('Download'), value: fmt.speed(d.down), sub: d.up == null ? t('{n} downloading', { n: d.active ?? 0 }) : `↑ ${fmt.speed(d.up)}` }));
      return;
    }
    const list = [{ label: t('Download'), value: fmt.speed(d.down) }];
    if (d.up != null) list.push({ label: t('Upload'), value: fmt.speed(d.up) });
    list.push({ label: t('Downloading'), value: fmt.number(d.active) });
    if (d.seeding != null) list.push({ label: t('Seeding'), value: fmt.number(d.seeding) });
    if (size === 'large') {
      if (d.total != null) list.push({ label: t('Total'), value: fmt.number(d.total) });
      if (d.free != null) list.push({ label: t('Free space'), value: fmt.bytes(d.free) });
    }
    body.append(stats(list));
    return;
  }
  const items = Array.isArray(d.items) ? d.items : [];
  if (size === 'small') {
    body.append(stat({ label: items.length ? t('{n} downloading', { n: d.active ?? items.length }) : t('Idle'), value: fmt.speed(d.down), sub: d.up == null ? '' : `↑ ${fmt.speed(d.up)}` }));
    return;
  }
  const head = [{ label: t('Download'), value: fmt.speed(d.down) }];
  if (d.up != null) head.push({ label: t('Upload'), value: fmt.speed(d.up) });
  body.append(stats(head));
  if (!items.length) { body.append(empty(t('Nothing downloading'))); return; }
  body.append(itemRows(items, size === 'large' ? 8 : 3));
}
