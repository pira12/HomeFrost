import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { checkUrl, checkTarget, StatusChecker } from '../../lib/status.js';
import { parseSuggestions, createSuggester, hasSuggestions } from '../../lib/search.js';

function server(handler) {
  return new Promise((resolve) => {
    const s = http.createServer(handler).listen(0, '127.0.0.1', () => resolve({ s, url: `http://127.0.0.1:${s.address().port}` }));
  });
}

test('checkUrl: any answer below 500 is up, 5xx and refused are down', async () => {
  const { s, url } = await server((req, res) => { res.writeHead(req.url === '/bad' ? 503 : req.url === '/auth' ? 401 : 200); res.end('x'); });
  try {
    const ok = await checkUrl(`${url}/`);
    assert.equal(ok.up, true);
    assert.ok(ok.ms >= 0);
    assert.equal((await checkUrl(`${url}/auth`)).up, true);
    assert.deepEqual(await checkUrl(`${url}/bad`).then((r) => [r.up, r.error]), [false, 'HTTP 503']);
  } finally { s.close(); }
  const refused = await checkUrl(url);
  assert.equal(refused.up, false);
  assert.equal((await checkUrl('ftp://x')).error, 'Not an http(s) URL');
});

test('checkUrl: a server that never answers times out', async () => {
  const { s, url } = await server(() => { /* hang */ });
  try { assert.deepEqual(await checkUrl(url, { timeout: 100 }).then((r) => [r.up, r.error]), [false, 'Timed out']); }
  finally { s.closeAllConnections(); s.close(); }
});

test('checkTarget: links are checked, {host} only with a fixed host, check URL wins, opt-out respected', () => {
  assert.equal(checkTarget({ url: 'http://10.0.0.2:81' }), 'http://10.0.0.2:81');
  assert.equal(checkTarget({ url: 'http://{host}:8096' }, ''), '');
  assert.equal(checkTarget({ url: 'http://{host}:8096' }, 'nas.lan'), 'http://nas.lan:8096');
  assert.equal(checkTarget({ url: 'http://{host}:8096' }, 'fd00::1'), 'http://[fd00::1]:8096');
  assert.equal(checkTarget({ url: 'http://{host}:8096', checkUrl: 'http://10.0.0.2:8096/health' }, ''), 'http://10.0.0.2:8096/health');
  assert.equal(checkTarget({ url: 'http://a', check: false }), '');
});

test('StatusChecker: runs only while the dashboard is looked at, at most once a minute', async () => {
  let t = 1_000_000;
  const checked = [];
  const c = new StatusChecker({ getTargets: () => ['http://a', 'http://a', 'http://b'], check: async (u) => { checked.push(u); return { up: u === 'http://a', ms: 3, error: null }; }, now: () => t });
  assert.equal(c.tick(), null); // nobody looking
  c.touch();
  await c.tick();
  assert.deepEqual(checked.sort(), ['http://a', 'http://b']);
  assert.equal(c.get('http://a').up, true);
  t += 30_000;
  await c.tick();
  assert.equal(checked.length, 2);
  t += 31_000;
  await c.tick();
  assert.equal(checked.length, 4);
});

test('search suggestions: parse, cache, cap', async () => {
  assert.deepEqual(parseSuggestions(['q', ['a', '', 5, 'b']]), ['a', 'b']);
  assert.deepEqual(parseSuggestions({}), []);
  assert.ok(hasSuggestions('duckduckgo') && !hasSuggestions('kagi'));
  let calls = 0;
  const t = 0;
  const fake = { get: async (url) => { calls++; return { data: ['x', [`${new URL(url).hostname} hit`]] }; } };
  const suggest = createSuggester({ http: fake, now: () => t });
  assert.deepEqual(await suggest('duckduckgo', 'plex'), ['duckduckgo.com hit']);
  assert.deepEqual(await suggest('duckduckgo', 'PLEX'), ['duckduckgo.com hit']);
  assert.equal(calls, 1);
  assert.deepEqual(await suggest('off', 'x'), []);
  for (let i = 0; i < 20; i++) await suggest('google', `q${i}`);
  assert.ok(calls <= 10);
});

test('StatusChecker: hourly uptime history, saved and loaded again', async () => {
  const HOUR = 3_600_000;
  let t = 1000 * HOUR + 1;
  let up = true;
  const c = new StatusChecker({ getTargets: () => ['http://a'], check: async () => ({ up, ms: up ? 20 : null, error: up ? null : 'Timed out' }), now: () => t });
  c.touch();
  for (let i = 0; i < 3; i++) { await c.tick(); t += 61_000; }
  up = false;
  await c.tick();
  assert.equal(c.uptime('http://a'), 75);
  assert.equal(c.uptime('http://b'), null);
  t += 2 * HOUR;
  up = true;
  c.touch();
  await c.tick();
  const h = c.history('http://a', 24);
  assert.equal(h.length, 24);
  assert.deepEqual(h.at(-1), { up: 100, ms: 20 });
  assert.deepEqual(h.at(-2), { up: null, ms: null }); // an hour nobody looked
  assert.deepEqual(h.at(-3), { up: 75, ms: 20 });
  assert.equal(c.changed, true);

  const saved = JSON.parse(JSON.stringify(c.exportHistory()));
  assert.equal(c.changed, false);
  const d = new StatusChecker({ getTargets: () => [], now: () => t });
  d.importHistory(saved);
  assert.equal(d.uptime('http://a'), 80);
  // junk in the file is ignored; buckets older than a week are dropped
  const e = new StatusChecker({ getTargets: () => [], now: () => t + 8 * 24 * HOUR });
  e.importHistory(saved);
  e.importHistory({ version: 1, urls: { 'javascript:x': [{ h: 1, n: 1, up: 1 }], 'http://z': 'nope' } });
  assert.equal(e.uptime('http://a', 24 * 7), null);
});

test('StatusChecker: keeps checking without visitors while something needs it (alerts)', async () => {
  let t = 1_000_000;
  let awake = false;
  const c = new StatusChecker({ getTargets: () => ['http://a'], check: async () => ({ up: true, ms: 1 }), now: () => t, keepAwake: () => awake });
  assert.equal(c.tick(), null);
  awake = true;
  await c.tick();
  assert.equal(c.get('http://a').up, true);
});
