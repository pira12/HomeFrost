import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { registerImage, handleWidgetImage, _resetImages, _setImageLog, _imageStats, _limits } from '../../lib/widgets/images.js';

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');

function serve(handler) {
  return new Promise((resolve) => {
    const server = http.createServer(handler);
    server.listen(0, '127.0.0.1', () => resolve({ url: `http://127.0.0.1:${server.address().port}`, close: () => { server.closeAllConnections(); server.close(); } }));
  });
}

// Front server routing /img/:token to handleWidgetImage, like server.js will.
async function front() {
  return serve((req, res) => handleWidgetImage(req, res, req.url.split('/').pop()));
}

test('registerImage rejects unsafe urls', () => {
  assert.equal(registerImage('javascript:x'), null);
  assert.equal(registerImage('file:///etc/passwd'), null);
  assert.equal(registerImage(''), null);
  assert.match(registerImage('http://127.0.0.1/p.png'), /^[A-Za-z0-9_-]{24}$/);
});

test('unknown token 404', async () => {
  const f = await front();
  try {
    const r = await fetch(`${f.url}/img/nope`);
    assert.equal(r.status, 404);
  } finally { f.close(); }
});

test('serves png from registered url', async () => {
  let seen;
  const up = await serve((req, res) => { seen = req.headers['x-api-key']; res.setHeader('content-type', 'image/png'); res.end(PNG); });
  const f = await front();
  try {
    const token = registerImage(`${up.url}/p.png`, { headers: { 'X-Api-Key': 'k' } });
    const r = await fetch(`${f.url}/img/${token}`);
    assert.equal(r.status, 200);
    assert.equal(r.headers.get('content-type'), 'image/png');
    assert.equal(r.headers.get('cache-control'), 'private, max-age=3600');
    assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(r.headers.get('content-security-policy'), "default-src 'none'; sandbox");
    assert.deepEqual(Buffer.from(await r.arrayBuffer()), PNG);
    assert.equal(seen, 'k');
    const h = await fetch(`${f.url}/img/${token}`, { method: 'HEAD' });
    assert.equal(h.status, 200);
    assert.equal((await h.arrayBuffer()).byteLength, 0);
  } finally { up.close(); f.close(); }
});

test('rejects svg content type', async () => {
  const up = await serve((req, res) => { res.setHeader('content-type', 'image/svg+xml'); res.end('<svg onload="alert(1)"/>'); });
  const f = await front();
  try {
    const r = await fetch(`${f.url}/img/${registerImage(`${up.url}/a.svg`)}`);
    assert.equal(r.status, 404);
  } finally { up.close(); f.close(); }
});

test('upstream failure gives 404', async () => {
  const up = await serve((req, res) => { res.statusCode = 500; res.end('x'); });
  const f = await front();
  try {
    const r = await fetch(`${f.url}/img/${registerImage(`${up.url}/a.png`)}`);
    assert.equal(r.status, 404);
  } finally { up.close(); f.close(); }
});

test('same url, headers and TLS setting reuse one token; anything else gets its own', () => {
  _resetImages();
  const a = registerImage('http://127.0.0.1/p.png', { headers: { 'X-Api-Key': 'k' } });
  assert.equal(registerImage('http://127.0.0.1/p.png', { headers: { 'X-Api-Key': 'k' } }), a);
  assert.notEqual(registerImage('http://127.0.0.1/p.png', { headers: { 'X-Api-Key': 'other' } }), a);
  assert.notEqual(registerImage('http://127.0.0.1/p.png'), a);
  assert.notEqual(registerImage('http://127.0.0.1/p.png', { headers: { 'X-Api-Key': 'k' }, verifyTls: false }), a);
  assert.notEqual(registerImage('http://127.0.0.1/q.png', { headers: { 'X-Api-Key': 'k' } }), a);
});

test('tokens expire after an hour unless re-registered', async (t) => {
  _resetImages();
  let now = 1_000_000;
  t.mock.method(Date, 'now', () => now);
  const a = registerImage('http://127.0.0.1/p.png');
  now += 50 * 60 * 1000;
  assert.equal(registerImage('http://127.0.0.1/p.png'), a, 'still valid, expiry refreshed');
  now += 50 * 60 * 1000;
  assert.equal(registerImage('http://127.0.0.1/p.png'), a, 'refreshed expiry kept it alive');
  now += 61 * 60 * 1000;
  const f = await front();
  try {
    const r = await fetch(`${f.url}/img/${a}`);
    assert.equal(r.status, 404);
    assert.notEqual(registerImage('http://127.0.0.1/p.png'), a, 'expired token is not reused');
  } finally { f.close(); }
});

