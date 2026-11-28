import { test } from 'node:test';
import assert from 'node:assert/strict';
import { WidgetEngine } from '../../lib/widgets/engine.js';
import { WidgetError } from '../../lib/widgets/http.js';

const flush = () => new Promise((r) => setImmediate(r));
const meta = (id, extra) => ({ id, name: id, category: 'Other', icon: id, description: '', fields: [], views: { main: 'Main' }, sizes: ['small'], ...extra });
const w = (id, type, extra) => ({ id, type, view: 'main', title: id, size: 'small', order: 0, interval: 10, verifyTls: true, config: {}, secrets: {}, options: {}, badgeApp: '', ...extra });

function setup({ types, widgets, demo = false }) {
  const clock = { t: 1_000_000 };
  const logs = [];
  const engine = new WidgetEngine({
    registry: new Map(types.map((t) => [t.id, t])),
    getWidgets: () => widgets,
    getSettings: () => ({ units: 'metric' }),
    services: { truenas: () => null, system: () => ({ hostname: 'h' }) },
    demo,
    now: () => clock.t,
    log: (...a) => logs.push(a.join(' ')),
  });
  return { engine, clock, logs };
}

test('results() never waits on a fetch', async () => {
  let hangCalls = 0;
  let n = 0;
  const { engine, clock } = setup({
    types: [
      meta('hang', { fetch: () => { hangCalls++; return new Promise(() => {}); } }),
      meta('ok', { fetch: async () => ({ data: { n: n++ }, badge: 3 }) }),
    ],
    widgets: [w('w1', 'hang'), w('w2', 'ok')],
  });
  engine.touch();
  const r = engine.results();
  assert.ok(r instanceof Map);
  assert.deepEqual(r.get('w1'), { data: null, badge: null, error: null, stale: false, updatedAt: null });
  await flush();
  const r2 = engine.results();
  assert.deepEqual(r2.get('w2'), { data: { n: 0 }, badge: 3, error: null, stale: false, updatedAt: 1_000_000 });
  assert.equal(r2.get('w1').data, null);
  // the hanging widget gets no second run while the first is in flight; the other keeps updating
  clock.t += 10_000;
  engine.tick();
  await flush();
  assert.equal(hangCalls, 1);
  assert.deepEqual(engine.results().get('w2').data, { n: 1 });
});

test('a run that never settles times out', async () => {
  const engine = new WidgetEngine({
    registry: new Map([['hang', meta('hang', { fetch: () => new Promise(() => {}) })]]),
    getWidgets: () => [], getSettings: () => ({}), services: {}, runTimeout: 20,
  });
  // The engine unref()s its timeout timer, so keep the event loop alive until it fires.
  const keepAlive = setInterval(() => {}, 1000);
  try {
    await assert.rejects(engine.runOnce(w('w1', 'hang')), (e) => e instanceof WidgetError && /Timed out/.test(e.message));
  } finally { clearInterval(keepAlive); }
});

test('keeps last data on error and marks stale', async () => {
  let mode = 'ok';
  const { engine, clock, logs } = setup({
    types: [meta('flaky', {
      fetch: async ({ secrets }) => {
        if (mode === 'widget') throw new WidgetError(`Access denied for ${secrets.apiKey}`);
        if (mode === 'crash') throw new TypeError(`cannot read ${secrets.apiKey}`);
        return { data: { v: 1 } };
      },
    })],
    widgets: [w('w1', 'flaky', { secrets: { apiKey: 'SECRET123' }, config: { url: 'http://CONFIGVALUE' } })],
  });
  engine.touch();
  await flush();
  assert.deepEqual(engine.results().get('w1').data, { v: 1 });

  mode = 'widget';
  clock.t += 10_000;
  engine.tick();
  await flush();
  let r = engine.results().get('w1');
  assert.deepEqual(r.data, { v: 1 });
  assert.equal(r.error, 'Access denied for •••');
  assert.equal(r.stale, false);
  assert.equal(r.updatedAt, 1_000_000);

  clock.t += 21_000; // 31 s since the last good data > 3 × 10 s
  r = engine.results().get('w1');
  assert.equal(r.stale, true);
  assert.deepEqual(r.data, { v: 1 });

  mode = 'crash';
  engine.tick();
  await flush();
  assert.equal(engine.results().get('w1').error, 'Widget failed: unexpected error');
  assert.ok(logs.length >= 1);
  for (const line of logs) {
    assert.ok(line.includes('w1') && line.includes('flaky'), line);
    assert.ok(!line.includes('SECRET123') && !line.includes('CONFIGVALUE'), line);
  }

  mode = 'ok';
  clock.t += 10_000;
  engine.tick();
  await flush();
  r = engine.results().get('w1');
  assert.equal(r.error, null);
  assert.equal(r.stale, false);
});

test('polls only after touch', async () => {
  let calls = 0;
  const { engine, clock } = setup({
    types: [meta('ok', { fetch: async () => ({ data: ++calls }) })],
    widgets: [w('w1', 'ok')],
  });
  engine.tick();
  await flush();
  assert.equal(calls, 0);
  engine.touch();
  await flush();
  assert.equal(calls, 1);
  clock.t += 5_000;
  engine.tick();
  await flush();
  assert.equal(calls, 1); // not due yet
  clock.t += 5_000;
  engine.tick();
  await flush();
  assert.equal(calls, 2);
  clock.t += 6 * 60_000; // nobody looked for 6 minutes
  engine.tick();
  await flush();
  assert.equal(calls, 2);
  engine.touch(); // first look after idle runs right away
  await flush();
  assert.equal(calls, 3);
});

