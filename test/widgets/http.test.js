import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { WidgetError, joinUrl, createHttp, describeError, _requestOptions } from '../../lib/widgets/http.js';
import { fakeHttp } from '../helpers/fake-http.js';

function serve(handler) {
  return new Promise((resolve) => {
    const server = http.createServer(handler);
    server.listen(0, '127.0.0.1', () => resolve({
      url: `http://127.0.0.1:${server.address().port}`,
      close: () => { server.closeAllConnections(); server.close(); },
    }));
  });
}

test('joinUrl keeps base subpath', () => {
  assert.equal(joinUrl('http://nas/sonarr/', '/api/v3/queue', { page: 1, x: undefined }), 'http://nas/sonarr/api/v3/queue?page=1');
  assert.equal(joinUrl('http://nas:8989', 'api'), 'http://nas:8989/api');
});

test('parses json and sends auth', async () => {
  const s = await serve((req, res) => { res.setHeader('content-type', 'application/json'); res.end(JSON.stringify({ h: req.headers, u: req.url })); });
  try {
    const h = createHttp();
    const a = await h.get(`${s.url}/x`, { auth: { type: 'bearer', token: 't' } });
    assert.equal(a.status, 200);
    assert.equal(a.data.h.authorization, 'Bearer t');
    const b = await h.get(`${s.url}/x`, { auth: { type: 'query', name: 'apikey', value: 'k' } });
    assert.match(b.data.u, /\?apikey=k$/);
    const c = await h.get(`${s.url}/x`, { auth: { type: 'basic', user: 'u', pass: 'p' } });
    assert.equal(c.data.h.authorization, 'Basic ' + Buffer.from('u:p').toString('base64'));
    const d = await h.get(`${s.url}/x`, { auth: { type: 'header', name: 'X-Api-Key', value: 'v' } });
    assert.equal(d.data.h['x-api-key'], 'v');
  } finally { s.close(); }
});

test('post encodes json, string and form bodies', async () => {
  const s = await serve((req, res) => {
    let b = ''; req.on('data', (c) => { b += c; });
    req.on('end', () => res.end(JSON.stringify({ ct: req.headers['content-type'], b, m: req.method })));
  });
  try {
    const h = createHttp();
    const j = await h.post(`${s.url}/`, { a: 1 });
    assert.deepEqual([j.data.m, j.data.ct, j.data.b], ['POST', 'application/json', '{"a":1}']);
    const f = await h.post(`${s.url}/`, new URLSearchParams({ u: 'a b' }));
    assert.equal(f.data.ct, 'application/x-www-form-urlencoded');
    assert.equal(f.data.b, 'u=a+b');
    const t = await h.post(`${s.url}/`, 'raw');
    assert.equal(t.data.b, 'raw');
  } finally { s.close(); }
});

test('supports text/buffer, okStatus and invalid json', async () => {
  const s = await serve((req, res) => { res.statusCode = req.url === '/418' ? 418 : 200; res.end('hello'); });
  try {
    const h = createHttp();
    assert.equal((await h.get(`${s.url}/`, { as: 'text' })).data, 'hello');
    assert.equal((await h.get(`${s.url}/`, { as: 'buffer' })).data.toString(), 'hello');
    assert.equal((await h.get(`${s.url}/418`, { as: 'text', okStatus: [418] })).status, 418);
    await assert.rejects(h.get(`${s.url}/`), { message: 'The service did not return valid JSON' });
  } finally { s.close(); }
});

test('maps status errors', async () => {
  const s = await serve((req, res) => { res.statusCode = Number(req.url.slice(1)); res.end('{}'); });
  try {
    const h = createHttp();
    await assert.rejects(h.get(`${s.url}/401`), (e) => e instanceof WidgetError && e.status === 401 && e.message === 'Access denied (HTTP 401): check the API key or password');
    await assert.rejects(h.get(`${s.url}/404`), { message: 'Not found (HTTP 404): check the URL' });
    await assert.rejects(h.get(`${s.url}/500`), (e) => e.status === 500 && e.message === 'The service returned HTTP 500');
  } finally { s.close(); }
});

test('enforces maxBytes and timeout', async () => {
  const s = await serve((req, res) => { if (req.url === '/big') res.end(Buffer.alloc(3 * 1024 * 1024, 'a')); });
  try {
    await assert.rejects(createHttp().get(`${s.url}/big`, { as: 'buffer' }), { message: 'Response too large' });
    await assert.rejects(createHttp({ timeout: 200 }).get(`${s.url}/hang`), /Timed out/);
    await assert.rejects(createHttp().get(`${s.url}/hang`, { timeout: 100 }), /Timed out/);
  } finally { s.close(); }
});

test('maps connection refused', async () => {
  const s = await serve(() => {});
  const url = s.url; s.close();
  await new Promise((r) => setTimeout(r, 50));
  await assert.rejects(createHttp().get(`${url}/`), { message: 'Connection refused: is the service running and the URL right?' });
});

