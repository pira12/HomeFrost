// Every widget's output passes through sanitizeOutput before it leaves the server.
import { WidgetError } from './http.js';

const MAX_STRING = 500;
const MAX_ARRAY = 50;
const MAX_DEPTH = 6;
const MAX_BYTES = 64 * 1024;
const BAD_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function clean(v, depth) {
  if (v === null) return null;
  switch (typeof v) {
    case 'string': return v.length > MAX_STRING ? v.slice(0, MAX_STRING) : v;
    case 'boolean': return v;
    case 'number': return Number.isFinite(v) ? v : null;
    case 'bigint': return Number.isSafeInteger(Number(v)) ? Number(v) : null;
    case 'object': break;
    default: return undefined; // function, undefined, symbol
  }
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? null : v.toISOString();
  if (depth >= MAX_DEPTH) return null;
  if (Array.isArray(v)) {
    return v.slice(0, MAX_ARRAY).map((x) => { const c = clean(x, depth + 1); return c === undefined ? null : c; });
  }
  const out = {};
  for (const k of Object.keys(v)) {
    if (BAD_KEYS.has(k)) continue;
    const c = clean(v[k], depth + 1);
    if (c !== undefined) out[k] = c;
  }
  return out;
}

export function sanitizeOutput(value) {
  const out = clean(value, 0);
  const result = out === undefined ? null : out;
  if (Buffer.byteLength(JSON.stringify(result)) > MAX_BYTES) throw new WidgetError('Widget returned too much data');
  return result;
}

export function text(v, max = 200) {
  if (v === null || v === undefined || typeof v === 'object' || typeof v === 'function' || typeof v === 'symbol') return '';
  return String(v).slice(0, max);
}

export function num(v) {
  if (v === null || v === undefined || v === '' || typeof v === 'boolean') return null;
  const n = typeof v === 'number' ? v : typeof v === 'string' ? Number(v) : NaN;
  return Number.isFinite(n) ? n : null;
}

export function list(arr, max = MAX_ARRAY) {
  return Array.isArray(arr) ? arr.slice(0, max) : [];
}

export function safeLink(v) {
  if (typeof v !== 'string') return '';
  try {
    const u = new URL(v);
    return u.protocol === 'http:' || u.protocol === 'https:' ? v : '';
  } catch { return ''; }
}
