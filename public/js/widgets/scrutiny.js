// Scrutiny renderer. data = { failing, total, disks: [{ name, model, capacity, state, temp, hours }] }.
import { stats, rows, empty, fmt } from './kit.js';

export function render(body, d, { size }) {
  if (!d.total) { body.append(empty('No disks reported yet')); return; }
  if (size === 'small') {
    body.append(stats([{ label: d.failing ? 'Failing disks' : 'Disks healthy', value: d.failing || d.total, state: d.failing ? 'error' : 'ok' }]));
    return;
  }
  body.append(rows(d.disks.map((x) => ({
    title: x.model ? `${x.name} · ${x.model}` : x.name,
    subtitle: size === 'large' ? [x.capacity != null ? fmt.bytes(x.capacity) : '', x.hours != null ? `${fmt.number(x.hours)} h` : ''].filter(Boolean).join(' · ') : undefined,
    state: x.state, right: x.state === 'error' ? 'Failing' : x.temp != null ? `${x.temp}°C` : 'Healthy',
  })), { max: size === 'large' ? 10 : 4 }));
}
