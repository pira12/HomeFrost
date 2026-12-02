// Uptime Kuma renderer. data = { title, up, down, pending, maintenance, total, state, monitors: [{ name, state, ping, uptime }] }.
import { stats, rows, empty, meter, fmt } from './kit.js';
import { t } from '../i18n.js';

export function render(body, d, { size, view }) {
  if (!d.total) { body.append(empty(t('No monitors on this status page'))); return; }
  if (view === 'summary' || size === 'small') {
    const items = [{ label: d.down ? t('Down') : t('All up'), value: d.down || `${d.up}/${d.total}`, state: d.state }];
    if (size !== 'small') items.push({ label: t('Up'), value: d.up, state: 'ok' }, { label: t('Pending'), value: d.pending, state: d.pending ? 'warn' : undefined });
    body.append(stats(items));
    if (size === 'large' && view === 'summary') body.append(meter({ label: t('Monitors up'), value: d.up, max: d.total, state: d.state }));
    return;
  }
  body.append(rows(d.monitors.map((m) => ({
    title: m.name, state: m.state,
    right: m.state === 'ok' && m.ping != null ? `${m.ping} ms` : m.uptime != null ? fmt.percent(m.uptime) : '',
  })), { max: size === 'large' ? 12 : 5 }));
}
