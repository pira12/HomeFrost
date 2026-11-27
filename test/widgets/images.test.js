import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { registerImage, handleWidgetImage } from '../../lib/widgets/images.js';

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
