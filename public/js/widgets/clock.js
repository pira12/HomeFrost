// Clock renderer (built-in). data = { tz: string|null, format: 'auto'|'12h'|'24h', seconds: boolean }.
// Ticks in the browser and returns a cleanup that stops its timer. Views: digital, analog (SVG built with DOM calls).
import { el } from './kit.js';
import { timeOptions } from '../common.js';
import { locale, t } from '../i18n.js';

const SVG = 'http://www.w3.org/2000/svg';
const svgEl = (tag, attrs = {}, cls) => {
  const n = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, String(v));
  if (cls) n.setAttribute('class', cls);
  return n;
};

function validZone(tz) {
  if (!tz) return undefined;
  try { new Intl.DateTimeFormat([], { timeZone: tz }); return tz; } catch { return undefined; }
}

function analogFace() {
  const svg = svgEl('svg', { viewBox: '-50 -50 100 100', role: 'img' }, 'w-clock-face');
  svg.append(svgEl('circle', { r: 47 }, 'w-clock-rim'));
  for (let i = 0; i < 12; i++) {
    const major = i % 3 === 0;
    svg.append(svgEl('line', { x1: 0, y1: major ? -41 : -43, x2: 0, y2: -45, transform: `rotate(${i * 30})` }, major ? 'w-clock-tick major' : 'w-clock-tick'));
  }
  const hour = svgEl('line', { x1: 0, y1: 4, x2: 0, y2: -24 }, 'w-clock-hand hour');
  const minute = svgEl('line', { x1: 0, y1: 6, x2: 0, y2: -36 }, 'w-clock-hand minute');
  const second = svgEl('line', { x1: 0, y1: 8, x2: 0, y2: -40 }, 'w-clock-hand second');
  svg.append(hour, minute, second, svgEl('circle', { r: 2.4 }, 'w-clock-pin'));
  return { svg, hour, minute, second };
}

export function render(body, data, { size, view }) {
  const tz = validZone(data?.tz);
  // "Automatic" follows Appearance → 12/24-hour clock
  const hourOpts = data?.format === '12h' ? { hour12: true } : data?.format === '24h' ? { hourCycle: 'h23' } : timeOptions();
  const showSeconds = data?.seconds === true;
  const box = el('div', `w-clock ${view === 'analog' ? 'is-analog' : 'is-digital'}`);
  const date = el('div', 'w-clock-date');
  const zone = el('div', 'w-clock-zone', tz ? tz.replaceAll('_', ' ') : t('Local time'));
  let update;

  if (view === 'analog') {
    const face = analogFace();
    face.second.classList.toggle('hidden', !showSeconds);
    box.append(face.svg);
    const fmt = new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: 'numeric', minute: 'numeric', second: 'numeric', hourCycle: 'h23' });
    update = (now) => {
      const parts = Object.fromEntries(fmt.formatToParts(now).map((p) => [p.type, Number(p.value)]));
      const s = parts.second || 0, m = (parts.minute || 0) + s / 60, h = ((parts.hour || 0) % 12) + m / 60;
      face.hour.setAttribute('transform', `rotate(${h * 30})`);
      face.minute.setAttribute('transform', `rotate(${m * 6})`);
      face.second.setAttribute('transform', `rotate(${s * 6})`);
      face.svg.setAttribute('aria-label', now.toLocaleTimeString(locale, { hour: 'numeric', minute: '2-digit', ...hourOpts, timeZone: tz }));
    };
  } else {
    const time = el('div', 'w-clock-time');
    box.append(time);
    update = (now) => {
      time.textContent = now.toLocaleTimeString(locale, { hour: 'numeric', minute: '2-digit', second: showSeconds ? '2-digit' : undefined, ...hourOpts, timeZone: tz });
    };
  }
  if (size !== 'small') box.append(date);
  box.append(zone);
  body.append(box);

  let lastDay = '';
  const tick = () => {
    const now = new Date();
    update(now);
    if (size !== 'small') {
      const d = now.toLocaleDateString(locale, { weekday: 'long', month: 'long', day: 'numeric', timeZone: tz });
      if (d !== lastDay) { lastDay = d; date.textContent = d; }
    }
  };
  tick();
  const timer = setInterval(() => { if (!body.isConnected) clearInterval(timer); else tick(); }, showSeconds ? 1000 : 5000);
  return () => clearInterval(timer);
}
