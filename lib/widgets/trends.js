// Recent history of a widget's numbers, so a card can draw how each has moved over the last hours.
// In memory only: one value per 10-minute slot (the latest one in it), 36 slots = 6 hours. Kept per widget and
// label; labels that stop appearing are dropped, and so are the widgets heard from least recently beyond a cap.

const SLOT_MS = 10 * 60_000;
const KEEP = 36;
const MAX_WIDGETS = 500;
const MIN_POINTS = 3;

/** The number a stat shows, for its trend: a share as a percentage, a plain count ("1,204"), or null. */
export function numeric(item) {
  if (Number.isFinite(item?.pct)) return Math.round(item.pct * 1000) / 10;
  const v = item?.value;
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v === 'string' && /^-?\d[\d,]*(\.\d+)?$/.test(v.trim())) return Number(v.trim().replaceAll(',', ''));
  return null;
}

export class Trends {
  #widgets = new Map();   // widgetId -> Map(label -> [{ slot, v }])

  constructor({ now = Date.now, slot = SLOT_MS, keep = KEEP, maxWidgets = MAX_WIDGETS } = {}) {
    Object.assign(this, { now, slot, keep, maxWidgets });
  }

  /** Records the numbers in `items` ({ label, value, pct? }) and returns the items, each with `trend` (oldest
   *  first, ending with now) once it has a few points. */
  add(widgetId, items) {
    if (!widgetId || !Array.isArray(items)) return items;
    let book = this.#widgets.get(widgetId);
    if (book) this.#widgets.delete(widgetId);   // most recently heard from goes last
    else book = new Map();
    this.#widgets.set(widgetId, book);
    while (this.#widgets.size > this.maxWidgets) this.#widgets.delete(this.#widgets.keys().next().value);

    const slot = Math.floor(this.now() / this.slot);
    const seen = new Set();
    const out = items.map((item) => {
      const v = numeric(item);
      const label = String(item?.label ?? '');
      if (v === null || !label || seen.has(label)) return item;
      seen.add(label);
      const points = book.get(label) || [];
      if (points.at(-1)?.slot === slot) points.at(-1).v = v; else points.push({ slot, v });
      while (points.length && points[0].slot <= slot - this.keep) points.shift();
      book.set(label, points);
      return points.length >= MIN_POINTS ? { ...item, trend: points.map((p) => p.v) } : item;
    });
    for (const label of book.keys()) if (!seen.has(label)) book.delete(label);
    return out;
  }

  forget(widgetId) { this.#widgets.delete(widgetId); }
}

/** A believable made-up history for demo mode: a gentle walk that ends at the current value. */
export function demoTrend(item, points = 24) {
  const end = numeric(item);
  // small counts and alarms ("1 firing") would only jitter; real ones show their real history once it exists
  if (end === null || end === 0 || item.state || (!Number.isFinite(item.pct) && Math.abs(end) < 10)) return null;
  let seed = 0;
  for (const ch of String(item.label)) seed = (seed * 31 + ch.charCodeAt(0)) >>> 0;
  const rand = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2 ** 32; };
  const isShare = Number.isFinite(item.pct);
  const swing = isShare ? Math.min(12, Math.max(3, end * 0.3)) : Math.max(1, Math.abs(end) * 0.12);
  const out = [end];
  let v = end;
  for (let i = 1; i < points; i++) {
    v += (rand() - 0.5) * swing;
    if (isShare) v = Math.min(100, Math.max(0, v));
    else if (Number.isInteger(end)) v = Math.max(0, v);
    out.push(Number.isInteger(end) && !isShare ? Math.round(v) : Math.round(v * 10) / 10);
  }
  return out.reverse();
}
