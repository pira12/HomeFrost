// The wall display's rules, kept apart from the page so the tests can run them.

// The pages the wall takes turns with: the one in ?page= if it exists, else the chosen ones that still exist,
// else the first page ('' when the dashboard has no pages).
export function wallPages(dashboardPages, chosen, pin) {
  const ids = dashboardPages.map((p) => p.id);
  if (pin && ids.includes(pin)) return [pin];
  const list = (chosen || []).filter((id) => ids.includes(id));
  return list.length ? list : [ids[0] || ''];
}

// Whether `now` falls in the night, from "HH:MM" to "HH:MM"; a range past midnight runs overnight.
export function isNight(now, from, to) {
  const mins = (s) => { const [h, m] = String(s).split(':').map(Number); return h * 60 + m; };
  const n = now.getHours() * 60 + now.getMinutes();
  const a = mins(from);
  const b = mins(to);
  if (!Number.isFinite(a) || !Number.isFinite(b) || a === b) return false;
  return a < b ? n >= a && n < b : n >= a || n < b;
}
