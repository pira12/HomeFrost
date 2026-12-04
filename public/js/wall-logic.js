// The wall display's rules, kept apart from the page so the tests can run them.
import { holds, readValue, isDown, OPS, MEDIA, DOWNLOADS } from './conditions.js';

// When a page shows on the wall. `always` is the default; the others make it a page that comes and goes.
export const SHOW = ['always', 'hours', 'playing', 'downloading', 'down', 'widget'];

// Whether `now` falls in the night, from "HH:MM" to "HH:MM"; a range past midnight runs overnight.
export function isNight(now, from, to) {
  const mins = (s) => { const [h, m] = String(s).split(':').map(Number); return h * 60 + m; };
  const n = now.getHours() * 60 + now.getMinutes();
  const a = mins(from);
  const b = mins(to);
  if (!Number.isFinite(a) || !Number.isFinite(b) || a === b) return false;
  return a < b ? n >= a && n < b : n >= a || n < b;
}

const live = (widgets, types) => (widgets || []).filter((w) => types.has(w.type) && w.data && !w.error);
export const somethingPlaying = (widgets) => live(widgets, MEDIA).some((w) => (w.data.sessions || []).some((s) => s && s.state !== 'paused'));
export const somethingDownloading = (widgets) => live(widgets, DOWNLOADS).some((w) => Number(w.data.active) > 0 || (w.data.items || []).some((i) => i && i.progress < 1 && i.state !== 'paused'));

/**
 * Whether a page's condition holds now. `ctx` is { now: Date, apps, widgets } as the wall has them. A widget value
 * that isn't there yet (still loading, an error) counts as "no", so the page waits rather than flickers.
 */
export function pageShows(cond, { now = new Date(), apps = [], widgets = [] } = {}) {
  switch (cond?.show) {
    case 'hours': return isNight(now, cond.from, cond.to);
    case 'playing': return somethingPlaying(widgets);
    case 'downloading': return somethingDownloading(widgets);
    case 'down': return (apps || []).some(isDown);
    case 'widget': {
      const w = (widgets || []).find((x) => x.id === cond.widgetId);
      if (!w || w.error || w.data == null) return false;
      return holds(cond, readValue(w, cond.path)) === true;
    }
    default: return true;
  }
}

// The pages the wall takes turns with: the one in ?page= if it exists, else the chosen ones that still exist and
// whose condition holds (`when` per page id, judged with `ctx`), else the first chosen one that always shows, else
// the first page ('' when the dashboard has no pages). It never comes up empty.
export function wallPages(dashboardPages, chosen, pin, { when = {}, ctx } = {}) {
  const ids = dashboardPages.map((p) => p.id);
  if (pin && ids.includes(pin)) return [pin];
  const list = (chosen || []).filter((id) => ids.includes(id));
  const showing = list.filter((id) => pageShows(when[id], ctx));
  if (showing.length) return showing;
  const steady = list.find((id) => !when[id] || when[id].show === 'always');
  return [steady || ids[0] || ''];
}

/** A page condition in words, for the admin page: "while something is playing". */
export function describeShow(cond, widgetName = (id) => id) {
  switch (cond?.show) {
    case 'hours': return `from ${cond.from} to ${cond.to}`;
    case 'playing': return 'while something is playing';
    case 'downloading': return 'while something is downloading';
    case 'down': return 'while an app is down';
    case 'widget': return `while ${widgetName(cond.widgetId)}: ${cond.path} ${OPS[cond.op]?.word || cond.op} ${cond.value}`;
    default: return 'always';
  }
}
