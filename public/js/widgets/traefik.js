// overview: { routers|services|middlewares: { total, warnings, errors } }
// routers:  { routers: [{ name, host, status: enabled|warning|disabled|error, provider }], total }
import { stats, rows, empty } from './kit.js';

const STATE = { enabled: 'ok', warning: 'warn', disabled: 'idle', error: 'error' };
const worst = (g) => (g.errors ? 'error' : g.warnings ? 'warn' : 'ok');

export function render(body, d, { size, view }) {
  if (view === 'routers') {
    if (!d.routers || !d.routers.length) { body.append(empty('No routers configured')); return; }
    const n = size === 'small' ? 3 : size === 'medium' ? 5 : 12;
    body.append(rows(d.routers.map((r) => ({ title: r.host || r.name, subtitle: r.host ? r.name : r.provider || undefined, state: STATE[r.status] || 'idle', right: r.status === 'enabled' ? '' : r.status })), { max: n }));
    return;
  }
  const r = d.routers;
  if (size === 'small') {
    body.append(stats([{ label: r.errors ? 'router errors' : 'routers', value: String(r.errors || r.total), sub: r.warnings ? `${r.warnings} warning${r.warnings > 1 ? 's' : ''}` : undefined, state: worst(r) }]));
    return;
  }
  const item = (label, g) => ({ label, value: String(g.total), sub: g.errors || g.warnings ? `${g.errors} err · ${g.warnings} warn` : 'all healthy', state: worst(g) });
  body.append(stats([item('Routers', r), item('Services', d.services), item('Middlewares', d.middlewares)]));
}
