// data: overview { cpu, mem, memUsed, memTotal, load, cores, uptime } | disks { disks: [...] } | sensors { sensors: [...] }
import { stats, meter, rows, empty, fmt } from './kit.js';
import { t } from '../i18n.js';

const level = (v, warn = 75, bad = 90) => (v == null ? undefined : v >= bad ? 'error' : v >= warn ? 'warn' : 'ok');

export function render(body, d, { size, view }) {
  if (view === 'disks') {
    const disks = Array.isArray(d.disks) ? d.disks : [];
    if (!disks.length) { body.append(empty(t('No disks'))); return; }
    for (const x of disks.slice(0, size === 'small' ? 2 : size === 'medium' ? 4 : 10)) {
      body.append(meter({ label: x.mount, value: Math.round(x.percent ?? 0), unit: `% ${t('of {size}', { size: fmt.bytes(x.size) })}`, state: level(x.percent, 80, 92) }));
    }
    return;
  }
  if (view === 'sensors') {
    const s = Array.isArray(d.sensors) ? d.sensors : [];
    if (!s.length) { body.append(empty(t('No temperature sensors'))); return; }
    body.append(rows(s.map((x) => ({ title: x.label, right: `${Math.round(x.value)}°C`, state: x.critical && x.value >= x.critical ? 'error' : x.warning && x.value >= x.warning ? 'warn' : 'ok' })), { max: size === 'small' ? 3 : size === 'medium' ? 6 : 16 }));
    return;
  }
  if (size === 'small') {
    body.append(stats([{ label: 'CPU', value: `${Math.round(d.cpu ?? 0)}%`, state: level(d.cpu) }, { label: t('Memory'), value: `${Math.round(d.mem ?? 0)}%`, state: level(d.mem) }]));
    return;
  }
  body.append(meter({ label: 'CPU', value: Math.round(d.cpu ?? 0), unit: `%${d.load != null ? ` · ${t('load {n}', { n: fmt.number(d.load) })}` : ''}`, state: level(d.cpu) }),
    meter({ label: t('Memory'), value: Math.round(d.mem ?? 0), unit: `% · ${t('{used} of {total}', { used: fmt.bytes(d.memUsed), total: fmt.bytes(d.memTotal) })}`, state: level(d.mem) }));
  if (d.uptime) body.append(stats([{ label: t('Uptime'), value: d.uptime.replace(/,? \d+:\d+:\d+$/, '') || d.uptime }]));
}
