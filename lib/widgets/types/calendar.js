// Calendar: iCal feeds (Nextcloud, Google, Outlook, Proton, Fastmail…) plus Sonarr, Radarr and
// Lidarr release dates, on one agenda or month view.
import { WidgetError, joinUrl } from '../http.js';
import { parseEvents, expand } from '../ical.js';

const DAY = 86400000;
const KINDS = ['ical', 'sonarr', 'radarr', 'lidarr'];
const isoDay = (t) => new Date(t).toISOString().slice(0, 10);
const str = (v) => (typeof v === 'string' ? v : '');
const pad = (n) => String(n).padStart(2, '0');

// Day-only dates (all-day events) are sent as 'YYYY-MM-DD' so the browser doesn't shift them across time zones.
const allDayIso = (t) => isoDay(t);

async function arr(kind, src, key, http, from, to) {
  const auth = { type: 'header', name: 'X-Api-Key', value: key };
  const api = kind === 'lidarr' ? 'api/v1' : 'api/v3';
  const extra = kind === 'sonarr' ? { includeSeries: true } : kind === 'lidarr' ? { includeArtist: true } : {};
  const list = (await http.get(joinUrl(src.url, `${api}/calendar`, { start: isoDay(from), end: isoDay(to), unmonitored: false, ...extra }), { auth })).data;
  if (!Array.isArray(list)) throw new WidgetError(`${src.name} returned unexpected data`);
  const out = [];
  for (const r of list.slice(0, 500)) {
    if (kind === 'sonarr') {
      const t = Date.parse(r.airDateUtc);
      if (!Number.isFinite(t) || !r.series) continue;
      out.push({ title: str(r.series.title), sub: `S${pad(r.seasonNumber)}E${pad(r.episodeNumber)}${r.title ? ` · ${str(r.title)}` : ''}`, start: new Date(t).toISOString(), allDay: false });
    } else if (kind === 'radarr') {
      for (const [k, label] of [['inCinemas', 'In cinemas'], ['digitalRelease', 'Digital release'], ['physicalRelease', 'Physical release']]) {
        const t = Date.parse(r[k]);
        if (Number.isFinite(t) && t >= from - DAY && t < to) out.push({ title: str(r.title), sub: label, start: allDayIso(t), allDay: true });
      }
    } else {
      const t = Date.parse(r.releaseDate);
      if (Number.isFinite(t)) out.push({ title: str(r.title), sub: str(r.artist?.artistName), start: allDayIso(t), allDay: true });
    }
  }
  return out;
}

