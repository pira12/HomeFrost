// data: { running: [{ name, size, vram, until, params }], models?: [{ name, size, params, quant }], total?, version }
import { stats, rows, empty, fmt } from './kit.js';
import { t } from '../i18n.js';

export function render(body, d, { size, view }) {
  const running = Array.isArray(d.running) ? d.running : [];
  if (view === 'models') {
    const models = Array.isArray(d.models) ? d.models : [];
    if (size === 'small') { body.append(stats([{ label: t('Models'), value: d.total ?? models.length, sub: t('{n} loaded', { n: running.length }) }])); return; }
    const loaded = new Set(running.map((m) => m.name));
    body.append(rows(models.map((m) => ({ title: m.name, subtitle: [m.params, m.quant].filter(Boolean).join(' · '), right: fmt.bytes(m.size), state: loaded.has(m.name) ? 'ok' : undefined })), { max: size === 'large' ? 12 : 5 }));
    return;
  }
  if (!running.length) { body.append(empty(d.version ? `${t('Idle')} · v${d.version}` : t('No model loaded'))); return; }
  if (size === 'small') { body.append(stats([{ label: running.length === 1 ? running[0].name : t('Models loaded'), value: running.length === 1 ? fmt.bytes(running[0].vram || running[0].size) : running.length, state: 'ok' }])); return; }
  body.append(rows(running.map((m) => ({
    title: m.name, state: 'ok',
    subtitle: `${m.vram && m.size && m.vram < m.size ? `${Math.round((m.vram / m.size) * 100)}% GPU` : m.vram ? 'GPU' : 'CPU'}${m.until ? ` · ${t('unloads {time}', { time: fmt.relTime(m.until) })}` : ''}`,
    right: fmt.bytes(m.size),
  }))));
}
