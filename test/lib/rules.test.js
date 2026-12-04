// Rules: "tell me when" a widget's value crosses a line, sent through the alert channel.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { holds, readValue, cleanRule, storedRule, describeRule, RuleMonitor } from '../../lib/rules.js';
import { WidgetEngine } from '../../lib/widgets/engine.js';
import { createBackup, restoreBackup } from '../../lib/backup.js';
import { defaults } from '../../lib/store.js';

const rule = (o) => ({ id: 'r1', name: 'Queue is long', widgetId: 'w1', path: 'badge', op: '>', value: 10, forMinutes: 0, enabled: true, createdAt: 0, ...o });

test('comparing: numbers as numbers (also "1,204"), words without caring about capitals, nothing for the rest', () => {
  assert.equal(holds(rule(), 11), true);
  assert.equal(holds(rule(), '1,204'), true);
  assert.equal(holds(rule(), 10), false);
  assert.equal(holds(rule({ op: '<=' }), 10), true);
  assert.equal(holds(rule({ op: '==', value: 'Error' }), 'error'), true);
  assert.equal(holds(rule({ op: '!=', value: 'ok' }), 'OK'), false);
  assert.equal(holds(rule({ op: '==', value: false }), false), true);
  assert.equal(holds(rule({ op: '==', value: 'true' }), true), true);
  assert.equal(holds(rule(), 'many'), null, 'a word is not above a number');
  assert.equal(holds(rule({ op: '!=', value: 3 }), 'many'), true);
  assert.equal(holds(rule(), undefined), null);
  assert.equal(holds(rule(), { n: 1 }), null);
  assert.equal(readValue({ data: { disks: [{ used: 0.9 }] }, badge: 4 }, 'data.disks[0].used'), 0.9);
  assert.equal(readValue({ data: {}, badge: 4 }, 'badge'), 4);
  assert.equal(readValue({ data: {} }, 'data.__proto__'), undefined);
});

