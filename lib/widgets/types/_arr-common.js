// Shared logic for Sonarr, Radarr and Lidarr (the *arr family: same API shape, v3 or v1).
// Each type supplies a small `spec` that maps its records onto the common item shape.
import { createHash } from 'node:crypto';
import { WidgetError, joinUrl } from '../http.js';
import { libraryCache, filterLibrary } from '../search.js';

const libraries = libraryCache();

const DAY = 86400000;
const isoDay = (ms) => new Date(ms).toISOString().slice(0, 10);

/** "01:23:45" or "1.02:03:04" -> seconds, else null. */
export function parseTimeleft(s) {
  const m = /^(?:(\d+)\.)?(\d{1,2}):(\d{2}):(\d{2})/.exec(String(s || ''));
  return m ? (Number(m[1] || 0) * 86400) + Number(m[2]) * 3600 + Number(m[3]) * 60 + Number(m[4]) : null;
}

const str = (v) => (typeof v === 'string' ? v : '');

export function arrType(spec) {
  const { id, name, api } = spec;
  const bad = () => new WidgetError(`${name} returned unexpected data`);
  const arr = (v) => { if (!Array.isArray(v)) throw bad(); return v; };

  async function fetch({ view, config, secrets, http, image }) {
    const key = secrets.apiKey;
    const auth = { type: 'header', name: 'X-Api-Key', value: key };
    const get = async (path, query) => (await http.get(joinUrl(config.url, `${api}/${path}`, query), { auth })).data;
    const soft = (p) => p.then((v) => v, () => null);
    const img = (path) => (path ? image(joinUrl(config.url, `${api}/${path}`), { headers: { 'X-Api-Key': key } }) : null);

    if (view === 'upcoming') {
      const start = Date.now();
      const list = arr(await get('calendar', { start: isoDay(start), end: isoDay(start + 14 * DAY), unmonitored: false, ...spec.calendarQuery }));
      const q = await soft(get('queue/status'));
      const items = list.map((r) => spec.calendarItem(r, start)).filter(Boolean)
        .sort((a, b) => (a.date || '').localeCompare(b.date || '')).slice(0, 20)
        .map(({ imagePath, ...it }) => ({ ...it, image: img(imagePath) }));
      return { data: { items, total: list.length }, badge: q?.totalCount ?? 0 };
    }

    if (view === 'queue') {
      const d = await get('queue', { page: 1, pageSize: 50, ...spec.queueQuery });
      if (!d || !Array.isArray(d.records)) throw bad();
      const items = d.records.slice(0, 50).map((r) => {
        const size = Number(r.size) || 0;
        const left = Number(r.sizeleft) || 0;
        const status = str(r.trackedDownloadStatus).toLowerCase();
        const raw = str(r.status).toLowerCase();
        const state = status === 'error' || raw === 'failed' ? 'error' : status === 'warning' || raw === 'warning' ? 'warn' : raw === 'paused' ? 'idle' : 'ok';
        const base = spec.queueItem(r);
        return {
          title: base.title || str(r.title), subtitle: base.subtitle, state,
          status: raw, progress: size > 0 ? Math.min(1, Math.max(0, 1 - left / size)) : null,
          timeleft: parseTimeleft(r.timeleft), image: img(base.imagePath),
        };
      });
      return { data: { total: Number(d.totalRecords) || items.length, items }, badge: Number(d.totalRecords) || 0 };
    }

    // overview
    const [missing, qs, disks, health] = await Promise.all([
      get('wanted/missing', { page: 1, pageSize: 1, monitored: true }),
      soft(get('queue/status')),
      soft(get('diskspace')),
      soft(get('health')),
    ]);
    if (!missing || typeof missing.totalRecords !== 'number') throw bad();
    const seen = new Set();
    const drives = (Array.isArray(disks) ? disks : []).filter((x) => x && x.totalSpace > 0).filter((x) => {
      const k = `${x.totalSpace}:${x.freeSpace}`;
      if (seen.has(k)) return false;
      seen.add(k); return true;
    }).slice(0, 6).map((x) => ({ label: str(x.label) || str(x.path), free: Number(x.freeSpace) || 0, total: Number(x.totalSpace) || 0 }));
    const issues = (Array.isArray(health) ? health : []).filter((h) => h && (h.type === 'warning' || h.type === 'error')).length;
    return {
      data: {
        missing: missing.totalRecords, queued: qs?.totalCount ?? null, downloading: qs?.count ?? null,
        problems: (qs?.warnings ? 1 : 0) + (qs?.errors ? 1 : 0), issues, noun: spec.noun, disks: drives,
      },
      badge: qs?.totalCount ?? 0,
    };
  }

  return {
    id, name, category: 'Media', icon: spec.icon || id, description: spec.description,
    fields: [
      { key: 'url', label: 'URL', type: 'url', required: true, placeholder: spec.placeholder, help: `Address of your ${name} instance, including any URL base.` },
      { key: 'apiKey', label: 'API key', type: 'secret', required: true, help: `${name} → Settings → General → Security → API Key` },
    ],
    views: { upcoming: 'Upcoming', queue: 'Queue', overview: 'Overview' },
    sizes: ['small', 'medium', 'large'],
    badge: 'Queue size',
    interval: 30,
    fetch,
    demo: (view) => spec.demo[view],
    // The *arr apps can't search their own library through the API (lookup asks the internet), so the whole list is
    // loaded (kept for a few minutes) and matched here.
    search: {
      async run({ config, secrets, http, image }, term) {
        const lib = spec.library;
        const key = createHash('sha256').update(`${config.url}\n${secrets.apiKey}`).digest('hex');
        const all = await libraries(key, async () => {
          const list = (await http.get(joinUrl(config.url, `${api}/${lib.path}`), { auth: { type: 'header', name: 'X-Api-Key', value: secrets.apiKey } })).data;
          if (!Array.isArray(list)) throw bad();
          return list.filter((r) => r && typeof lib.title(r) === 'string').map((r) => ({ title: lib.title(r), subtitle: lib.subtitle(r), slug: lib.slug(r), poster: Number.isInteger(r.id) ? lib.poster(r.id) : null }));
        });
        return filterLibrary(all, term, (r) => r.title).map((r) => ({
          title: r.title, subtitle: r.subtitle, url: r.slug ? joinUrl(config.url, `${lib.page}/${encodeURIComponent(r.slug)}`) : '',
          image: r.poster ? image(joinUrl(config.url, `${api}/${r.poster}`), { headers: { 'X-Api-Key': secrets.apiKey } }) : null,
        }));
      },
      demo: spec.searchDemo,
    },
  };
}
