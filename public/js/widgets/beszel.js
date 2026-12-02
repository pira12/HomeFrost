// data: { systems: [{ name, status, state, cpu, mem, disk, uptime }], up, down, total } or { system }
import { stats, meter, rows, empty, fmt } from './kit.js';
import { t } from '../i18n.js';

const pct = (v) => (v == null ? '–' : `${Math.round(v)}%`);
const level = (v) => (v == null ? undefined : v >= 90 ? 'error' : v >= 75 ? 'warn' : 'ok');

export function render(body, d, { size, view }) {
  if (view === 'details' && d.system) {
    const s = d.system;
    body.append(meter({ label: 'CPU', value: Math.round(s.cpu ?? 0), unit: '%', state: level(s.cpu) }),
      meter({ label: t('Memory'), value: Math.round(s.mem ?? 0), unit: '%', state: level(s.mem) }));
    if (size !== 'small') body.append(meter({ label: t('Disk'), value: Math.round(s.disk ?? 0), unit: '%', state: level(s.disk) }));
    body.append(stats([{ label: s.name, value: s.status === 'up' ? fmt.duration(s.uptime) : s.status, sub: s.status === 'up' ? 'uptime' : '', state: s.state }]));
    return;
  }
  const list = Array.isArray(d.systems) ? d.systems : [];
  if (!list.length) { body.append(empty(t('No systems'))); return; }
  if (size === 'small') {
    body.append(stats([{ label: t('Up'), value: d.up, state: 'ok' }, { label: t('Down'), value: d.down, state: d.down ? 'error' : undefined }]));
    return;
  }
  body.append(rows(list.map((s) => ({
    title: s.name, state: s.state,
    subtitle: s.status === 'up' ? `CPU ${pct(s.cpu)} · RAM ${pct(s.mem)} · ${t('Disk')} ${pct(s.disk)}` : s.status,
    right: s.status === 'up' ? fmt.duration(s.uptime) : '',
  })), { max: size === 'large' ? 12 : 5 }));
}
