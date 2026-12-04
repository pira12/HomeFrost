// Syncthing renderer. data = { folders: [{ label, state, global, inSync, need, error }], devices: [{ name, connected, paused, state }], behind, online, deviceCount }.
import { stats, rows, empty, fmt } from './kit.js';
import { t } from '../i18n.js';

function folderLine(f) {
  if (f.paused) return t('Paused');
  if (f.state === 'error') return f.error || t('Failing');
  if (f.need > 0) return t('{size} to go', { size: fmt.bytes(f.need) });
  if (f.state === 'warn') return t('Syncing');
  return t('Up to date · {size}', { size: fmt.bytes(f.global) });
}

export function render(body, d, { size, view }) {
  if (size === 'small') {
    body.append(stats([
      { label: d.behind ? t('Out of sync') : t('In sync'), value: d.behind || d.folders.length, state: d.behind ? 'warn' : 'ok' },
      { label: t('Devices online'), value: `${d.online}/${d.deviceCount}` },
    ]));
    return;
  }
  const max = size === 'large' ? 10 : 5;
  if (view === 'devices') {
    if (!d.devices.length) { body.append(empty(t('No other devices'))); return; }
    body.append(rows(d.devices.map((x) => ({ title: x.name, state: x.state, right: x.paused ? t('Paused') : x.connected ? t('Connected') : t('Disconnected') })), { max }));
    return;
  }
  if (!d.folders.length) { body.append(empty(t('No folders shared yet'))); return; }
  body.append(rows(d.folders.map((f) => ({
    title: f.label, state: f.state, subtitle: folderLine(f),
    progress: !f.paused && f.global > 0 && f.inSync < f.global ? f.inSync / f.global : undefined,
  })), { max }));
}
