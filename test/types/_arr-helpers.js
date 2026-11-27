import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fakeHttp } from '../helpers/fake-http.js';

export const fx = (dir, name) => JSON.parse(readFileSync(new URL(`../fixtures/${dir}/${name}.json`, import.meta.url), 'utf8'));

export function arrRoutes(dir, api) {
  return {
    [`GET /${api}/calendar`]: { data: fx(dir, 'calendar') },
    [`GET /${api}/queue`]: { data: fx(dir, 'queue') },
    [`GET /${api}/queue/status`]: { data: fx(dir, 'queue-status') },
    [`GET /${api}/wanted/missing`]: { data: fx(dir, 'missing') },
    [`GET /${api}/diskspace`]: { data: fx(dir, 'diskspace') },
    [`GET /${api}/health`]: { data: fx(dir, 'health') },
  };
}

export function ctxFor(type, view, routes, extra = {}) {
  const http = fakeHttp(routes);
  const images = [];
  const ctx = {
    view, size: 'large', config: { url: 'http://host:1234/base' }, secrets: { apiKey: 'KEY123' }, options: {}, http,
    image: (url, opts) => { images.push({ url, opts }); return `tok${images.length}`; },
    settings: { units: 'metric' }, ...extra,
  };
  return { ctx, http, images, run: () => type.fetch(ctx) };
}

/** Shared assertions for the three *arr types. `exp` holds the per-service expectations. */
export function arrSuite(type, dir, api, exp) {
  const base = `/base/${api}`;
  const routesFor = () => {
    const r = arrRoutes(dir, api);
    return Object.fromEntries(Object.entries(r).map(([k, v]) => [k.replace(`/${api}/`, `${base}/`), v]));
  };

  test(`${dir}: metadata`, () => {
    assert.equal(type.id, dir);
    assert.deepEqual(Object.keys(type.views), ['upcoming', 'queue', 'overview']);
    assert.ok(type.fields.find((f) => f.key === 'apiKey' && f.type === 'secret' && /API Key/.test(f.help)));
    for (const v of Object.keys(type.views)) for (const s of type.sizes) assert.ok(type.demo(v, s), `demo ${v}`);
  });

  test(`${dir}: upcoming`, async () => {
    const { run, http, images } = ctxFor(type, 'upcoming', routesFor());
    const { data, badge } = await run();
    assert.equal(badge, 3);
    assert.equal(data.items.length, exp.count);
    assert.equal(data.items[0].title, exp.first.title);
    assert.equal(data.items[0].subtitle, exp.first.subtitle);
    assert.equal(data.items[0].image, 'tok1');
    assert.equal(images[0].url, `http://host:1234${base}/${exp.imagePath}`);
    assert.deepEqual(images[0].opts.headers, { 'X-Api-Key': 'KEY123' });
    const cal = http.calls.find((c) => c.url.includes('/calendar'));
    assert.match(cal.query.start, /^\d{4}-\d{2}-\d{2}$/);
    assert.deepEqual(cal.auth, { type: 'header', name: 'X-Api-Key', value: 'KEY123' });
    assert.ok(cal.url.startsWith(`http://host:1234${base}/calendar`));
  });

  test(`${dir}: queue`, async () => {
    const { data, badge } = await ctxFor(type, 'queue', routesFor()).run();
    assert.equal(badge, exp.queueTotal);
    assert.equal(data.total, exp.queueTotal);
    const a = data.items[0];
    assert.equal(a.title, exp.queueFirst.title);
    assert.equal(a.subtitle, exp.queueFirst.subtitle);
    assert.equal(a.state, 'ok');
    assert.ok(Math.abs(a.progress - exp.queueFirst.progress) < 1e-9);
    assert.equal(a.timeleft, exp.queueFirst.timeleft);
    if (exp.queueSecondState) assert.equal(data.items[1].state, exp.queueSecondState);
  });

  test(`${dir}: overview`, async () => {
    const { data, badge } = await ctxFor(type, 'overview', routesFor()).run();
    assert.equal(badge, 3);
    assert.equal(data.missing, exp.missing);
    assert.equal(data.queued, 3);
    assert.equal(data.problems, 1);
    assert.equal(data.issues, 1);
    assert.equal(data.disks.length, 2); // the duplicate volume is collapsed
    assert.deepEqual(data.disks[1], { label: 'Downloads', free: 210e9, total: 1e12 });
  });

  test(`${dir}: overview tolerates optional endpoints failing`, async () => {
    const routes = routesFor();
    delete routes[`GET ${base}/diskspace`];
    delete routes[`GET ${base}/health`];
    delete routes[`GET ${base}/queue/status`];
    const { data } = await ctxFor(type, 'overview', routes).run();
    assert.equal(data.disks.length, 0);
    assert.equal(data.queued, null);
  });

  test(`${dir}: queue empty`, async () => {
    const routes = routesFor();
    routes[`GET ${base}/queue`] = { data: { totalRecords: 0, records: [] } };
    const { data, badge } = await ctxFor(type, 'queue', routes).run();
    assert.deepEqual(data, { total: 0, items: [] });
    assert.equal(badge, 0);
  });

  test(`${dir}: unexpected data uses a fixed message`, async () => {
    const routes = routesFor();
    routes[`GET ${base}/calendar`] = { data: { oops: 'KEY123' } };
    await assert.rejects(ctxFor(type, 'upcoming', routes).run(), (e) => e.message === `${type.name} returned unexpected data`);
  });

  test(`${dir}: 401 says access denied`, async () => {
    const denied = { [`GET ${base}/calendar`]: { status: 401 }, [`GET ${base}/queue`]: { status: 401 }, [`GET ${base}/wanted/missing`]: { status: 401 } };
    for (const v of ['upcoming', 'queue', 'overview']) {
      await assert.rejects(ctxFor(type, v, denied).run(), /Access denied/);
    }
  });
}
