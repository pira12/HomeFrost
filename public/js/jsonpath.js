// Tiny JSON path reader (the Custom API widget, rules, the wall's page conditions): a.b, a[0], a["x y"], .length.
// Hand-parsed; no eval, no prototype access.
const BAD = new Set(['__proto__', 'constructor', 'prototype']);

function parse(path) {
  const segs = [];
  let i = 0;
  const s = String(path);
  while (i < s.length) {
    const c = s[i];
    if (c === '.') { i++; continue; }
    if (c === '[') {
      const q = s[i + 1];
      if (q === '"' || q === "'") {
        const end = s.indexOf(q + ']', i + 2);
        if (end < 0) return null;
        segs.push(s.slice(i + 2, end));
        i = end + 2;
      } else {
        const end = s.indexOf(']', i);
        if (end < 0) return null;
        const n = s.slice(i + 1, end).trim();
        if (!/^\d+$/.test(n)) return null;
        segs.push(Number(n));
        i = end + 1;
      }
      continue;
    }
    let j = i;
    while (j < s.length && s[j] !== '.' && s[j] !== '[') j++;
    segs.push(s.slice(i, j));
    i = j;
  }
  return segs;
}

export function getPath(obj, path) {
  const segs = parse(path);
  if (!segs) return undefined;
  let cur = obj;
  for (const seg of segs) {
    if (cur === null || cur === undefined) return undefined;
    if (typeof seg === 'string' && BAD.has(seg)) return undefined;
    if (typeof cur === 'string') {
      if (seg === 'length') { cur = cur.length; continue; }
      return undefined;
    }
    if (typeof cur !== 'object') return undefined;
    if (Array.isArray(cur) && typeof seg === 'string' && /^\d+$/.test(seg)) { cur = cur[Number(seg)]; continue; }
    if (!Object.hasOwn(cur, seg)) return undefined;
    cur = cur[seg];
  }
  return cur;
}
