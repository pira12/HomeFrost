// Place search for the weather widget's city picker (Open-Meteo geocoding, no key needed).
// Docs: https://open-meteo.com/en/docs/geocoding-api
import { joinUrl } from './http.js';

const cut = (v, n) => (typeof v === 'string' ? v.slice(0, n) : '');

export function cleanQuery(q) {
  return String(q ?? '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, 80);
}

/** -> [{ name, country, admin1, lat, lon }], at most 5. Throws on upstream errors (callers map that to a generic 502). */
export async function geocode(http, q) {
  const name = cleanQuery(q);
  if (name.length < 2) return [];
  const { data } = await http.get(joinUrl('https://geocoding-api.open-meteo.com/v1', 'search', { name, count: 5, language: 'en', format: 'json' }));
  const found = Array.isArray(data?.results) ? data.results : [];
  return found.slice(0, 5)
    .map((x) => ({
      name: cut(x?.name, 100), country: cut(x?.country, 80), admin1: cut(x?.admin1, 80),
      lat: Number.isFinite(x?.latitude) ? x.latitude : null, lon: Number.isFinite(x?.longitude) ? x.longitude : null,
    }))
    .filter((p) => p.name && p.lat !== null && p.lon !== null && Math.abs(p.lat) <= 90 && Math.abs(p.lon) <= 180);
}
