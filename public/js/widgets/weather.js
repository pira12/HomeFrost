// Weather renderer. data (now) = { place, temperature, feelsLike, wind, condition, icon, day, unit, windUnit, today: { high, low } }
//                  data (forecast) = { place, unit, day, days: [{ date, condition, icon, high, low }] }
// Icons are drawn with DOM calls (8 conditions; sun or moon by day/night).
import { el, stat, stats, empty, fmt } from './kit.js';
import { locale, t } from '../i18n.js';

const SVG = 'http://www.w3.org/2000/svg';
const node = (tag, attrs, cls) => {
  const n = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs || {})) n.setAttribute(k, String(v));
  if (cls) n.setAttribute('class', cls);
  return n;
};
const CLOUD = 'M14 37a8 8 0 0 1-.8-15.96A11 11 0 0 1 34.4 19 9.5 9.5 0 0 1 35 37Z';
const KINDS = new Set(['clear', 'partly', 'cloudy', 'fog', 'drizzle', 'rain', 'snow', 'storm']);

function sun(g, cx, cy, r) {
  g.append(node('circle', { cx, cy, r }, 'wi-sun'));
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4;
    g.append(node('line', { x1: cx + Math.cos(a) * (r + 3), y1: cy + Math.sin(a) * (r + 3), x2: cx + Math.cos(a) * (r + 6), y2: cy + Math.sin(a) * (r + 6) }, 'wi-ray'));
  }
}
const moon = (g, x, y, s) => g.append(node('path', { d: 'M20 4a14 14 0 1 0 14 18A11 11 0 0 1 20 4Z', transform: `translate(${x} ${y}) scale(${s})` }, 'wi-moon'));

export function weatherIcon(kind, day = true) {
  const k = KINDS.has(kind) ? kind : 'cloudy';
  const svg = node('svg', { viewBox: '0 0 48 48', 'aria-hidden': 'true' }, `w-weather-icon wi-${k}`);
  const g = node('g');
  svg.append(g);
  if (k === 'clear') { if (day) sun(g, 24, 24, 9); else moon(g, 6, 6, 1.2); return svg; }
  if (k === 'partly') { if (day) sun(g, 17, 17, 6.5); else moon(g, 0, 0, 0.8); g.append(node('path', { d: CLOUD, transform: 'translate(4 2)' }, 'wi-cloud')); return svg; }
  const lift = k === 'cloudy' ? 0 : -5;
  if (k === 'cloudy') g.append(node('path', { d: CLOUD, transform: 'translate(-6 -8) scale(.85)' }, 'wi-cloud back'));
  g.append(node('path', { d: CLOUD, transform: `translate(${k === 'cloudy' ? 3 : 0} ${lift})` }, 'wi-cloud'));
  if (k === 'fog') for (const y of [36, 41, 46]) g.append(node('line', { x1: 10 + (y % 2) * 3, y1: y - 3, x2: 38 - (y % 2) * 3, y2: y - 3 }, 'wi-fog-line'));
  if (k === 'drizzle' || k === 'rain') for (const x of [15, 23, 31]) g.append(node('line', k === 'rain' ? { x1: x + 2, y1: 35, x2: x - 1, y2: 43 } : { x1: x + 1, y1: 36, x2: x, y2: 39 }, 'wi-drop'));
  if (k === 'snow') for (const [x, y] of [[15, 38], [24, 42], [33, 38]]) g.append(node('circle', { cx: x, cy: y, r: 2 }, 'wi-flake'));
  if (k === 'storm') g.append(node('path', { d: 'M26 30 19 40h5l-2 7 8-11h-5Z' }, 'wi-bolt'));
  return svg;
}

const deg = (n) => (n == null ? '–' : `${fmt.number(n)}°`);

function now(body, d, size) {
  const wrap = el('div', `w-weather-now size-${size}`);
  const main = el('div', 'w-weather-main');
  main.append(weatherIcon(d.icon, d.day));
  const temp = el('div', 'w-weather-temp');
  temp.append(el('span', 'w-weather-deg', d.temperature == null ? '–' : fmt.number(d.temperature)), el('span', 'w-weather-unit', d.temperature == null ? '' : d.unit || ''));
  main.append(temp);
  wrap.append(main, el('div', 'w-weather-cond', d.condition ? t(d.condition) : ''));
  if (d.place) wrap.append(el('div', 'w-weather-place', d.place));
  if (size !== 'small') {
    const items = [
      { label: t('Feels like'), value: deg(d.feelsLike) },
      { label: t('Wind'), value: d.wind == null ? '–' : fmt.number(d.wind), unit: d.windUnit },
    ];
    if (d.today) items.push({ label: t('Today'), value: `${deg(d.today.high)} / ${deg(d.today.low)}` });
    wrap.append(stats(size === 'large' ? items : items.slice(0, 2)));
  }
  body.append(wrap);
}

function forecast(body, d, size) {
  const days = Array.isArray(d.days) ? d.days.slice(0, size === 'small' ? 3 : 5) : [];
  if (!days.length) { body.append(empty(t('Forecast unavailable'))); return; }
  const wrap = el('div', `w-weather-days size-${size}`);
  days.forEach((day, i) => {
    const c = el('div', 'w-weather-day');
    const when = new Date(`${day.date}T12:00:00`);
    const label = i === 0 ? t('Today') : Number.isNaN(when.getTime()) ? day.date : when.toLocaleDateString(locale, { weekday: 'short' });
    c.append(el('div', 'w-weather-dow', label), weatherIcon(day.icon, true), el('div', 'w-weather-hi', deg(day.high)), el('div', 'w-weather-lo', deg(day.low)));
    c.title = day.condition ? t(day.condition) : '';
    wrap.append(c);
  });
  body.append(wrap);
  if (size !== 'small' && d.place) body.append(el('div', 'w-weather-place', d.place));
}

export function render(body, data, { size, view }) {
  if (view === 'forecast') forecast(body, data, size);
  else now(body, data, size);
}
