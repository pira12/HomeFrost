// Minimal iCalendar (RFC 5545) reader for the calendar widget: VEVENTs with DTSTART/DTEND/SUMMARY,
// time zones (TZID via Intl), all-day events, and common recurrence rules (RRULE with FREQ, INTERVAL,
// COUNT, UNTIL and BYDAY; EXDATE; RECURRENCE-ID overrides).
const DAY = 86400000;
const WEEKDAYS = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];
const MAX_INSTANCES = 2000;
// Total loop steps one expand() may take, so a calendar with thousands of old recurring events stays fast.
const MAX_STEPS = 200000;

/** Unfolded content lines: [{ name, params: {}, value }] */
export function lines(text) {
  const raw = String(text || '').replace(/\r\n/g, '\n').replace(/\n[ \t]/g, '').split('\n');
  const out = [];
  for (const l of raw) {
    // name;param="a:b";param=x:value — the first colon outside double quotes ends the name and parameters.
    // A plain scan (not a regex) so a hostile line can't make this slow.
    let colon = -1;
    let quoted = false;
    for (let i = 0; i < l.length && i < 4096; i++) {
      const c = l.charCodeAt(i);
      if (c === 34) quoted = !quoted; // "
      else if (c === 58 && !quoted) { colon = i; break; } // :
    }
    if (colon < 0) continue;
    const [name, ...ps] = l.slice(0, colon).split(';');
    const params = {};
    for (const p of ps) { const i = p.indexOf('='); if (i > 0) params[p.slice(0, i).toUpperCase()] = p.slice(i + 1).replace(/^"|"$/g, ''); }
    out.push({ name: name.toUpperCase(), params, value: l.slice(colon + 1, colon + 1 + 8192) });
  }
  return out;
}

const unescape = (s) => String(s).replace(/\\n/gi, ' ').replace(/\\([,;\\])/g, '$1').trim();

// Offset (ms) of `tz` at UTC instant `t`, using Intl. Throws for unknown zones.
function tzOffset(t, tz) {
  const f = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' });
  const p = Object.fromEntries(f.formatToParts(new Date(t)).map((x) => [x.type, x.value]));
  return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) - t;
}

/** Parses a DATE or DATE-TIME value. Returns { t (ms UTC), allDay } or null. */
export function parseDate(value, params = {}) {
  const m = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?(Z)?)?$/.exec(String(value).trim());
  if (!m) return null;
  const [, y, mo, d, h, mi, s, z] = m;
  if (h === undefined || params.VALUE === 'DATE') return { t: Date.UTC(+y, +mo - 1, +d), allDay: true };
  const wall = Date.UTC(+y, +mo - 1, +d, +h, +mi, +(s || 0));
  if (z) return { t: wall, allDay: false };
  if (params.TZID) {
    try {
      let t = wall - tzOffset(wall, params.TZID);
      t = wall - tzOffset(t, params.TZID); // second pass settles DST edges
      return { t, allDay: false };
    } catch { /* unknown or Windows zone name: treat as floating */ }
  }
  // floating time: the server's local time zone
  return { t: new Date(+y, +mo - 1, +d, +h, +mi, +(s || 0)).getTime(), allDay: false };
}

export function parseEvents(text) {
  const events = [];
  let cur = null;
  let depth = 0;
  for (const l of lines(text)) {
    if (l.name === 'BEGIN' && l.value.toUpperCase() === 'VEVENT') { cur = { exdates: [] }; depth = 0; continue; }
    if (!cur) continue;
    if (l.name === 'BEGIN') { depth++; continue; } // VALARM and friends
    if (l.name === 'END') {
      if (depth > 0) { depth--; continue; }
      if (l.value.toUpperCase() === 'VEVENT') { if (cur.start) events.push(cur); cur = null; }
      continue;
    }
    if (depth > 0) continue;
    switch (l.name) {
      case 'SUMMARY': cur.summary = unescape(l.value).slice(0, 300); break;
      case 'LOCATION': cur.location = unescape(l.value).slice(0, 200); break;
      case 'UID': cur.uid = l.value; break;
      case 'STATUS': cur.status = l.value.toUpperCase(); break;
      case 'DTSTART': { const d = parseDate(l.value, l.params); if (d) { cur.start = d.t; cur.allDay = d.allDay; } break; }
      case 'DTEND': { const d = parseDate(l.value, l.params); if (d) cur.end = d.t; break; }
      case 'DURATION': cur.duration = l.value; break;
      case 'RRULE': cur.rrule = l.value; break;
      case 'EXDATE': for (const v of l.value.split(',')) { const d = parseDate(v, l.params); if (d) cur.exdates.push(d.t); } break;
      case 'RECURRENCE-ID': { const d = parseDate(l.value, l.params); if (d) cur.recurrenceId = d.t; break; }
      default:
    }
  }
  return events;
}

