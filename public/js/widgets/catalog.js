// Renderer for the service catalog (lib/widgets/catalog, adapted from Valet). One renderer draws every catalog type.
// data = { kind: 'stats', items: [{ label, value, unit?, sub?, pct?, state? }], headline? }
//      | { kind: 'list', items: [{ title, subtitle?, meta?, pct?, state?, href? }] }
//      | { kind: 'status', items: [{ name, ok, detail?, state }], headline }
// Labels come from the service definitions and are shown as they are (English), like the service's own words.
import { stats, rows, empty, progress, el } from './kit.js';
import { t } from '../i18n.js';

const STAT_MAX = { small: 2, medium: 4, large: 8 };
const ROW_MAX = { small: 3, medium: 5, large: 10 };

function statBlocks(items, size) {
  const box = stats(items.slice(0, STAT_MAX[size] || 4).map((i) => ({ label: i.label, value: i.value, unit: i.unit, sub: i.sub, state: i.state })));
  // a stat with a share of a whole gets a slim meter under it
  items.slice(0, STAT_MAX[size] || 4).forEach((i, n) => { if (Number.isFinite(i.pct)) box.children[n]?.append(progress(i.pct, i.state)); });
  return box;
}

export function render(body, d, { size }) {
  const items = Array.isArray(d?.items) ? d.items : [];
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
    body.append(stats([{ label: d.headline.label, value: d.headline.value, state: d.headline.state }]));
    return;
  }
  body.append(statBlocks(items, size));
  if (size === 'large' && items.length > STAT_MAX.large) body.append(el('div', 'w-more', t('+{n} more', { n: items.length - STAT_MAX.large })));
}