test('keeps cookies per client', async () => {
  const s = await serve((req, res) => {
    if (req.url === '/login') res.setHeader('set-cookie', ['SID=1; Path=/; HttpOnly']);
    res.end(JSON.stringify({ cookie: req.headers.cookie || null }));
  });
  try {
    const h = createHttp();
    await h.get(`${s.url}/login`);
    assert.equal((await h.get(`${s.url}/me`)).data.cookie, 'SID=1');
    assert.equal((await createHttp().get(`${s.url}/me`)).data.cookie, null);
  } finally { s.close(); }
});

test('drops auth on cross-origin redirect, keeps on same origin', async () => {
  const b = await serve((req, res) => res.end(JSON.stringify({ a: req.headers.authorization || null, k: req.headers['x-api-key'] || null, c: req.headers.cookie || null })));
  const a = await serve((req, res) => {
    if (req.url === '/same') { res.statusCode = 302; res.setHeader('location', '/echo'); return res.end(); }
    if (req.url === '/echo') return res.end(JSON.stringify({ a: req.headers.authorization || null }));
    res.statusCode = 302; res.setHeader('location', `${b.url}/x`); res.setHeader('set-cookie', 'S=1'); res.end();
  });
  try {
    const h = createHttp();
    const r = await h.get(`${a.url}/go`, { auth: { type: 'bearer', token: 't' }, headers: { 'X-Api-Key': 'k' } });
    assert.deepEqual(r.data, { a: null, k: null, c: null });
    const s = await h.get(`${a.url}/same`, { auth: { type: 'bearer', token: 't' } });
    assert.equal(s.data.a, 'Bearer t');
  } finally { a.close(); b.close(); }
});

test('limits redirects to 3 and http(s) only', async () => {
  const s = await serve((req, res) => { res.statusCode = 302; res.setHeader('location', req.url === '/ftp' ? 'ftp://x/y' : '/loop'); res.end(); });
  try {
    await assert.rejects(createHttp().get(`${s.url}/loop`), /redirect/i);
    await assert.rejects(createHttp().get(`${s.url}/ftp`), /redirect/i);
    await assert.rejects(createHttp().get('ftp://x/y'), WidgetError);
  } finally { s.close(); }
});

test('maps TLS errors', () => {
  for (const code of ['DEPTH_ZERO_SELF_SIGNED_CERT', 'SELF_SIGNED_CERT_IN_CHAIN', 'UNABLE_TO_VERIFY_LEAF_SIGNATURE', 'CERT_HAS_EXPIRED', 'ERR_TLS_CERT_ALTNAME_INVALID', 'UNABLE_TO_GET_ISSUER_CERT_LOCALLY', 'CERT_NOT_YET_VALID']) {
    assert.match(describeError({ code }).message, /Verify certificate/);
  }
  assert.equal(describeError({ code: 'ENOTFOUND' }).message, 'Host not found: check the URL');
  assert.equal(describeError({ code: 'EAI_AGAIN' }).message, 'Host not found: check the URL');
});

test('verifyTls is per client', () => {
  const before = process.env.NODE_TLS_REJECT_UNAUTHORIZED;
  const cfgOff = { verifyTls: false, timeout: 8000, maxBytes: 1 };
  const cfgOn = { verifyTls: true, timeout: 8000, maxBytes: 1 };
  assert.equal(_requestOptions('https://h/p', {}, cfgOff).rejectUnauthorized, false);
  assert.equal(_requestOptions('https://h/p', {}, cfgOn).rejectUnauthorized, true);
  assert.equal(process.env.NODE_TLS_REJECT_UNAUTHORIZED, before);
  assert.equal(process.env.NODE_TLS_REJECT_UNAUTHORIZED, undefined);
});

test('fakeHttp records calls and 404s unknown routes', async () => {
  const h = fakeHttp({
    'GET /api/a': { data: { ok: 1 } },
    'POST /api/b': (req) => ({ data: { got: req.body } }),
    'GET /api/err': { status: 500, data: {} },
  });
  assert.deepEqual((await h.get('http://x/api/a?q=1')).data, { ok: 1 });
  assert.deepEqual((await h.post('http://y/api/b', { z: 1 })).data, { got: { z: 1 } });
  await assert.rejects(h.get('http://x/nope'), (e) => e instanceof WidgetError && e.status === 404 && e.message === 'Not found (HTTP 404): check the URL');
  await assert.rejects(h.get('http://x/api/err'), { message: 'The service returned HTTP 500' });
  assert.equal(h.calls.length, 4);
  assert.equal(h.calls[0].method, 'GET');
  assert.equal(h.calls[0].url, 'http://x/api/a?q=1');
});

