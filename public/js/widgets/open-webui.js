// data: { version, total, models: [{ name, owner }] }
import { stats, rows, empty } from './kit.js';

export function render(body, d, { size }) {
  const models = Array.isArray(d.models) ? d.models : [];
  if (size === 'small' || !models.length) {
    body.append(models.length ? stats([{ label: 'Models', value: d.total, sub: d.version ? `v${d.version}` : '' }]) : empty('No models'));
    return;
  }
  body.append(stats([{ label: 'Models', value: d.total, sub: d.version ? `Open WebUI ${d.version}` : '' }]));
  body.append(rows(models.map((m) => ({ title: m.name, right: m.owner })), { max: size === 'large' ? 10 : 4 }));
}
