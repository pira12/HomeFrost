// Home Assistant renderer. entities: { entities: [{ name, state, unit, kind }] }; overview: { name, version, total, unavailable, domains }.
import { stats, rows, empty } from './kit.js';
import { t } from '../i18n.js';

const stateOf = (e) => (e.state === 'unavailable' || e.state === 'not found' ? 'warn' : e.kind === 'toggle' ? (e.state === 'on' ? 'ok' : 'idle') : undefined);
const value = (e) => (e.unit ? `${e.state} ${e.unit}` : e.state);

export function render(body, d, { size, view }) {
  if (view === 'overview') {
    body.append(stats([
      { label: t('Entities'), value: d.total },
      ...(size === 'small' ? [] : [{ label: t('Unavailable'), value: d.unavailable, state: d.unavailable ? 'warn' : 'ok' }]),
      ...(size === 'small' ? [] : [{ label: t('Version'), value: d.version || '–' }]),
    ]));
    if (size === 'large') body.append(rows(d.domains.map((x) => ({ title: x.domain, right: String(x.count) })), { max: 8 }));
    return;
  }
  const list = d.entities || [];
  if (!list.length) { body.append(empty(t('Add entities in the widget settings'))); return; }
  if (size === 'small') {
    const e = list[0];
    body.append(stats([{ label: e.name, value: e.state, unit: e.unit, state: stateOf(e) }]));
    return;
  }
  body.append(rows(list.map((e) => ({ title: e.name, state: stateOf(e), right: value(e) })), { max: size === 'large' ? 12 : 5 }));
}
