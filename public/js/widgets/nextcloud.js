// Nextcloud renderer. data = { version, users, files, shares, active24h, freeSpace, cpuload, memTotal, memUsed, php, db, updates }.
import { stats, meter, rows, fmt } from './kit.js';
import { t } from '../i18n.js';

export function render(body, d, { size, view }) {
  if (view === 'system') {
    const load = d.cpuload && d.cpuload[0] != null ? d.cpuload[0] : null;
    if (size === 'small') { body.append(stats([{ label: t('Load (1 min)'), value: load == null ? '–' : load.toFixed(2) }])); return; }
    body.append(stats([{ label: t('Load 1 / 5 / 15 min'), value: (d.cpuload || []).map((x) => (x == null ? '–' : x.toFixed(2))).join(' / ') || '–' }]));
    if (d.memTotal) body.append(meter({ label: `${t('Memory')} ${fmt.bytes(d.memUsed)} / ${fmt.bytes(d.memTotal)}`, value: Math.round(((d.memUsed || 0) / d.memTotal) * 100), max: 100, unit: '%', state: d.memUsed / d.memTotal > 0.9 ? 'warn' : 'ok' }));
    if (size === 'large') body.append(rows([
      { title: 'Nextcloud', right: d.version || '–' }, { title: 'PHP', right: d.php || '–' }, { title: t('Database'), right: d.db || '–' },
      { title: t('App updates'), right: d.updates == null ? '–' : String(d.updates), state: d.updates ? 'warn' : 'ok' },
    ]));
    return;
  }
  if (size === 'small') { body.append(stats([{ label: t('Users'), value: fmt.number(d.users), sub: t('{n} active today', { n: fmt.number(d.active24h) }) }])); return; }
  body.append(stats([
    { label: t('Users'), value: fmt.number(d.users) },
    { label: t('Files'), value: fmt.number(d.files, { compact: true }) },
    ...(size === 'large' ? [{ label: t('Shares'), value: fmt.number(d.shares) }] : []),
    { label: t('Free space'), value: fmt.bytes(d.freeSpace) },
  ]));
  if (size === 'large') body.append(rows([{ title: t('Active in the last 24 hours'), right: fmt.number(d.active24h) }, { title: t('Version'), right: d.version || '–' }]));
}