test('concurrent requests for one token share one upstream fetch', async () => {
  _resetImages();
  let hits = 0;
  const up = await serve((req, res) => { hits++; setTimeout(() => { res.setHeader('content-type', 'image/png'); res.end(PNG); }, 50); });
  const f = await front();
  try {
    const token = registerImage(`${up.url}/p.png`);
    const rs = await Promise.all([1, 2, 3].map(() => fetch(`${f.url}/img/${token}`)));
    for (const r of rs) { assert.equal(r.status, 200); assert.deepEqual(Buffer.from(await r.arrayBuffer()), PNG); }
    assert.equal(hits, 1);
    await (await fetch(`${f.url}/img/${token}`)).arrayBuffer();
    assert.equal(hits, 1, 'served from cache');
  } finally { up.close(); f.close(); }
});

test('cache evicts least recently used by count', async () => {
  _resetImages();
  const hits = new Map();
  const up = await serve((req, res) => { hits.set(req.url, (hits.get(req.url) || 0) + 1); res.setHeader('content-type', 'image/png'); res.end(PNG); });
  const f = await front();
  try {
    const tok = (i) => registerImage(`${up.url}/${i}.png`);
    for (let i = 0; i < _limits.MAX_CACHED; i++) await (await fetch(`${f.url}/img/${tok(i)}`)).arrayBuffer();
    assert.equal(_imageStats().cached, _limits.MAX_CACHED);
    await (await fetch(`${f.url}/img/${tok(0)}`)).arrayBuffer(); // touch 0: now 1 is the oldest
    await (await fetch(`${f.url}/img/${tok('new')}`)).arrayBuffer();
    assert.equal(_imageStats().cached, _limits.MAX_CACHED);
    await (await fetch(`${f.url}/img/${tok(0)}`)).arrayBuffer();
    assert.equal(hits.get('/0.png'), 1, 'recently used entry kept');
    await (await fetch(`${f.url}/img/${tok(1)}`)).arrayBuffer();
    assert.equal(hits.get('/1.png'), 2, 'least recently used entry evicted');
  } finally { up.close(); f.close(); }
});

test('cache evicts by total bytes and rejects oversize images', async () => {
  _resetImages();
  _setImageLog(() => {});
  const big = Buffer.alloc(_limits.MAX_IMAGE_BYTES - 1024);
  const hits = new Map();
  const up = await serve((req, res) => {
    hits.set(req.url, (hits.get(req.url) || 0) + 1);
    res.setHeader('content-type', 'image/png');
    res.end(req.url === '/huge.png' ? Buffer.alloc(_limits.MAX_IMAGE_BYTES + 1) : big);
  });
  const f = await front();
  try {
    const tok = (i) => registerImage(`${up.url}/${i}.png`);
    const n = Math.ceil(_limits.MAX_CACHE_BYTES / big.length);
    for (let i = 0; i < n; i++) await (await fetch(`${f.url}/img/${tok(i)}`)).arrayBuffer();
    const s = _imageStats();
    assert.ok(s.bytes <= _limits.MAX_CACHE_BYTES);
    assert.equal(s.cached, n - 1);
    await (await fetch(`${f.url}/img/${tok(0)}`)).arrayBuffer();
    assert.equal(hits.get('/0.png'), 2, 'oldest entry was evicted');
    const r = await fetch(`${f.url}/img/${tok('huge')}`);
    assert.equal(r.status, 404);
    assert.ok(_imageStats().bytes <= _limits.MAX_CACHE_BYTES);
  } finally { up.close(); f.close(); _setImageLog(() => {}); }
});

test('upstream failures are logged once per image, without url or headers', async () => {
  _resetImages();
  const logs = [];
  _setImageLog((m) => logs.push(m));
  const up = await serve((req, res) => { res.statusCode = 401; res.end('x'); });
  const f = await front();
  try {
    const token = registerImage(`${up.url}/secret-path.png?apikey=s3cret`, { headers: { 'X-Api-Key': 'hunter2' } });
    assert.equal((await fetch(`${f.url}/img/${token}`)).status, 404);
    assert.equal((await fetch(`${f.url}/img/${token}`)).status, 404);
    assert.equal(logs.length, 1);
    assert.doesNotMatch(logs[0], /secret-path|s3cret|hunter2|127\.0\.0\.1/);
    assert.match(logs[0], /Access denied/);
  } finally { up.close(); f.close(); }
});
