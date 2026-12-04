// Rules: "tell me when the Sonarr queue is over 10", "when Pi-hole stops blocking", "when the NAS is 90 % full".
// A rule watches one number (or word) in a widget's latest data and sends a message through the alert channel
// (ntfy, Gotify, Discord, Telegram, a webhook) when it has held for a while, and once more when it no longer does.
//
// A rule is { id, name, widgetId, path, op, value, forMinutes, enabled, createdAt }:
//   path   where the value is in what read_widget shows: "badge", "data.queued", "data.items.length"
//   op     > >= < <= == !=   (numbers compare as numbers; words compare without caring about capitals)
// The assistant sets rules up (after the admin approves the exact rule), and the admin page lists and removes them.
import { randomUUID } from 'node:crypto';
import { getPath } from './widgets/jsonpath.js';

export const MAX_RULES = 50;
export const OPS = {
  '>': { word: 'above', test: (a, b) => a > b },
  '>=': { word: 'at least', test: (a, b) => a >= b },
  '<': { word: 'below', test: (a, b) => a < b },
  '<=': { word: 'at most', test: (a, b) => a <= b },
  '==': { word: 'is', test: (a, b) => a === b },
  '!=': { word: 'is not', test: (a, b) => a !== b },
};

const str = (v, max) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');

/** A number (from a number or a numeric string), a word (lower-cased), a true/false, or null. */
function comparable(v) {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v === 'boolean') return v;
  if (typeof v === 'string') {
    const s = v.trim();
    if (/^-?\d+(\.\d+)?$/.test(s.replaceAll(',', ''))) return Number(s.replaceAll(',', ''));
    if (/^(true|false)$/i.test(s)) return s.toLowerCase() === 'true';
    return s ? s.toLowerCase() : null;
  }
  return null;
}

/** Whether the rule holds for this value: true, false, or null when the value is missing or can't be compared. */
export function holds(rule, value) {
  const a = comparable(value);
  const b = comparable(rule.value);
  if (a === null || b === null) return null;
  const op = OPS[rule.op];
  if (!op) return null;
  if (typeof a !== typeof b) return rule.op === '!=' ? true : rule.op === '==' ? false : null;
  if (typeof a !== 'number' && !['==', '!='].includes(rule.op)) return null;
  return op.test(a, b);
}

/** The value a rule looks at, in a widget's latest result ({ data, badge }). */
export const readValue = (result, path) => getPath({ data: result?.data ?? null, badge: result?.badge ?? null }, path);

const shown = (v) => (typeof v === 'string' ? `"${v}"` : String(v));

/** "Sonarr: badge above 10, for 5 minutes" */
export function describeRule(rule, widgetName) {
  const op = OPS[rule.op]?.word || rule.op;
  const time = rule.forMinutes ? `, for ${rule.forMinutes} minute${rule.forMinutes === 1 ? '' : 's'}` : '';
  return `${widgetName}: ${rule.path} ${op} ${shown(rule.value)}${time}`;
}

/**
 * Checks a rule the assistant (or the admin) proposes. `widgets` is the list of widgets ({ id, title, type }) and
 * `current(widgetId)` the latest result, so a path that finds nothing is caught before the rule is saved.
 * Returns the rule, or throws an Error saying what to fix.
 */
export function cleanRule(raw, { widgets, current, now = Date.now() }) {
  const a = raw && typeof raw === 'object' ? raw : {};
  const widget = widgets.find((w) => w.id === a.widgetId);
  if (!widget) throw new Error(`No widget with id "${a.widgetId}". Use list_widgets for the ids.`);
  const path = str(a.path, 120);
  if (!path) throw new Error('Say which value to watch: a path in what read_widget shows, such as "badge" or "data.queued".');
  if (!OPS[a.op]) throw new Error(`The comparison must be one of ${Object.keys(OPS).join(' ')}.`);
  let value = a.value;
  if (typeof value === 'string') value = str(value, 80);
  if (!(typeof value === 'number' && Number.isFinite(value)) && typeof value !== 'boolean' && !(typeof value === 'string' && value)) {
    throw new Error('The value to compare with must be a number, a word or true/false.');
  }
  const forMinutes = a.forMinutes == null || a.forMinutes === '' ? 0 : Number(a.forMinutes);
  if (!Number.isInteger(forMinutes) || forMinutes < 0 || forMinutes > 1440) throw new Error('"For how long" must be whole minutes from 0 to 1440.');
  const rule = { id: randomUUID(), name: '', widgetId: widget.id, path, op: a.op, value, forMinutes, enabled: true, createdAt: now };
  const result = current(widget.id);
  if (result && result.data != null && !result.error) {
    const v = readValue(result, path);
    if (v === undefined || (v !== null && typeof v === 'object')) throw new Error(`"${path}" isn't a single value in ${widget.title || widget.type}'s data. Look at it with read_widget and pick a number or a word.`);
    if (holds(rule, v) === null) throw new Error(`"${path}" is ${shown(v)} now, which can't be compared ${OPS[a.op].word} ${shown(value)}.`);
  }
  rule.name = str(a.name, 80) || describeRule(rule, widget.title || widget.type);
  return rule;
}