export default {
  id: 'calendar',
  name: 'Calendar',
  category: 'Built-in',
  icon: 'builtin:calendar',
  description: 'Your iCal calendars plus Sonarr, Radarr and Lidarr releases, as an agenda or a month.',
  builtin: true,
  fields: [
    { key: 'sources', label: 'Calendars', type: 'list', addLabel: 'Add calendar', help: 'iCal: a calendar\'s secret address (ends in .ics), e.g. Nextcloud → calendar ⋯ → Copy subscription link, or Google → Settings → "Secret address in iCal format". For Sonarr, Radarr and Lidarr use the app\'s URL and API key.', itemFields: [
      { key: 'name', label: 'Name', type: 'text', required: true, placeholder: 'Family' },
      { key: 'kind', label: 'Type', type: 'select', options: [{ value: 'ical', label: 'iCal (.ics)' }, { value: 'sonarr', label: 'Sonarr' }, { value: 'radarr', label: 'Radarr' }, { value: 'lidarr', label: 'Lidarr' }], default: 'ical' },
      { key: 'url', label: 'URL', type: 'url', required: true, placeholder: 'https://…/calendar.ics' },
      { key: 'apiKey', label: 'API key', type: 'secret', placeholder: 'Sonarr, Radarr, Lidarr only' },
    ] },
    { key: 'days', label: 'Days ahead (agenda)', type: 'number', default: 14, min: 1, max: 60 },
  ],
  validate(config) {
    const list = Array.isArray(config.sources) ? config.sources : [];
    if (!list.length) return ['Add at least one calendar'];
    return list.length > 10 ? ['You can add at most 10 calendars'] : [];
  },
  views: { agenda: 'Agenda', month: 'Month' },
  sizes: ['small', 'medium', 'large'],
  badge: 'Events today',
  interval: 600,
  minInterval: 120,
  async fetch({ view, config, secrets, http }) {
    const now = Date.now();
    const today = new Date(); today.setHours(0, 0, 0, 0);
    let from = today.getTime();
    let to = from + Math.max(1, Math.min(60, Number(config.days) || 14)) * DAY;
    if (view === 'month') {
      const first = new Date(today.getFullYear(), today.getMonth(), 1);
      from = first.getTime() - 7 * DAY;
      to = new Date(today.getFullYear(), today.getMonth() + 1, 1).getTime() + 7 * DAY;
    }
    const keys = secrets?.sources && typeof secrets.sources === 'object' ? secrets.sources : {};
    const sources = (Array.isArray(config.sources) ? config.sources : []).slice(0, 10);
    const results = await Promise.allSettled(sources.map(async (src, i) => {
      const kind = KINDS.includes(src.kind) ? src.kind : 'ical';
      let events;
      if (kind === 'ical') {
        const text = (await http.get(src.url, { as: 'text', maxBytes: 8 * 1024 * 1024, headers: { accept: 'text/calendar, */*;q=0.5' } })).data;
        if (!/BEGIN:VCALENDAR/i.test(text)) throw new WidgetError(`${src.name} is not an iCal (.ics) calendar`);
        events = expand(parseEvents(text), from, to).map((e) => ({
          title: e.title, sub: e.location, allDay: e.allDay,
          start: e.allDay ? allDayIso(e.start) : new Date(e.start).toISOString(),
          end: e.allDay ? allDayIso(e.end - 1) : new Date(e.end).toISOString(),
        }));
      } else {
        const key = Object.hasOwn(keys, src.name) ? keys[src.name] : '';
        if (!key) throw new WidgetError(`${src.name}: add the API key`);
        events = await arr(kind, src, key, http, from, to);
      }
      return events.map((e) => ({ ...e, source: src.name, color: i }));
    }));
    const ok = results.filter((r) => r.status === 'fulfilled');
    if (!ok.length) {
      const e = results.find((r) => r.status === 'rejected')?.reason;
      throw e instanceof WidgetError ? e : new WidgetError('Could not read any calendar');
    }
    const events = ok.flatMap((r) => r.value).sort((a, b) => a.start.localeCompare(b.start)).slice(0, 300);
    const todayIso = isoDay(today.getTime() - today.getTimezoneOffset() * 60000);
    const todayCount = events.filter((e) => (e.allDay ? e.start === todayIso : Math.abs(Date.parse(e.start) - now) < DAY && new Date(e.start).toDateString() === new Date(now).toDateString())).length;
    const failed = results.map((r, i) => (r.status === 'rejected' ? sources[i].name : null)).filter(Boolean);
    return { data: { view, events, failed, month: view === 'month' ? `${today.getFullYear()}-${pad(today.getMonth() + 1)}` : null }, badge: todayCount };
  },
  demo(view) {
    const d = (days, h, m = 0) => { const t = new Date(); t.setHours(h, m, 0, 0); t.setDate(t.getDate() + days); return t.toISOString(); };
    const day = (days) => { const t = new Date(); t.setDate(t.getDate() + days); return `${t.getFullYear()}-${pad(t.getMonth() + 1)}-${pad(t.getDate())}`; };
    const now = new Date();
    return {
      view, failed: [], month: view === 'month' ? `${now.getFullYear()}-${pad(now.getMonth() + 1)}` : null,
      events: [
        { title: 'Dentist', sub: 'Main Street 12', start: d(0, 15, 30), allDay: false, source: 'Family', color: 0 },
        { title: 'Severance', sub: 'S03E04 · Cold Harbor', start: d(1, 3), allDay: false, source: 'Sonarr', color: 1 },
        { title: 'Bins out', sub: '', start: day(2), allDay: true, source: 'Home', color: 2 },
        { title: 'Dune: Part Three', sub: 'Digital release', start: day(4), allDay: true, source: 'Radarr', color: 3 },
        { title: 'Team dinner', sub: '', start: d(5, 19), allDay: false, source: 'Family', color: 0 },
        { title: 'Andor', sub: 'S02E08 · Who Are You?', start: d(7, 3), allDay: false, source: 'Sonarr', color: 1 },
      ],
    };
  },
};
