// Live updates: the hub tells connected pages what changed, and only that.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { LiveHub } from '../../lib/live.js';

function fakeClient() {
  const req = new EventEmitter();
  const res = new EventEmitter();
  res.out = '';
  res.writeHead = (status, headers) => { res.status = status; res.headers = headers; };
  res.write = (s) => { res.out += s; return true; };
  res.end = () => { res.ended = true; };
  res.events = () => [...res.out.matchAll(/^event: (\w+)\ndata: (.*)$/gm)].map((m) => [m[1], m[2]]);
  return { req, res };
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

test('streams dashboard and widget changes, and system numbers', async () => {
  let apps = 'a', widgets = 'w', touched = 0;
  const hub = new LiveHub({ snapshot: { dashboard: () => apps, widgets: () => widgets }, stats: async () => ({ cpu: 0.5 }), touch: () => touched++, every: 20, statsEvery: 40 });
  const { req, res } = fakeClient();
  assert.equal(hub.handle(req, res, { 'X-Frame-Options': 'DENY' }), true);
  assert.equal(res.status, 200);
  assert.match(res.headers['Content-Type'], /text\/event-stream/);
  assert.equal(res.headers['X-Frame-Options'], 'DENY');
  await wait(10);
  assert.deepEqual(res.events(), [['system', '{"cpu":0.5}']], 'a new page gets the numbers at once, and nothing to reload');
  await wait(50);
  assert.equal(res.events().filter(([e]) => e !== 'system').length, 0, 'nothing changed, nothing sent');
  apps = 'b';
  await wait(40);
  assert.deepEqual(res.events().filter(([e]) => e !== 'system'), [['dashboard', '{}']]);
  widgets = 'x';
  await wait(40);
  assert.deepEqual(res.events().filter(([e]) => e !== 'system').map(([e]) => e), ['dashboard', 'widgets']);
  assert.ok(res.events().filter(([e]) => e === 'system').length >= 2, 'system numbers keep coming');
  assert.ok(touched > 2, 'being connected keeps checks running');
  req.emit('close');
  assert.equal(hub.size, 0);
  const after = res.out.length;
  apps = 'c';
  await wait(60);
  assert.equal(res.out.length, after, 'a closed page hears nothing, and the hub stops looking');
});

test('no system numbers when server info is off; a cap on connections', async () => {
  const hub = new LiveHub({ snapshot: { dashboard: () => '', widgets: () => '' }, stats: async () => null, every: 1000 });
  const clients = [];
  for (let i = 0; i < 100; i++) { const c = fakeClient(); clients.push(c); assert.equal(hub.handle(c.req, c.res), true); }
  const extra = fakeClient();
  assert.equal(hub.handle(extra.req, extra.res), false);
  await wait(10);
  assert.deepEqual(clients[0].res.events(), []);
  hub.close();
  assert.ok(clients.every((c) => c.res.ended));
});

test('nudge tells every page straight away', () => {
  const hub = new LiveHub({ snapshot: { dashboard: () => '', widgets: () => '' }, every: 1000 });
  const a = fakeClient(), b = fakeClient();
  hub.handle(a.req, a.res); hub.handle(b.req, b.res);
  hub.nudge('widgets');
  assert.deepEqual(a.res.events(), [['widgets', '{}']]);
  assert.deepEqual(b.res.events(), [['widgets', '{}']]);
  hub.close();
});
