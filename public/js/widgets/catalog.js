// Renderer for the service catalog (lib/widgets/catalog, adapted from Valet). One renderer draws every catalog type.
// data = { kind: 'stats', items: [{ label, value, unit?, sub?, pct?, state? }], headline? }
//      | { kind: 'list', items: [{ title, subtitle?, meta?, pct?, state?, href? }] }
//      | { kind: 'status', items: [{ name, ok, detail?, state }], headline }
//      | { kind: 'backups', items: [{ name, lastSuccess?, lastRun?, result?, error?, size?, next?, overdue }] }
// A stat with a share (pct) is a ring gauge, a word with a state ("Up") a status chip, and a number with a recent
// `trend` gets a small line chart of the last hours on medium and large cards.
// Labels come from the service definitions and are shown as they are (English), like the service's own words.
import { stats, stat, rows, empty, el, ring, sparkline, chip, fmt } from './kit.js';
import { t } from '../i18n.js';

const STAT_MAX = { small: 2, medium: 4, large: 8 };
const ROW_MAX = { small: 3, medium: 5, large: 10 };

const isWord = (v) => typeof v === 'string' && v.trim() !== '' && !/\d/.test(v);
const pctText = (f) => `${Math.round(f * 100)}%`;

function gauge(i, size) {
  const b = el('div', 'w-stat w-cat-ring');
  const shownInside = typeof i.value === 'string' && i.value.length <= 5 ? i.value : pctText(i.pct);
  b.append(ring({ fraction: i.pct, state: i.state, inner: shownInside, size: size === 'small' ? 46 : 56 }));
  const words = el('div', 'w-cat-ring-text');
  words.append(el('div', 'w-stat-label', i.label));
  const sub = shownInside === i.value ? i.sub : [i.value, i.sub].filter(Boolean).join(' · ');
  if (sub) words.append(el('div', 'w-stat-sub', sub));
  b.append(words);
  return b;
}

function word(i) {
  const b = el('div', 'w-stat w-cat-chip');
  b.append(chip(i.value.trim().charAt(0).toUpperCase() + i.value.trim().slice(1).toLowerCase(), i.state));
  b.append(el('div', 'w-stat-label', i.label));
  if (i.sub) b.append(el('div', 'w-stat-sub', i.sub));
  return b;
}

function number(i, size) {
  const b = stat({ label: i.label, value: i.value, unit: i.unit, sub: i.sub, state: i.state });
  const trend = Array.isArray(i.trend) ? i.trend.filter(Number.isFinite) : [];
  if (size !== 'small' && trend.length >= 3 && Math.max(...trend) !== Math.min(...trend)) {
    const first = trend[0];
    const last = trend.at(-1);
    b.append(sparkline(trend, { state: i.state, label: t('{label}: {from} a few hours ago, {to} now', { label: i.label, from: fmt.number(first), to: fmt.number(last) }) }));
  }
  return b;
}

function statBlocks(items, size) {
  const box = el('div', 'w-stats');
  for (const i of items.slice(0, STAT_MAX[size] || 4)) {
    box.append(Number.isFinite(i.pct) ? gauge(i, size) : isWord(i.value) && i.state ? word(i) : number(i, size));
  }
  return box;
}

function backupLine(b) {
  if (b.result === 'running') return t('Running now');
  if (b.result === 'failed') return [t('Failed {time}', { time: fmt.relTime(b.lastRun || b.lastSuccess) }), b.error].filter(Boolean).join(' · ');
  if (!b.lastSuccess) return t('Never backed up');
  if (b.overdue) return t('Overdue: last backup {time}', { time: fmt.relTime(b.lastSuccess) });
  return t('Last backup {time}', { time: fmt.relTime(b.lastSuccess) });
}

function renderBackups(body, items, size) {
  if (!items.length) { body.append(empty(t('Nothing to show yet'))); return; }
  const bad = items.filter((b) => b.result === 'failed' || b.overdue).length;
  if (size === 'small') {
    body.append(stats([{ label: bad ? t('Need attention') : t('Backups OK'), value: bad || `${items.length}/${items.length}`, state: bad ? 'error' : 'ok' }]));
    return;
  }
  const state = (b) => (b.result === 'failed' ? 'error' : b.overdue || b.result === 'warning' ? 'warn' : b.result === 'running' ? 'idle' : 'ok');
  body.append(rows(items.map((b) => ({ title: b.name, subtitle: backupLine(b), state: state(b), right: b.size ? fmt.bytes(b.size) : '' })), { max: ROW_MAX[size] || 5 }));
}

export function render(body, d, { size }) {
  const items = Array.isArray(d?.items) ? d.items : [];
  if (d?.kind === 'backups') { renderBackups(body, items, size); return; }
  if (d?.kind === 'status') {
    if (!items.length) { body.append(empty(t('Nothing to show yet'))); return; }
    const down = items.filter((i) => i.state === 'error').length;
    if (size === 'small') {
      body.append(stats([{ label: down ? t('Down') : t('All up'), value: down || `${items.length}/${items.length}`, state: down ? 'error' : 'ok' }]));
      return;
    }
    const sorted = [...items].sort((a, b) => (a.state === 'error' ? 0 : 1) - (b.state === 'error' ? 0 : 1));
    body.append(rows(sorted.map((i) => ({ title: i.name, subtitle: i.detail, state: i.state })), { max: ROW_MAX[size] || 5 }));
    return;
  }
  if (d?.kind === 'list') {
    if (!items.length) { body.append(empty(t('Nothing to show yet'))); return; }
    if (size === 'small') {
      body.append(stats([{ label: items[0].title, value: items.length }]));
      return;
    }
    body.append(rows(items.map((i) => ({ title: i.title, subtitle: i.subtitle, right: i.meta, progress: Number.isFinite(i.pct) ? i.pct : undefined, state: i.state, href: i.href })), { max: ROW_MAX[size] || 5 }));
    return;
  }
  if (!items.length) { body.append(empty(t('Nothing to show yet'))); return; }
  if (size === 'small' && d.headline) {
    body.append(statBlocks([{ label: d.headline.label, value: d.headline.value, state: d.headline.state }], size));
    return;
  }
  body.append(statBlocks(items, size));
  if (size === 'large' && items.length > STAT_MAX.large) body.append(el('div', 'w-more', t('+{n} more', { n: items.length - STAT_MAX.large })));
}
