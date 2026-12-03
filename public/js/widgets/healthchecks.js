// Healthchecks renderer. data = { up, down, late, paused, total, state, checks: [{ name, status, state, lastPing, running }] }.
import { stats, rows, empty, fmt } from './kit.js';
import { t } from '../i18n.js';

export function render(body, d, { size, view }) {
  const word = { down: t('Down'), grace: t('Late'), up: t('Up'), new: t('Never pinged'), paused: t('Paused') };
  if (!d.total) { body.append(empty(t('No checks yet'))); return; }
  if (view === 'summary' || size === 'small') {
    const items = [{ label: d.down ? t('Down') : t('All up'), value: d.down || `${d.up}/${d.total}`, state: d.state }];
    if (size !== 'small') items.push({ label: t('Late'), value: d.late, state: d.late ? 'warn' : undefined }, { label: t('Paused'), value: d.paused });
    body.append(stats(items));
    return;
  }
  body.append(rows(d.checks.map((c) => ({
    title: c.name, state: c.state,
    subtitle: [word[c.status] || word.up, c.running ? t('running now') : '', c.lastPing ? t('last ping {time}', { time: fmt.relTime(Date.parse(c.lastPing)) }) : ''].filter(Boolean).join(' · '),
  })), { max: size === 'large' ? 10 : 5 }));
}
