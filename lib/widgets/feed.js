// Small, tolerant feed reader: RSS 2.0, RSS 1.0 (RDF), Atom and JSON Feed. It only extracts
// titles, links and dates, so a regex scan is enough; nothing from the feed is ever rendered as HTML.
const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

export function decode(s) {
  return String(s)
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
      if (e[0] === '#') {
        const n = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
        return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : '';
      }
      return ENTITIES[e.toLowerCase()] ?? m;
    });
}

// Text content of a field: CDATA unwrapped, tags removed, entities decoded, whitespace collapsed.
export function plain(s) {
  // titles are short: never run the regexes below on more than 8 KB
  let t = String(s || '').slice(0, 8000).replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1');
  t = t.replace(/<[^>]*>/g, ' ');
  // titles are often double-escaped (&lt;b&gt;): decode, then strip any tags that appeared
  t = decode(t).replace(/<[^>]*>/g, ' ');
  return t.replace(/\s+/g, ' ').trim();
}

// Blocks between <name ...> and </name>, found with indexOf so hostile input (thousands of unclosed tags)
// stays linear: once a closing tag is missing, the scan stops.
function blocks(xml, name, max = 200) {
  const out = [];
  const lower = xml.toLowerCase();
  const open = `<${name}`;
  const close = `</${name}>`;
  let i = 0;
  while (out.length < max) {
    const a = lower.indexOf(open, i);
    if (a < 0) break;
    const after = lower[a + open.length];
    if (after !== '>' && after !== ' ' && after !== '\t' && after !== '\n' && after !== '\r' && after !== '/') { i = a + open.length; continue; }
    const b = lower.indexOf(close, a);
    if (b < 0) break;
    // the fields we read sit at the start of an item; cap what the per-item regexes see
    out.push(xml.slice(a, Math.min(b + close.length, a + 32 * 1024)));
    i = b + close.length;
  }
  return out;
}

function stripComments(xml) {
  let out = '';
  let i = 0;
  for (;;) {
    const a = xml.indexOf('<!--', i);
    if (a < 0) return out + xml.slice(i);
    out += xml.slice(i, a);
    const b = xml.indexOf('-->', a + 4);
    if (b < 0) return out; // unterminated comment: the rest is comment
    i = b + 3;
  }
}

// Only used on single items or on the part before the first item, which are small.
const tag = (xml, name) => {
  const m = new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`, 'i').exec(xml);
  return m ? m[1] : '';
};
const attr = (s, name) => {
  const m = new RegExp(`\\s${name}\\s*=\\s*("([^"]*)"|'([^']*)')`, 'i').exec(s);
  return m ? decode(m[2] ?? m[3]) : '';
};

function date(s) {
  const t = Date.parse(plain(s));
  return Number.isFinite(t) ? new Date(t).toISOString() : null;
}
function link(s, base) {
  try {
    const u = new URL(plain(s), base || undefined);
    return u.protocol === 'http:' || u.protocol === 'https:' ? u.href : '';
  } catch { return ''; }
}

/** Returns { title, items: [{ title, link, date }] } or throws on anything that isn't a feed. */
export function parseFeed(text, baseUrl = '') {
  const src = String(text || '').trim();
  if (src.startsWith('{')) {
    let j;
    try { j = JSON.parse(src); } catch { throw new Error('Not a valid feed'); }
    if (!j || !Array.isArray(j.items)) throw new Error('Not a valid feed');
    return {
      title: plain(j.title || ''),
      items: j.items.slice(0, 200).map((i) => ({
        title: plain(i?.title || i?.summary || i?.content_text || '').slice(0, 300),
        link: link(i?.url || i?.external_url || '', baseUrl), date: date(i?.date_published || i?.date_modified || ''),
      })).filter((i) => i.title),
    };
  }
  const xml = stripComments(src);
  if (/<feed[\s>]/i.test(xml)) {
    const first = xml.search(/<entry[\s>]/i);
    const head = (first < 0 ? xml : xml.slice(0, first)).slice(0, 20000);
    const items = blocks(xml, 'entry').map((e) => {
      const links = [...e.matchAll(/<link\b[^>]*>/gi)].map(([l]) => l);
      const alt = links.find((l) => !/\srel\s*=/.test(l) || /\srel\s*=\s*["']alternate["']/i.test(l)) || links[0] || '';
      return { title: plain(tag(e, 'title')).slice(0, 300), link: link(attr(alt, 'href'), baseUrl), date: date(tag(e, 'published') || tag(e, 'updated')) };
    }).filter((i) => i.title);
    return { title: plain(tag(head, 'title')), items };
  }
  if (/<(rss|rdf:RDF)[\s>]/i.test(xml)) {
    const first = xml.search(/<item[\s>]/i);
    const head = (first < 0 ? xml : xml.slice(0, first)).slice(0, 20000);
    const items = blocks(xml, 'item').map((it) => {
      const guid = /<guid[^>]*isPermaLink\s*=\s*["']true["']/i.test(it) || !/isPermaLink/i.test(it) ? tag(it, 'guid') : '';
      return {
        title: plain(tag(it, 'title') || tag(it, 'description')).slice(0, 300),
        link: link(tag(it, 'link') || attr(/<link\b[^>]*>/i.exec(it)?.[0] || '', 'href') || guid, baseUrl),
        date: date(tag(it, 'pubDate') || tag(it, 'dc:date') || tag(it, 'published')),
      };
    }).filter((i) => i.title);
    return { title: plain(tag(head, 'title')), items };
  }
  throw new Error('Not an RSS, Atom or JSON feed');
}