test('invalid header characters give a friendly error', async () => {
  const s = await serve((req, res) => res.end('{}'));
  try {
    await assert.rejects(createHttp().get(`${s.url}/`, { auth: { type: 'bearer', token: 'abc\n' } }),
      (e) => e instanceof WidgetError && e.message === 'Invalid characters in a header or credential');
  } finally { s.close(); }
});

test('refuses cross-origin 307 redirect of a POST without forwarding the body', async () => {
  let seen = 0;
  const b = await serve((req, res) => { seen++; res.end('{}'); });
  const a = await serve((req, res) => { res.statusCode = 307; res.setHeader('location', `${b.url}/x`); res.end(); });
  try {
    await assert.rejects(createHttp().post(`${a.url}/login`, new URLSearchParams({ p: 'secret' })),
      { message: 'The service redirected to another address; check the URL' });
    assert.equal(seen, 0);
  } finally { a.close(); b.close(); }
});

test('missing credentials are rejected before sending', async () => {
  const h = createHttp();
  const msg = 'Missing credentials: add the API key or password in the widget settings';
  for (const auth of [{ type: 'bearer', token: '' }, { type: 'bearer' }, { type: 'basic', pass: 'p' }, { type: 'header', name: 'X', value: undefined }, { type: 'query', name: 'k' }]) {
    await assert.rejects(h.get('http://127.0.0.1:1/', { auth }), { message: msg });
  }
});

test('fakeHttp records auth and query', async () => {
  const h = fakeHttp({ 'GET /a': { data: 1 } });
  await h.get('http://x/a?k=v', { auth: { type: 'bearer', token: 't' } });
  assert.deepEqual(h.calls[0].auth, { type: 'bearer', token: 't' });
  assert.deepEqual(h.calls[0].query, { k: 'v' });
});

test('sameOriginRedirects refuses to follow to another origin and keeps custom headers home', async () => {
  const seen = [];
  const other = await serve((req, res) => { seen.push(req.headers); res.end('{}'); });
  const first = await serve((req, res) => {
    if (req.url === '/same') { res.setHeader('content-type', 'application/json'); res.end(JSON.stringify({ x: req.headers['x-secret'] })); return; }
    if (req.url === '/hop') { res.statusCode = 302; res.setHeader('location', '/same'); res.end(); return; }
    res.statusCode = 302; res.setHeader('location', `${other.url}/steal`); res.end();
  });
  try {
    const h = createHttp();
    await assert.rejects(() => h.get(`${first.url}/away`, { headers: { 'X-Secret': 'topsecret' }, sameOriginRedirects: true }),
      (e) => e instanceof WidgetError && /redirected to another address/.test(e.message) && !e.message.includes('topsecret'));
    assert.equal(seen.length, 0, 'the other origin was never contacted');
    // same-origin redirects still work
    assert.equal((await h.get(`${first.url}/hop`, { headers: { 'X-Secret': 'v' }, sameOriginRedirects: true })).data.x, 'v');
    // default behaviour unchanged: cross-origin GET redirects are followed, custom x-secret is forwarded (hence the option)
    await h.get(`${first.url}/away`, { headers: { 'X-Secret': 'v' } });
    assert.equal(seen.length, 1);
  } finally { first.close(); other.close(); }
});

test('cross-origin redirect drops token, session and auth style headers, keeps others', async () => {
  let seen;
  const b = await serve((req, res) => { seen = req.headers; res.end('{}'); });
  const a = await serve((req, res) => { res.statusCode = 302; res.setHeader('location', `${b.url}/x`); res.end(); });
  try {
    await createHttp().get(`${a.url}/go`, { headers: {
      'X-Plex-Token': 'p', 'X-Emby-Token': 'e', 'X-FTL-SID': 's', 'X-Session-Id': 'si', 'X-Auth-User': 'au', 'X-Other': 'o',
    } });
    for (const h of ['x-plex-token', 'x-emby-token', 'x-ftl-sid', 'x-session-id', 'x-auth-user']) assert.equal(seen[h], undefined, h);
    assert.equal(seen['x-other'], 'o');
  } finally { a.close(); b.close(); }
});

test('401 after a cross-origin redirect that dropped credentials says to use the new URL', async () => {
  const b = await serve((req, res) => { res.statusCode = req.headers.authorization ? 200 : 401; res.end('{}'); });
  const a = await serve((req, res) => { res.statusCode = 301; res.setHeader('location', `${b.url}/x`); res.end(); });
  try {
    await assert.rejects(createHttp().get(`${a.url}/go`, { auth: { type: 'bearer', token: 'secret-t' } }),
      (e) => e instanceof WidgetError && e.status === 401 && e.message === 'The service redirected to another address (for example http → https); use that URL');
    await assert.rejects(createHttp().get(`${a.url}/go`, { auth: { type: 'query', name: 'apikey', value: 'q' } }), /use that URL/);
    // nothing was dropped: a plain access-denied
    await assert.rejects(createHttp().get(`${a.url}/go`), /Access denied/);
  } finally { a.close(); b.close(); }
});
