// Custom API renderer. values: { values: [{ label, value, format }] }   list: { rows: [{ title, subtitle }] }
import { el, stats, rows, empty, fmt } from './kit.js';
import { t } from '../i18n.js';

function show(v) {
  if (v.value == null) return '–';
  switch (v.format) {
    case 'percent': return fmt.percent(v.value);
    case 'bytes': return fmt.bytes(v.value);
    case 'duration': return fmt.duration(v.value);
    case 'number': return fmt.number(v.value);
    default: return String(v.value);
  }
}

export function render(body, data, { size, view }) {
  if (view === 'list') {
    const list = Array.isArray(data.rows) ? data.rows : [];
    if (!list.length) { body.append(empty(t('The list is empty'))); return; }
    const max = size === 'large' ? 10 : size === 'medium' ? 5 : 3;
    body.append(el('div', 'w-custom', null));
    body.lastChild.append(rows(list.map((r) => ({ title: r.title || '–', subtitle: size === 'small' ? '' : r.subtitle })), { max }));
    return;
  }
  const values = Array.isArray(data.values) ? data.values : [];
  if (!values.length) { body.append(empty(t('Add values in the widget settings'))); return; }
  const max = size === 'large' ? 8 : size === 'medium' ? 4 : 1;
  const wrap = el('div', 'w-custom');
  wrap.append(stats(values.slice(0, max).map((v) => ({ label: v.label, value: show(v) }))));
  if (values.length > max && size !== 'small') wrap.append(el('div', 'w-more', `+${values.length - max} more`));
  body.append(wrap);
}
