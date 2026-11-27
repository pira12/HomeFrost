// Clock renderer (built-in). data = { tz: string|null }. Ticks in the browser; returns a cleanup for its timer.
import { el } from './kit.js';

export function render(body, data, { size }) {
  let tz = data?.tz || undefined;
  try { new Intl.DateTimeFormat([], { timeZone: tz }); } catch { tz = undefined; }
  const time = el('div', 'w-clock-time');
  const date = el('div', 'w-clock-date');
  const zone = el('div', 'w-clock-zone', tz ? tz.replaceAll('_', ' ') : 'Local time');
  body.append(el('div', 'w-clock'));
  const box = body.firstChild;
  box.append(time);
  if (size !== 'small') box.append(date);
  box.append(zone);
  const tick = () => {
    const now = new Date();
    time.textContent = now.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', timeZone: tz });
    date.textContent = now.toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric', timeZone: tz });
  };
  tick();
  const t = setInterval(() => { if (!body.isConnected) clearInterval(t); else tick(); }, 5000);
  return () => clearInterval(t);
}
