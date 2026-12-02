// DNS blocker renderer (AdGuard Home; Pi-hole re-exports it, same data shape).
// overview: { protection: bool|null, queries, blocked, percent, extra: [{label,value}] }
// top:      { domains: [{ name, count }], blocked }
import { el, stats, meter, rows, empty, fmt } from './kit.js';
import { t } from '../i18n.js';

export function render(body, d, { size, view }) {
  if (view === 'top') {
    if (!d.domains || !d.domains.length) { body.append(empty(t('Nothing blocked yet'))); return; }
    const max = Math.max(...d.domains.map((x) => x.count), 1);
    const n = size === 'small' ? 3 : size === 'medium' ? 5 : 10;
    body.append(rows(d.domains.slice(0, n).map((x) => ({ title: x.name, right: fmt.number(x.count), progress: x.count / max, state: 'error' })), { max: n }));
    return;
  }
  const state = d.protection === true ? 'ok' : d.protection === false ? 'error' : 'idle';
  const label = d.protection === true ? t('Protection on') : d.protection === false ? t('Protection off') : t('Protection unknown');
  if (size === 'small') {
    body.append(stats([{ label: t('blocked'), value: fmt.percent((d.percent || 0) / 100), sub: label, state }]));
    return;
  }
  body.append(stats([
    { label: t('Queries'), value: fmt.number(d.queries) },
    { label: t('Blocked'), value: fmt.number(d.blocked), state: 'warn' },
    { label: t('Blocked rate'), value: fmt.percent((d.percent || 0) / 100), state },
  ]));
  body.append(meter({ label: label, value: Math.min(100, d.percent || 0), max: 100, unit: '% blocked', state }));
  if (size === 'large' && d.extra && d.extra.length) {
    body.append(el('div', 'w-rows'));
    body.lastChild.append(...d.extra.map((x) => el('div', 'w-row-sub', `${x.label}: ${x.value}`)));
  }
}
