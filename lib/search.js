// Search suggestions for the dashboard's search bar. The server asks the search engine, so the
// browser only ever talks to HomeFrost. Results are cached briefly and the rate is capped.
import { createHttp } from './widgets/http.js';

const SUGGEST = {
  duckduckgo: (q) => `https://duckduckgo.com/ac/?type=list&q=${encodeURIComponent(q)}`,
  google: (q) => `https://suggestqueries.google.com/complete/search?client=firefox&q=${encodeURIComponent(q)}`,
  bing: (q) => `https://api.bing.com/osjson.aspx?query=${encodeURIComponent(q)}`,
  brave: (q) => `https://search.brave.com/api/suggest?q=${encodeURIComponent(q)}`,
};
const MAX = 8;
const TTL = 5 * 60 * 1000;
const PER_SECOND = 10;

export const hasSuggestions = (engine) => Object.hasOwn(SUGGEST, engine);

/** OpenSearch suggestion format: ["query", ["s1", "s2", ...]] -> ["s1", "s2", ...] */
export function parseSuggestions(data) {
  const list = Array.isArray(data) && Array.isArray(data[1]) ? data[1] : [];
  return list.filter((s) => typeof s === 'string' && s.trim()).map((s) => s.slice(0, 120)).slice(0, MAX);
}

export function createSuggester({ http = createHttp({ timeout: 2500, maxBytes: 64 * 1024 }), now = Date.now } = {}) {
  const cache = new Map();
  let windowStart = 0;
  let count = 0;
  return async function suggest(engine, query) {
    const q = String(query || '').trim().slice(0, 100);
    if (!q || !hasSuggestions(engine)) return [];
    const key = `${engine}:${q.toLowerCase()}`;
    const hit = cache.get(key);
    if (hit && now() - hit.at < TTL) return hit.list;
    if (now() - windowStart > 1000) { windowStart = now(); count = 0; }
    if (++count > PER_SECOND) return [];
    let list = [];
    try { list = parseSuggestions((await http.get(SUGGEST[engine](q))).data); } catch { return []; }
    cache.set(key, { at: now(), list });
    if (cache.size > 500) cache.delete(cache.keys().next().value);
    return list;
  };
}
