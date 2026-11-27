// Nextcloud renderer. data = { version, users, files, shares, active24h, freeSpace, cpuload, memTotal, memUsed, php, db, updates }.
import { stats, meter, rows, fmt } from './kit.js';

export function render(body, d, { size, view }) {
  if (view === 'system') {
    const load = d.cpuload && d.cpuload[0] != null ? d.cpuload[0] : null;
    if (size === 'small') { body.append(stats([{ label: 'Load (1 min)', value: load == null ? '–' : load.toFixed(2) }])); return; }
    body.append(stats([{ label: 'Load 1 / 5 / 15 min', value: (d.cpuload || []).map((x) => (x == null ? '–' : x.toFixed(2))).join(' / ') || '–' }]));
    if (d.memTotal) body.append(meter({ label: `Memory ${fmt.bytes(d.memUsed)} / ${fmt.bytes(d.memTotal)}`, value: Math.round(((d.memUsed || 0) / d.memTotal) * 100), max: 100, unit: '%', state: d.memUsed / d.memTotal > 0.9 ? 'warn' : 'ok' }));
    if (size === 'large') body.append(rows([
      { title: 'Nextcloud', right: d.version || '–' }, { title: 'PHP', right: d.php || '–' }, { title: 'Database', right: d.db || '–' },
      { title: 'App updates', right: d.updates == null ? '–' : String(d.updates), state: d.updates ? 'warn' : 'ok' },
    ]));
    return;
  }
  if (size === 'small') { body.append(stats([{ label: 'Users', value: fmt.number(d.users), sub: `${fmt.number(d.active24h)} active today` }])); return; }
  body.append(stats([
    { label: 'Users', value: fmt.number(d.users) },
    { label: 'Files', value: fmt.number(d.files, { compact: true }) },
    ...(size === 'large' ? [{ label: 'Shares', value: fmt.number(d.shares) }] : []),
    { label: 'Free space', value: fmt.bytes(d.freeSpace) },
  ]));
  if (size === 'large') body.append(rows([{ title: 'Active in the last 24 hours', right: fmt.number(d.active24h) }, { title: 'Version', right: d.version || '–' }]));
}
