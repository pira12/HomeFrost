// data: { view: 'agenda'|'month', month: 'YYYY-MM'|null, failed: [names],
//         events: [{ title, sub, start, end?, allDay, source, color }] }
// All-day starts are 'YYYY-MM-DD' (no time zone); timed starts are ISO instants shown in the browser's time zone.
import { el, empty } from './kit.js';
import { timeText } from '../common.js';
import { locale, t } from '../i18n.js';

const DAY = 86400000;
const localDay = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const dayOf = (e) => (e.allDay ? e.start.slice(0, 10) : localDay(new Date(e.start)));
const color = (e) => `cal-c${Math.abs(Number(e.color) || 0) % 8}`;
const time = (e) => (e.allDay ? t('All day') : timeText(e.start));

function dayLabel(iso) {
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const [y, m, d] = iso.split('-').map(Number);
  const date = new Date(y, m - 1, d);
  const diff = Math.round((date - today) / DAY);
  if (diff === 0) return t('Today');
  if (diff === 1) return t('Tomorrow');
  return date.toLocaleDateString(locale, { weekday: diff < 7 && diff > 0 ? 'long' : 'short', month: diff < 7 && diff > 0 ? undefined : 'short', day: diff < 7 && diff > 0 ? undefined : 'numeric' });
}

function agenda(body, events, size) {
  const today = localDay(new Date());
  const upcoming = events.filter((e) => dayOf(e) >= today);
  if (!upcoming.length) { body.append(empty(t('Nothing coming up'))); return; }
  const max = size === 'small' ? 4 : size === 'medium' ? 8 : 14;
  const list = el('div', 'cal-agenda');
  let shown = 0;
  let lastDay = '';
  for (const e of upcoming) {
    if (shown >= max) break;
    const d = dayOf(e);
    if (d !== lastDay) { list.append(el('div', 'cal-day', dayLabel(d))); lastDay = d; }
    const row = el('div', `cal-event ${color(e)}`);
    row.append(el('span', 'cal-bar'));
    const main = el('div', 'cal-main');
    main.append(el('div', 'cal-title', e.title));
    const sub = [time(e), e.sub, size !== 'small' ? e.source : ''].filter(Boolean).join(' · ');
    main.append(el('div', 'cal-sub', sub));
    row.append(main);
    list.append(row);
    shown++;
  }
  if (upcoming.length > shown) list.append(el('div', 'w-more', t('+{n} more', { n: upcoming.length - shown })));
  body.append(list);
}

function month(body, events, ym, size) {
  const [y, m] = (ym || localDay(new Date()).slice(0, 7)).split('-').map(Number);
  const first = new Date(y, m - 1, 1);
  const mondayFirst = !/^en-US|^en-CA|^ja|^ko|^zh-TW|^pt-BR|^he/.test(navigator.language || '');
  const lead = (first.getDay() + (mondayFirst ? 6 : 0)) % 7;
  const days = new Date(y, m, 0).getDate();
  const byDay = new Map();
  for (const e of events) { const d = dayOf(e); if (!byDay.has(d)) byDay.set(d, []); byDay.get(d).push(e); }
  const today = localDay(new Date());

  body.append(el('div', 'cal-month-name', first.toLocaleDateString(locale, { month: 'long', year: 'numeric' })));
  const grid = el('div', `cal-grid${size === 'large' ? ' roomy' : ''}`);
  const names = [...Array(7)].map((_, i) => new Date(2024, 0, (mondayFirst ? 1 : 7) + i).toLocaleDateString(locale, { weekday: size === 'small' ? 'narrow' : 'short' }));
  for (const n of names) grid.append(el('div', 'cal-wd', n));
  for (let i = 0; i < lead; i++) grid.append(el('div', 'cal-cell empty'));
  for (let d = 1; d <= days; d++) {
    const iso = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    const list = byDay.get(iso) || [];
    const cell = el('div', `cal-cell${iso === today ? ' today' : ''}${iso < today ? ' past' : ''}`);
    cell.append(el('span', 'cal-num', String(d)));
    if (list.length) {
      cell.title = list.map((e) => `${time(e)} ${e.title}`).join('\n');
      if (size === 'large') {
        for (const e of list.slice(0, 2)) cell.append(el('span', `cal-chip ${color(e)}`, e.title));
        if (list.length > 2) cell.append(el('span', 'cal-more', `+${list.length - 2}`));
      } else {
        const dots = el('span', 'cal-dots');
        for (const e of list.slice(0, 3)) dots.append(el('i', color(e)));
        cell.append(dots);
      }
    }
    grid.append(cell);
  }
  body.append(grid);
  if (size === 'medium') {
    const next = events.filter((e) => dayOf(e) >= today).slice(0, 3);
    if (next.length) {
      const box = el('div', 'cal-agenda compact');
      for (const e of next) {
        const row = el('div', `cal-event ${color(e)}`);
        row.append(el('span', 'cal-bar'));
        const main = el('div', 'cal-main');
        main.append(el('div', 'cal-title', e.title), el('div', 'cal-sub', `${dayLabel(dayOf(e))} · ${time(e)}`));
        row.append(main);
        box.append(row);
      }
      body.append(box);
    }
  }
}

export function render(body, d, { size, view }) {
  const events = Array.isArray(d.events) ? d.events : [];
  if ((d.view || view) === 'month') month(body, events, d.month, size);
  else agenda(body, events, size);
  if (Array.isArray(d.failed) && d.failed.length) body.append(el('div', 'w-more', t('Could not read: {feeds}', { feeds: d.failed.join(', ') })));
}
