// overview: { routers|services|middlewares: { total, warnings, errors } }
// routers:  { routers: [{ name, host, status: enabled|warning|disabled|error, provider }], total }
import { stats, rows, empty } from './kit.js';
import { t, tn } from '../i18n.js';

const STATE = { enabled: 'ok', warning: 'warn', disabled: 'idle', error: 'error' };
const worst = (g) => (g.errors ? 'error' : g.warnings ? 'warn' : 'ok');

export function render(body, d, { size, view }) {
  if (view === 'routers') {
    if (!d.routers || !d.routers.length) { body.append(empty(t('No routers configured'))); return; }
    const n = size === 'small' ? 3 : size === 'medium' ? 5 : 12;
    body.append(rows(d.routers.map((r) => ({ title: r.host || r.name, subtitle: r.host ? r.name : r.provider || undefined, state: STATE[r.status] || 'idle', right: r.status === 'enabled' ? '' : r.status })), { max: n }));
    return;
  }
  const r = d.routers;
  if (size === 'small') {
    body.append(stats([{ label: r.errors ? t('router errors') : t('routers'), value: String(r.errors || r.total), sub: r.warnings ? tn(r.warnings, '{n} warning', '{n} warnings') : undefined, state: worst(r) }]));
    return;
  }
  const item = (label, g) => ({ label, value: String(g.total), sub: g.errors || g.warnings ? t('{errors} err · {warnings} warn', { errors: g.errors, warnings: g.warnings }) : t('all healthy'), state: worst(g) });
  body.append(stats([item(t('Routers'), r), item(t('Services'), d.services), item(t('Middlewares'), d.middlewares)]));
}