function durationMs(s) {
  const m = /^([+-])?P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(String(s || ''));
  if (!m) return null;
  return (m[1] === '-' ? -1 : 1) * (((+m[2] || 0) * 7 + (+m[3] || 0)) * DAY + (+m[4] || 0) * 3600e3 + (+m[5] || 0) * 60e3 + (+m[6] || 0) * 1e3);
}

function parseRule(s) {
  const r = {};
  for (const part of String(s).split(';')) { const [k, v] = part.split('='); if (k && v) r[k.toUpperCase()] = v.toUpperCase(); }
  return r;
}

// Adds `n` months/years in UTC wall-clock terms, skipping dates that don't exist (Feb 30).
function addMonths(t, n) {
  const d = new Date(t);
  const day = d.getUTCDate();
  const r = Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + n, day, d.getUTCHours(), d.getUTCMinutes(), d.getUTCSeconds());
  return new Date(r).getUTCDate() === day ? r : null;
}

/** Start times of `ev` (and its recurrences) that fall in [from, to). */
export function occurrences(ev, from, to, budget = { steps: MAX_STEPS }) {
  const len = ev.end != null ? ev.end - ev.start : durationMs(ev.duration) ?? (ev.allDay ? DAY : 0);
  const hit = (t) => t + Math.max(len, 1) > from && t < to;
  if (!ev.rrule) return hit(ev.start) ? [ev.start] : [];
  const r = parseRule(ev.rrule);
  const interval = Math.max(1, parseInt(r.INTERVAL, 10) || 1);
  const count = parseInt(r.COUNT, 10) || Infinity;
  const until = r.UNTIL ? parseDate(r.UNTIL)?.t ?? Infinity : Infinity;
  const ex = new Set(ev.exdates);
  const byDay = (r.BYDAY || '').split(',').map((x) => WEEKDAYS.indexOf(x.replace(/^[+-]?\d+/, ''))).filter((x) => x >= 0);
  const out = [];
  let n = 0;
  const emit = (t) => {
    if (--budget.steps < 0) return false;
    if (t > until || n >= count) return false;
    n++;
    if (!ex.has(t) && hit(t)) out.push(t);
    return t < to && out.length < MAX_INSTANCES;
  };
  // Skip whole periods that end before `from` (only when no COUNT needs every occurrence counted).
  const skip = (period) => (count === Infinity && from > ev.start ? Math.max(0, Math.floor((from - ev.start) / period) - 1) : 0);
  if (r.FREQ === 'DAILY') {
    const k = skip(interval * DAY);
    for (let t = ev.start + k * interval * DAY, i = 0; i < 50000; t += interval * DAY, i++) if (!emit(t)) break;
  } else if (r.FREQ === 'WEEKLY') {
    const days = byDay.length ? byDay : [new Date(ev.start).getUTCDay()];
    const weekStart = ev.start - new Date(ev.start).getUTCDay() * DAY;
    outer: for (let w = skip(interval * 7 * DAY); w < 1e6; w++) {
      for (const wd of [...days].sort()) {
        const t = weekStart + (w * interval * 7 + wd) * DAY;
        if (t < ev.start) continue;
        if (!emit(t)) break outer;
      }
    }
  } else if (r.FREQ === 'MONTHLY' || r.FREQ === 'YEARLY') {
    const step = r.FREQ === 'MONTHLY' ? interval : interval * 12;
    const months = count === Infinity && from > ev.start ? Math.max(0, Math.floor((from - ev.start) / (31 * DAY * step)) - 1) : 0;
    for (let i = months; i < months + 5000; i++) {
      const t = addMonths(ev.start, i * step);
      if (t === null) continue;
      if (!emit(t)) break;
    }
  } else if (hit(ev.start)) out.push(ev.start);
  return out;
}

/** Events in [from, to) as { title, start, end, allDay, location }, sorted. */
export function expand(events, from, to) {
  const moved = new Map(); // uid -> Set of recurrence ids that have their own VEVENT
  for (const e of events) if (e.uid && e.recurrenceId != null) {
    if (!moved.has(e.uid)) moved.set(e.uid, new Set());
    moved.get(e.uid).add(e.recurrenceId);
  }
  const out = [];
  const budget = { steps: MAX_STEPS };
  for (const e of events) {
    if (e.status === 'CANCELLED') continue;
    if (budget.steps <= 0) break;
    const skip = e.recurrenceId == null && e.uid ? moved.get(e.uid) : null;
    const len = e.end != null ? e.end - e.start : durationMs(e.duration) ?? (e.allDay ? DAY : 0);
    for (const t of occurrences(e, from, to, budget)) {
      if (skip?.has(t)) continue;
      out.push({ title: e.summary || '(no title)', start: t, end: t + len, allDay: !!e.allDay, location: e.location || '' });
    }
  }
  return out.sort((a, b) => a.start - b.start).slice(0, MAX_INSTANCES);
}
