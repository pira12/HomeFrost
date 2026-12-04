// Searching inside services from the command palette: "dune" finds the movie in Jellyfin, the series in Sonarr and the
// letter in Paperless. Only for a signed-in admin, since results can show more than the widgets do.
//
// A type declares it as `search: { run(ctx, term), demo? }`:
//   run    asks the service with the widget's own client and login (the same ctx as fetch) and returns up to a few
//          results: [{ title, subtitle?, url?, image? }]. url is where the result opens in the service's own web page;
//          image is a poster or cover from ctx.image(), which the browser loads through HomeFrost, never from the service.
//   demo   results to show in demo mode; the ones matching the term are shown.
// Results are cleaned here (plain short strings, http(s) links only), never passed on as the service sent them.

export const PER_SERVICE = 6;
export const MIN_TERM = 2;
export const MAX_TERM = 100;

const str = (v, max) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : typeof v === 'number' && Number.isFinite(v) ? String(v) : '');

export function checkSearch(search) {
  if (search === undefined) return;
  if (!search || typeof search.run !== 'function') throw new Error('search needs run(ctx, term)');
  if (search.demo !== undefined && !Array.isArray(search.demo)) throw new Error('search.demo must be a list');
}

/** The search term as it will be used, or '' when it's too short. */
export function cleanTerm(raw) {
  const term = str(raw, MAX_TERM);
  return term.length >= MIN_TERM ? term : '';
}

function safeUrl(v) {
  if (typeof v !== 'string' || v.length > 2000) return '';
  try { const u = new URL(v); return u.protocol === 'http:' || u.protocol === 'https:' ? u.href : ''; } catch { return ''; }
}

export function cleanResults(list) {
  if (!Array.isArray(list)) return [];
  const out = [];
  for (const r of list) {
    const title = str(r?.title, 160);
    if (!title) continue;
    out.push({ title, subtitle: str(r.subtitle, 160), url: safeUrl(r.url), ...(typeof r.image === 'string' && /^[\w-]{10,64}$/.test(r.image) ? { image: r.image } : {}) });
    if (out.length >= PER_SERVICE) break;
  }
  return out;
}

/** Demo results that match the term (any word starting with it, or containing it). */
export function demoMatches(list, term) {
  const q = term.toLowerCase();
  return (list || []).filter((r) => `${r.title} ${r.subtitle || ''}`.toLowerCase().includes(q));
}

/** A small cache for services that can only list their whole library (the *arr apps): one list per server, briefly. */
export function libraryCache({ ttl = 5 * 60_000, max = 20 } = {}) {
  const map = new Map();
  return async (key, load) => {
    const hit = map.get(key);
    if (hit && Date.now() - hit.at < ttl) return hit.value;
    const value = await load();
    map.delete(key);
    if (map.size >= max) map.delete(map.keys().next().value);
    map.set(key, { at: Date.now(), value });
    return value;
  };
}

/** Matches library entries locally: titles starting with the term first, then words, then anywhere. */
export function filterLibrary(list, term, titleOf) {
  const q = term.toLowerCase();
  const scored = [];
  for (const x of list) {
    const t = String(titleOf(x) || '').toLowerCase();
    const at = t.indexOf(q);
    if (at < 0) continue;
    scored.push({ x, s: at === 0 ? 0 : t[at - 1] === ' ' ? 1 : 2 });
  }
  return scored.sort((a, b) => a.s - b.s).slice(0, PER_SERVICE).map((y) => y.x);
}
