// Weather from Open-Meteo (no API key): https://open-meteo.com/en/docs
import { joinUrl, WidgetError } from '../http.js';

// WMO weather codes -> label + one of 8 icons (clear, partly, cloudy, fog, drizzle, rain, snow, storm).
const WMO = {
  0: ['Clear', 'clear'], 1: ['Mostly clear', 'clear'], 2: ['Partly cloudy', 'partly'], 3: ['Overcast', 'cloudy'],
  45: ['Fog', 'fog'], 48: ['Rime fog', 'fog'],
  51: ['Light drizzle', 'drizzle'], 53: ['Drizzle', 'drizzle'], 55: ['Heavy drizzle', 'drizzle'], 56: ['Freezing drizzle', 'drizzle'], 57: ['Freezing drizzle', 'drizzle'],
  61: ['Light rain', 'rain'], 63: ['Rain', 'rain'], 65: ['Heavy rain', 'rain'], 66: ['Freezing rain', 'rain'], 67: ['Freezing rain', 'rain'],
  71: ['Light snow', 'snow'], 73: ['Snow', 'snow'], 75: ['Heavy snow', 'snow'], 77: ['Snow grains', 'snow'],
  80: ['Light showers', 'rain'], 81: ['Showers', 'rain'], 82: ['Heavy showers', 'rain'],
  85: ['Snow showers', 'snow'], 86: ['Heavy snow showers', 'snow'],
  95: ['Thunderstorm', 'storm'], 96: ['Thunderstorm with hail', 'storm'], 99: ['Thunderstorm with hail', 'storm'],
};
const describe = (code) => { const [condition, icon] = WMO[code] || ['Unknown', 'cloudy']; return { condition, icon }; };
const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? Math.round(v) : null);

export default {
  id: 'weather',
  name: 'Weather',
  category: 'Built-in',
  icon: 'partly-cloudy-day',
  description: 'Current weather and a 5-day forecast for a city (Open-Meteo, no API key).',
  builtin: true,
  fields: [
    { key: 'place', label: 'Place', type: 'text', placeholder: 'Amsterdam', help: 'A display name. Use "Find city" to fill in the coordinates.' },
    { key: 'lat', label: 'Latitude', type: 'number', required: true, min: -90, max: 90 },
    { key: 'lon', label: 'Longitude', type: 'number', required: true, min: -180, max: 180 },
  ],
  views: { now: 'Now', forecast: '5-day forecast' },
  sizes: ['small', 'medium', 'large'],
  interval: 900,
  minInterval: 900,
  async fetch({ view, config, settings, http }) {
    const imperial = settings?.units === 'imperial';
    const url = joinUrl('https://api.open-meteo.com/v1', 'forecast', {
      latitude: config.lat, longitude: config.lon,
      current: 'temperature_2m,apparent_temperature,weather_code,wind_speed_10m,is_day',
      daily: 'weather_code,temperature_2m_max,temperature_2m_min',
      timezone: 'auto',
      temperature_unit: imperial ? 'fahrenheit' : 'celsius',
      wind_speed_unit: imperial ? 'mph' : 'kmh',
    });
    const d = (await http.get(url)).data;
    const c = d?.current;
    const daily = d?.daily;
    if (!c || !daily || !Array.isArray(daily.time)) throw new WidgetError('Weather service returned unexpected data');
    const at = (key, i) => (Array.isArray(daily[key]) ? daily[key][i] : undefined);
    const now = {
      place: config.place || '',
      temperature: num(c.temperature_2m), feelsLike: num(c.apparent_temperature), wind: num(c.wind_speed_10m),
      ...describe(c.weather_code), day: c.is_day !== 0,
      unit: imperial ? '°F' : '°C', windUnit: imperial ? 'mph' : 'km/h',
      today: { high: num(at('temperature_2m_max', 0)), low: num(at('temperature_2m_min', 0)) },
    };
    if (view !== 'forecast') return { data: now };
    const days = daily.time.slice(0, 5).map((date, i) => ({
      date: String(date), ...describe(at('weather_code', i)), high: num(at('temperature_2m_max', i)), low: num(at('temperature_2m_min', i)),
    }));
    return { data: { place: now.place, unit: now.unit, windUnit: now.windUnit, day: now.day, days } };
  },
  demo(view) {
    const base = { place: 'Amsterdam', unit: '°C', windUnit: 'km/h', day: true };
    if (view === 'forecast') {
      const mk = (date, code, high, low) => ({ date, ...describe(code), high, low });
      return { ...base, days: [mk('2026-11-27', 61, 12, 8), mk('2026-11-28', 3, 10, 6), mk('2026-11-29', 0, 10, 3), mk('2026-11-30', 71, 1, -2), mk('2026-12-01', 2, 9, 5)] };
    }
    return { ...base, temperature: 12, feelsLike: 9, wind: 18, ...describe(2), today: { high: 13, low: 8 } };
  },
};