test('a proposed rule is checked against the widget and its data now', () => {
  const widgets = [{ id: 'w1', type: 'sonarr', title: 'Sonarr' }];
  const current = () => ({ data: { queued: 4, items: [1, 2], state: 'ok' }, badge: 4 });
  const ok = cleanRule({ widgetId: 'w1', path: 'data.queued', op: '>', value: 10, forMinutes: 15 }, { widgets, current, now: 5 });
  assert.equal(ok.name, 'Sonarr: data.queued above 10, for 15 minutes');
  assert.equal(ok.createdAt, 5);
  assert.equal(cleanRule({ widgetId: 'w1', path: 'data.items.length', op: '>=', value: 3, name: '  Lots  ' }, { widgets, current }).name, 'Lots');
  const bad = (a, re) => assert.throws(() => cleanRule({ widgetId: 'w1', path: 'badge', op: '>', value: 1, ...a }, { widgets, current }), re);
  bad({ widgetId: 'nope' }, /No widget/);
  bad({ path: '' }, /which value/);
  bad({ op: '=>' }, /must be one of/);
  bad({ value: null }, /number, a word/);
  bad({ forMinutes: 2000 }, /0 to 1440/);
  bad({ path: 'data.missing' }, /isn't a single value/);
  bad({ path: 'data.items' }, /isn't a single value/);
  bad({ path: 'data.state', op: '>', value: 3 }, /can't be compared/);
  // a widget without data yet: the path can't be checked, so it is taken as given
  assert.ok(cleanRule({ widgetId: 'w1', path: 'data.later', op: '>', value: 1 }, { widgets, current: () => null }));
});

test('saved rules are checked again when loaded or restored', () => {
  const ids = new Set(['w1']);
  assert.deepEqual(storedRule(rule({ forMinutes: 5000, extra: 1 }), ids), { ...rule(), forMinutes: 0 });
  assert.equal(storedRule(rule({ widgetId: 'gone' }), ids), null);
  assert.equal(storedRule(rule({ op: 'eval' }), ids), null);
  assert.equal(storedRule(rule({ id: '../x' }), ids), null);
  assert.equal(describeRule(rule({ op: '==', value: 'down', forMinutes: 1 }), 'Pi-hole'), 'Pi-hole: badge is "down", for 1 minute');
});

function monitor({ rules, value, cfg = { enabled: true, url: 'http://ntfy/x', recovery: true }, startedAt = 0 }) {
  let now = startedAt;
  const sent = [];
  const m = new RuleMonitor({
    getRules: () => rules, getResult: () => (value() === undefined ? null : { data: {}, badge: value() }), getConfig: () => cfg,
    widgetName: () => 'Sonarr', send: async (c, msg) => { sent.push(msg); }, now: () => now, log: { warn() {} },
  });
  return { m, sent, at: (t) => { now = t; } };
}

test('it fires once after holding for long enough, and says when it is back to normal', async () => {
  let v = 5;
  const { m, sent, at } = monitor({ rules: [rule({ forMinutes: 2, createdAt: 1 })], value: () => v });
  await m.check();
  v = 12; at(60_000); await m.check();
  assert.equal(sent.length, 0, 'not long enough yet');
  at(170_000); await m.check();
  assert.equal(sent.length, 0);
  at(181_000); await m.check();
  assert.deepEqual(sent.map((x) => [x.event, x.title, x.text]), [['rule', 'Queue is long', 'Sonarr: badge is 12 (above 10)']]);
  at(200_000); await m.check();
  assert.equal(sent.length, 1, 'only once while it holds');
  assert.equal(m.status(rule()).firing, true);
  v = 3; at(260_000); await m.check();
  assert.deepEqual(sent.at(-1), { event: 'rule-ok', title: 'Queue is long: back to normal', text: 'Sonarr: badge is 3 now', apps: [], at: 260_000 });
});

test('a rule already holding when HomeFrost starts is quiet; a new one tells at once; alerts off sends nothing', async () => {
  const old = monitor({ rules: [rule({ createdAt: 0 })], value: () => 50, startedAt: 1000 });
  await old.m.check();
  assert.equal(old.sent.length, 0);
  const fresh = monitor({ rules: [rule({ createdAt: 2000 })], value: () => 50, startedAt: 1000 });
  fresh.at(3000);
  await fresh.m.check();
  assert.equal(fresh.sent.length, 1);
  const off = monitor({ rules: [rule({ createdAt: 2000 })], value: () => 50, cfg: { enabled: false, url: '' } });
  await off.m.check();
  assert.equal(off.sent.length, 0);
  const disabled = monitor({ rules: [rule({ createdAt: 2000, enabled: false })], value: () => 50 });
  disabled.at(3000);
  await disabled.m.check();
  assert.equal(disabled.sent.length, 0);
  const noData = monitor({ rules: [rule({ createdAt: 2000 })], value: () => undefined });
  await noData.m.check();
  assert.equal(noData.sent.length, 0);
});

test('a watched widget keeps refreshing with nobody looking; the others wait', async () => {
  const now = 100_000;
  const runs = [];
  const type = { id: 't', name: 't', views: { a: 'A' }, sizes: ['small'], interval: 10, fetch: async (c) => { runs.push(c.widgetId); return { data: 1 }; } };
  const widgets = [{ id: 'a', type: 't', view: 'a', config: {}, secrets: {} }, { id: 'b', type: 't', view: 'a', config: {}, secrets: {} }];
  const engine = new WidgetEngine({ registry: new Map([['t', type]]), getWidgets: () => widgets, getSettings: () => ({}), now: () => now, log: () => {}, watched: () => new Set(['b']) });
  engine.tick();
  await new Promise((r) => setTimeout(r, 20));
  assert.deepEqual(runs, ['b']);
});

test('backups carry the rules; restored ones must still have their widget', () => {
  const state = { ...defaults(), widgets: [{ id: 'w1', type: 'clock', view: 'clock', title: 'Clock', size: 'small', config: {}, secrets: {} }], rules: [rule(), rule({ id: 'r2', widgetId: 'gone' })] };
  const b = createBackup(state);
  assert.equal(b.data.rules.length, 2);
  const { state: back, warnings } = restoreBackup(defaults(), b, { getType: (id) => (id === 'clock' ? { id: 'clock', name: 'Clock', views: { clock: 'Clock' }, sizes: ['small'], fields: [] } : null) });
  assert.deepEqual(back.rules.map((r) => r.id), ['r1']);
  assert.ok(warnings.some((w) => /rules/.test(w)));
});
