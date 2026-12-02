// data: { status, state, connected, ip, country, region, city, org }
import { stats, rows } from './kit.js';
import { t } from '../i18n.js';

export function render(body, d, { size }) {
  const place = [d.city, d.country].filter(Boolean).join(', ');
  if (size === 'small') {
    body.append(stats([{ label: d.connected ? t('VPN connected') : 'VPN ' + d.status, value: d.ip || '–', state: d.state }]));
    return;
  }
  if (!d.connected && !d.ip) { body.append(rows([{ title: 'VPN ' + d.status, subtitle: t('No public IP while disconnected'), state: d.state }])); return; }
  const items = [
    { title: d.connected ? t('Connected') : 'VPN ' + d.status, subtitle: d.org || undefined, right: d.ip || '–', state: d.state },
  ];
  if (place || d.region) items.push({ title: place || d.region, subtitle: place && d.region ? d.region : undefined, state: 'idle' });
  body.append(rows(items));
}