/** A rule as saved (or restored from a backup), checked again; null when it no longer makes sense. */
export function storedRule(raw, widgetIds) {
  const r = raw && typeof raw === 'object' ? raw : {};
  const value = typeof r.value === 'string' ? str(r.value, 80) : r.value;
  if (typeof r.id !== 'string' || !/^[\w-]{1,80}$/.test(r.id) || !widgetIds.has(r.widgetId) || !OPS[r.op] || !str(r.path, 120)) return null;
  if (!(typeof value === 'number' && Number.isFinite(value)) && typeof value !== 'boolean' && !(typeof value === 'string' && value)) return null;
  const forMinutes = Number.isInteger(r.forMinutes) && r.forMinutes >= 0 && r.forMinutes <= 1440 ? r.forMinutes : 0;
  return { id: r.id, name: str(r.name, 80) || r.path, widgetId: r.widgetId, path: str(r.path, 120), op: r.op, value, forMinutes, enabled: r.enabled !== false, createdAt: Number(r.createdAt) || 0 };
}

/** Keeps watch: call check() every half minute or so. */
export class RuleMonitor {
  #state = new Map();   // rule id -> { on, since, notified, quiet }
  #started;

  constructor({ getRules, getResult, getConfig, widgetName = (id) => id, send, now = Date.now, log = console }) {
    Object.assign(this, { getRules, getResult, getConfig, widgetName, send, now, log });
    this.lastError = null;
    this.#started = now();
  }

  /** What each rule sees now, for the admin page and the assistant: { value, firing }. */
  status(rule) {
    const r = this.getResult(rule.widgetId);
    const value = r && !r.error ? readValue(r, rule.path) : undefined;
    return { value: value === undefined || (value !== null && typeof value === 'object') ? null : value, firing: !!this.#state.get(rule.id)?.notified };
  }

  /** Looks at every rule once; sends what is due. Returns the messages sent (for tests). */
  async check() {
    const cfg = this.getConfig();
    if (!cfg?.enabled || !cfg.url) { this.#state.clear(); return []; }   // nowhere to send it: nothing is due
    const rules = this.getRules().filter((r) => r.enabled !== false);
    const now = this.now();
    const seen = new Set();
    const messages = [];
    for (const rule of rules) {
      seen.add(rule.id);
      const r = this.getResult(rule.widgetId);
      if (!r || r.error || r.data == null) continue;     // no fresh answer: keep the state it had
      const value = readValue(r, rule.path);
      const h = holds(rule, value);
      if (h === null) continue;
      let s = this.#state.get(rule.id);
      if (!s) {
        // a rule that already held before HomeFrost (re)started is where things stand, not news
        s = { on: h, since: now, notified: false, quiet: h && (rule.createdAt || 0) < this.#started };
        this.#state.set(rule.id, s);
      }
      const name = this.widgetName(rule.widgetId);
      if (h) {
        if (!s.on) { s.on = true; s.since = now; s.notified = false; s.quiet = false; }
        if (!s.notified && !s.quiet && now - s.since >= (rule.forMinutes || 0) * 60000) {
          s.notified = true;
          messages.push({ event: 'rule', title: rule.name, text: `${name}: ${rule.path} is ${shown(value)} (${OPS[rule.op].word} ${shown(rule.value)})`, apps: [], at: now });
        }
      } else if (s.on) {
        if (s.notified && cfg?.recovery !== false) messages.push({ event: 'rule-ok', title: `${rule.name}: back to normal`, text: `${name}: ${rule.path} is ${shown(value)} now`, apps: [], at: now });
        s.on = false; s.notified = false; s.quiet = false; s.since = now;
      }
    }
    for (const id of this.#state.keys()) if (!seen.has(id)) this.#state.delete(id);
    for (const msg of messages) {
      try { await this.send(cfg, msg); this.lastError = null; }
      catch (e) { this.lastError = { message: e.message, at: now }; this.log.warn?.(`[homefrost] rule message not sent: ${e.message}`); }
    }
    return messages;
  }
}
