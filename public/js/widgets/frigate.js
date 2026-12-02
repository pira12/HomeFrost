// data: cameras { cameras: [{ name, fps, detect, online }], detectors: [{ name, speed }], version } | events { events: [...] }
import { stats, rows, empty, fmt } from './kit.js';
import { t } from '../i18n.js';

export function render(body, d, { size, view }) {
  if (view === 'events') {
    const ev = Array.isArray(d.events) ? d.events : [];
    if (!ev.length) { body.append(empty(t('No detections'))); return; }
    body.append(rows(ev.map((e) => ({
      title: e.label ? e.label[0].toUpperCase() + e.label.slice(1) : t('Detection'), subtitle: `${e.camera.replace(/_/g, ' ')}${e.score ? ` · ${Math.round(e.score * 100)}%` : ''}`,
      image: e.image, imageShape: 'wide', right: e.start ? fmt.relTime(e.start * 1000) : '',
    })), { max: size === 'small' ? 2 : size === 'medium' ? 4 : 8 }));
    return;
  }
  const cams = Array.isArray(d.cameras) ? d.cameras : [];
  const offline = cams.filter((c) => !c.online).length;
  const det = (d.detectors || [])[0];
  if (size === 'small') {
    body.append(stats([{ label: t('Cameras'), value: `${cams.length - offline}/${cams.length}`, state: offline ? 'error' : 'ok', sub: det?.speed ? t('{ms} ms inference', { ms: det.speed.toFixed(1) }) : '' }]));
    return;
  }
  body.append(rows(cams.map((c) => ({ title: c.name.replace(/_/g, ' '), state: c.online ? 'ok' : 'error', right: c.online ? `${fmt.number(c.fps)} fps` : t('Offline'), subtitle: c.online ? t('{n} detections/s', { n: fmt.number(c.detect) }) : '' })), { max: size === 'large' ? 12 : 4 }));
  if (det?.speed) body.append(stats([{ label: t('{name} inference', { name: det.name }), value: det.speed.toFixed(1), unit: 'ms' }]));
}