test('sanitises output', async () => {
  const { engine } = setup({
    types: [meta('dirty', { fetch: async () => ({ data: { s: 'x'.repeat(1000), f: () => 1, n: NaN, list: Array(80).fill(1) }, badge: { no: 1 } }) })],
    widgets: [w('w1', 'dirty')],
  });
  const out = await engine.runOnce(w('w1', 'dirty'));
  assert.equal(out.data.s.length, 500);
  assert.equal('f' in out.data, false);
  assert.equal(out.data.n, null);
  assert.equal(out.data.list.length, 50);
  assert.equal(out.badge, null);
  engine.touch();
  await flush();
  assert.equal(engine.results().get('w1').data.s.length, 500);
});

test('ctx and per-widget http', async () => {
  const seen = [];
  const widgets = [w('w1', 'spy', { verifyTls: false, config: { url: 'http://a' }, options: { days: 3 } })];
  const { engine, clock } = setup({ types: [meta('spy', { fetch: async (ctx) => { seen.push(ctx); return { data: 1 }; } })], widgets });
  engine.touch();
  await flush();
  const ctx = seen[0];
  assert.deepEqual(Object.keys(ctx).sort(), ['config', 'http', 'image', 'options', 'secrets', 'services', 'settings', 'size', 'view', 'widgetId']);
  assert.equal(ctx.view, 'main');
  assert.deepEqual(ctx.options, { days: 3 });
  assert.deepEqual(ctx.settings, { units: 'metric' });
  assert.equal(ctx.services.system().hostname, 'h');
  assert.equal(typeof ctx.http.get, 'function');
  assert.match(ctx.image('http://a/p.png'), /^[A-Za-z0-9_-]+$/);
  assert.equal(ctx.image('javascript:x'), null);
  ctx.config.url = 'mutated';
  assert.equal(widgets[0].config.url, 'http://a'); // types get copies
  clock.t += 10_000;
  engine.tick();
  await flush();
  assert.equal(seen[1].http, seen[0].http); // cookie jar reused
  widgets[0] = { ...widgets[0], config: { url: 'http://b' } };
  clock.t += 10_000;
  engine.tick();
  await flush();
  assert.notEqual(seen[2].http, seen[0].http); // new config -> new client
  await engine.runOnce(widgets[0]);
  assert.notEqual(seen[3].http, seen[2].http); // test runs use a fresh client
});

test('unknown types and removed widgets are ignored', async () => {
  const widgets = [w('w1', 'gone'), w('w2', 'ok')];
  const { engine } = setup({ types: [meta('ok', { fetch: async () => ({ data: 1 }) })], widgets });
  engine.touch();
  await flush();
  assert.deepEqual([...engine.results().keys()], ['w2']);
  await assert.rejects(engine.runOnce(w('x', 'gone')), WidgetError);
  widgets.pop();
  assert.equal(engine.results().size, 0);
});

test('demo widgets come from type.demo', async () => {
  const { engine } = setup({
    types: [
      meta('withdemo', { views: { a: 'A', b: 'B' }, sizes: ['medium', 'small'], fetch: async () => { throw new Error('no'); }, demo: (view, size) => ({ view, size }) }),
      meta('nodemo', { fetch: async () => ({ data: 1 }) }),
    ],
    widgets: [],
    demo: true,
  });
  const list = engine.widgets();
  assert.equal(list.length, 1);
  assert.equal(list[0].type, 'withdemo');
  assert.equal(list[0].view, 'a');
  assert.equal(list[0].size, 'medium');
  engine.touch();
  await flush();
  assert.deepEqual(engine.results().get(list[0].id).data, { view: 'a', size: 'medium' });
});

test('redact also covers secrets nested in list secrets', async () => {
  const { WidgetEngine } = await import('../../lib/widgets/engine.js');
  const { WidgetError } = await import('../../lib/widgets/http.js');
  const type = { id: 'nest', name: 'N', category: 'Other', icon: 'n', description: '', fields: [], views: { main: 'M' }, sizes: ['small'],
    fetch: async ({ secrets }) => { throw new WidgetError(`bad header ${secrets.headers['X-Key']}`); } };
  const widget = { id: 'n1', type: 'nest', view: 'main', title: 'n', size: 'small', order: 0, interval: 10, verifyTls: true, config: {}, options: {}, secrets: { headers: { 'X-Key': 'HDRSECRET99' } }, badgeApp: '' };
  const engine = new WidgetEngine({ registry: new Map([['nest', type]]), getWidgets: () => [widget], getSettings: () => ({ units: 'metric' }), services: {}, demo: false, log: () => {} });
  await assert.rejects(() => engine.runOnce(widget), (e) => !e.message.includes('HDRSECRET99') && e.message.includes('•••'));
});

test('engine enforces the type minInterval and falls back to the type default for a bad stored interval', async () => {
  let a = 0, b = 0;
  const { engine, clock } = setup({
    types: [
      meta('slow', { minInterval: 900, interval: 900, fetch: async () => ({ data: { n: a++ } }) }),
      meta('dflt', { interval: 60, fetch: async () => ({ data: { n: b++ } }) }),
    ],
    widgets: [w('s', 'slow', { interval: 10 }), w('d', 'dflt', { interval: 'junk' })],
  });
  engine.touch();
  await flush();
  assert.deepEqual([a, b], [1, 1]);
  clock.t += 30_000;
  engine.tick(); await flush();
  assert.deepEqual([a, b], [1, 1], 'neither runs every 10s');
  clock.t += 30_000;
  engine.tick(); await flush();
  assert.deepEqual([a, b], [1, 2], 'bad interval uses the type default of 60s');
  clock.t += 840_000;
  engine.touch(); // the dashboard is still being looked at
  engine.tick(); await flush();
  assert.equal(a, 2, 'slow type runs after 900s');
  assert.equal(engine.results().get('s').stale, false);
});
