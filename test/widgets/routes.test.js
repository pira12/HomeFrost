import { test } from 'node:test';
import assert from 'node:assert/strict';
import { widgetRoutes } from '../../lib/widgets/routes.js';

function setup({ showWidgets, widgets }) {
  let touches = 0;
  const state = { settings: { showWidgets }, widgets };
  const engine = {
    touch: () => { touches++; },
    widgets: () => state.widgets,
    results: () => new Map(state.widgets.map((w) => [w.id, { data: null, badge: 2, error: null, stale: false, updatedAt: null }])),
  };
  let sent;
  const handle = widgetRoutes({
    getState: () => state, persist: () => {}, engine,
    registry: { getType: () => ({ icon: 'x' }), catalog: () => [] },
    authed: () => true, send: (res, status, body) => { sent = body; }, fail: () => {}, readJson: async () => ({}),
  });
  const get = async () => { await handle({ method: 'GET' }, {}, new URL('http://h/api/widgets')); return sent; };
  return { get, touches: () => touches };
}

const w = (id, badgeApp = '') => ({ id, type: 't', view: 'v', title: id, size: 'small', order: 0, badgeApp });

test('hidden widgets with no badge app: the dashboard does not start polling', async () => {
  const s = setup({ showWidgets: false, widgets: [w('a'), w('b')] });
  assert.deepEqual(await s.get(), { widgets: [], badges: {} });
  assert.equal(s.touches(), 0);
});

test('hidden widgets still poll when one feeds an app badge', async () => {
  const s = setup({ showWidgets: false, widgets: [w('a'), w('b', 'app1')] });
  assert.deepEqual(await s.get(), { widgets: [], badges: { app1: 2 } });
  assert.equal(s.touches(), 1);
});

test('shown widgets poll', async () => {
  const s = setup({ showWidgets: true, widgets: [w('a')] });
  assert.equal((await s.get()).widgets.length, 1);
  assert.equal(s.touches(), 1);
});
