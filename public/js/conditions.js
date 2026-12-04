// Comparing a value with a line, the same way everywhere: the server's rules ("tell me when the queue is over 10")
// and the wall display's pages ("show the Media page while the queue is over 10"). No DOM here, so Node can use it.
import { getPath } from './jsonpath.js';

export const OPS = {
  '>': { word: 'above', test: (a, b) => a > b },
  '>=': { word: 'at least', test: (a, b) => a >= b },
  '<': { word: 'below', test: (a, b) => a < b },
  '<=': { word: 'at most', test: (a, b) => a <= b },
  '==': { word: 'is', test: (a, b) => a === b },
  '!=': { word: 'is not', test: (a, b) => a !== b },
};

/** A number (from a number or a numeric string, "1,204" too), a word (lower-cased), a true/false, or null. */
export function comparable(v) {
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

/** Whether { op, value } holds for this value: true, false, or null when the value is missing or can't be compared. */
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

/** The value at `path` in a widget's latest result ({ data, badge }): "badge", "data.queued", "data.items.length". */
export const readValue = (result, path) => getPath({ data: result?.data ?? null, badge: result?.badge ?? null }, path);

/** An app that needs attention: stopped, unhealthy, or failing its status check. */
export const isDown = (a) => a.state === 'stopped' || a.state === 'error' || (!!a.status && !a.status.up);

// The widget types that tell what's playing, and what's downloading.
export const MEDIA = new Set(['plex', 'jellyfin', 'emby', 'tautulli']);
export const DOWNLOADS = new Set(['qbittorrent', 'transmission', 'deluge', 'sabnzbd', 'nzbget']);
