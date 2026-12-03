// A small YAML reader, enough for other dashboards' config files (Homepage's services.yaml and bookmarks.yaml,
// Dashy's conf.yml): block mappings and sequences, plain and quoted scalars, flow lists like [a, b], comments,
// and | or > block text. Anchors, tags and multi-document files are not supported; a flow mapping {…} is kept as
// text. It never runs code: everything comes back as plain objects, arrays, strings, numbers, booleans and null.

const KEY = /^("(?:[^"\\]|\\.)*"|'(?:[^']|'')*'|[^\s"'#\-?:,[\]{}][^:#]*?|-[^\s:#][^:#]*?)\s*:(?:\s+|$)/;

function stripComment(text) {
  let q = '';
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === q && (q === "'" || text[i - 1] !== '\\')) q = ''; continue; }
    if ((c === '"' || c === "'") && (i === 0 || /[\s:[,{-]/.test(text[i - 1]))) q = c;
    else if (c === '#' && (i === 0 || /\s/.test(text[i - 1]))) return text.slice(0, i).trimEnd();
  }
  return text.trimEnd();
}

function unquote(s) {
  if (s.length >= 2 && s[0] === '"' && s.at(-1) === '"') {
    try { return JSON.parse(s); } catch { return s.slice(1, -1); }
  }
  if (s.length >= 2 && s[0] === "'" && s.at(-1) === "'") return s.slice(1, -1).replace(/''/g, "'");
  return null;
}

function splitFlow(inner) {
  const out = [];
  let cur = '';
  let q = '';
  let depth = 0;
  for (const c of inner) {
    if (q) { cur += c; if (c === q) q = ''; continue; }
    if (c === '"' || c === "'") q = c;
    else if (c === '[' || c === '{') depth++;
    else if (c === ']' || c === '}') depth--;
    else if (c === ',' && depth === 0) { out.push(cur.trim()); cur = ''; continue; }
    cur += c;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

export function scalar(raw) {
  const s = raw.trim();
  const q = unquote(s);
  if (q !== null) return q;
  if (s.startsWith('[') && s.endsWith(']')) return splitFlow(s.slice(1, -1)).map(scalar);
  if (s === '' || s === '~' || s === 'null' || s === 'Null' || s === 'NULL') return null;
  if (/^(true|True|TRUE|yes|Yes|on|On)$/.test(s)) return true;
  if (/^(false|False|FALSE|no|No|off|Off)$/.test(s)) return false;
  if (/^[-+]?\d+(\.\d+)?$/.test(s) && s.length < 16) return Number(s);
  return s;
}

function lines(text) {
  const out = [];
  for (const raw of String(text).replace(/\r\n?/g, '\n').split('\n')) {
    if (/^\s*(---|\.\.\.)\s*$/.test(raw)) continue;
    if (/^\t/.test(raw)) throw new Error('YAML: tabs are not allowed for indentation');
    const indent = raw.length - raw.trimStart().length;
    out.push({ indent, text: raw.slice(indent), raw });
  }
  return out;
}

// Parses lines[i..] that are indented at least `min`; returns [value, next index].
function block(L, i, min) {
  while (i < L.length && !stripComment(L[i].text)) i++;
  if (i >= L.length || L[i].indent < min) return [null, i];
  const ind = L[i].indent;
  const first = stripComment(L[i].text);
  if (first === '-' || first.startsWith('- ')) return seq(L, i, ind);
  if (KEY.test(first)) return map(L, i, ind);
  return [scalar(first), i + 1];
}

function blockText(L, i, parentIndent, folded) {
  const out = [];
  let ind = -1;
  while (i < L.length && (!L[i].text.trim() || L[i].indent > parentIndent)) {
    if (L[i].text.trim()) { if (ind < 0) ind = L[i].indent; out.push(L[i].raw.slice(ind)); } else out.push('');
    i++;
  }
  while (out.length && !out.at(-1)) out.pop();
  return [folded ? out.join(' ').replace(/\s+/g, ' ').trim() : out.join('\n'), i];
}

function valueAfter(L, i, rest, ind, { seqAllowedAtSameIndent }) {
  // `rest` is what follows "key:" (or "- ") on line i
  if (/^[|>][+-]?$/.test(rest)) return blockText(L, i + 1, ind, rest[0] === '>');
  if (rest) return [scalar(rest), i + 1];
  let j = i + 1;
  while (j < L.length && !stripComment(L[j].text)) j++;
  if (j < L.length && L[j].indent > ind) return block(L, j, ind + 1);
  if (seqAllowedAtSameIndent && j < L.length && L[j].indent === ind && /^-(\s|$)/.test(stripComment(L[j].text))) return seq(L, j, ind);
  return [null, i + 1];
}

function map(L, i, ind) {
  const out = {};
  while (i < L.length) {
    const t = stripComment(L[i].text);
    if (!t) { i++; continue; }
    if (L[i].indent < ind) break;
    if (L[i].indent > ind) throw new Error(`YAML: unexpected indentation on line ${i + 1}`);
    const m = t.match(KEY);
    if (!m) break;
    const key = String(unquote(m[1]) ?? m[1].trim());
    const [v, next] = valueAfter(L, i, t.slice(m[0].length).trim(), ind, { seqAllowedAtSameIndent: true });
    if (key !== '__proto__' && key !== 'constructor' && key !== 'prototype') out[key] = v;
    i = next;
  }
  return [out, i];
}

function seq(L, i, ind) {
  const out = [];
  while (i < L.length) {
    const t = stripComment(L[i].text);
    if (!t) { i++; continue; }
    if (L[i].indent !== ind || !/^-(\s|$)/.test(t)) break;
    const rest = t.slice(1).trim();
    const restRaw = L[i].text.slice(1);
    const offset = ind + 1 + (restRaw.length - restRaw.trimStart().length);
    if (rest && KEY.test(rest) && !/^[|>]/.test(rest)) {
      // "- key: value" starts a mapping indented where the key is
      const sub = [{ indent: offset, text: L[i].text.slice(offset - ind), raw: L[i].raw }];
      let j = i + 1;
      while (j < L.length && (!stripComment(L[j].text) || L[j].indent > ind)) sub.push(L[j++]);
      out.push(map(sub, 0, offset)[0]);
      i = j;
    } else if (rest.startsWith('- ') || rest === '-') {
      const sub = [{ indent: offset, text: rest, raw: L[i].raw }];
      let j = i + 1;
      while (j < L.length && (!stripComment(L[j].text) || L[j].indent > ind)) sub.push(L[j++]);
      out.push(seq(sub, 0, offset)[0]);
      i = j;
    } else {
      const [v, next] = valueAfter(L, i, rest, ind, { seqAllowedAtSameIndent: false });
      out.push(v);
      i = next;
    }
  }
  return [out, i];
}

export function parseYaml(text) {
  if (String(text).length > 2 * 1024 * 1024) throw new Error('YAML: the file is too large');
  const L = lines(text);
  const [v, i] = block(L, 0, 0);
  for (let j = i; j < L.length; j++) if (stripComment(L[j].text)) throw new Error(`YAML: could not read line ${j + 1}`);
  return v;
}
