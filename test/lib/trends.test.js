// The recent history behind the catalog cards' line charts, and the Backups view.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Trends, numeric, demoTrend } from '../../lib/widgets/trends.js';
import { backupData } from '../../lib/widgets/catalog/_service.js';

test('numbers for a trend: shares as percentages, plain counts, nothing else', () => {
  assert.equal(numeric({ value: '25%', pct: 0.254 }), 25.4);
  assert.equal(numeric({ value: '1,204' }), 1204);
  assert.equal(numeric({ value: 7 }), 7);
  assert.equal(numeric({ value: '3.0 GB' }), null);
  assert.equal(numeric({ value: 'Up' }), null);
  assert.equal(numeric({ value: '99+' }), null);
});

test('one point per slot, the latest wins; a trend from three points; old points and gone labels are dropped', () => {
  let now = 0;
  const tr = new Trends({ now: () => now, slot: 1000, keep: 4 });
  const add = (v, extra = []) => tr.add('w1', [{ label: 'Users', value: v }, { label: 'State', value: 'Up' }, ...extra]);
  assert.equal(add(1)[0].trend, undefined);
  now = 500; add(2);                     // same slot: replaces
  now = 1000; add(3);
  now = 2000;
  assert.deepEqual(add(4)[0].trend, [2, 3, 4]);
  assert.equal(add(4)[1].trend, undefined, 'words have no trend');
  now = 5000;
  assert.equal(add(5)[0].trend, undefined, 'points older than keep slots are gone, leaving too few');
  now = 6000; add(6);
  now = 7000;
  assert.deepEqual(add(7)[0].trend, [5, 6, 7]);
  now = 8000; tr.add('w1', [{ label: 'Other', value: 1 }]);
  now = 9000; assert.equal(add(9)[0].trend, undefined, 'a label that disappeared starts again');
});

test('only so many widgets are remembered', () => {
  let now = 0;
  const tr = new Trends({ now: () => now, slot: 1, maxWidgets: 2 });
  for (now = 0; now < 3; now++) for (const id of ['a', 'b']) tr.add(id, [{ label: 'n', value: now }]);
  tr.add('c', [{ label: 'n', value: 1 }]);
  assert.deepEqual(tr.add('b', [{ label: 'n', value: 3 }])[0].trend, [0, 1, 2, 3]);
  assert.equal(tr.add('a', [{ label: 'n', value: 9 }])[0].trend, undefined, 'the least recently heard from was dropped');
});

test('demo trends end at the value and stay within 0-100 for shares; none for small counts or alarms', () => {
  const t = demoTrend({ label: 'Memory', value: '25%', pct: 0.25 });
  assert.equal(t.at(-1), 25);
  assert.ok(t.every((v) => v >= 0 && v <= 100));
  assert.deepEqual(demoTrend({ label: 'Memory', value: '25%', pct: 0.25 }), t, 'the same every time');
  assert.equal(demoTrend({ label: 'Firing', value: 12, state: 'error' }), null);
  assert.equal(demoTrend({ label: 'Devices', value: 6 }), null);
  assert.equal(demoTrend({ label: 'Clients', value: 21 }).at(-1), 21);
});

test('backups: failed first, then overdue, then by last success; the badge counts both', () => {
  const now = Date.UTC(2026, 11, 4, 12);
  const h = 3600e3;
  const { data, badge } = backupData([
    { name: 'Fresh', lastSuccess: now - 2 * h, result: 'ok', size: 10 },
    { name: 'Nightly, missed', lastSuccess: now - 50 * h, every: 24 * h },
    { name: 'Weekly, fine', lastSuccess: now - 5 * 24 * h, every: 7 * 24 * h },
    { name: 'Broken', lastSuccess: now - 30 * h, lastRun: now - h, result: 'failed', error: 'x'.repeat(500) },
    { name: 'Running', result: 'running' },
    { name: 'New' },
    null,
  ], { now });
  assert.deepEqual(data.items.map((b) => b.name), ['Broken', 'Nightly, missed', 'New', 'Fresh', 'Weekly, fine', 'Running']);
  assert.equal(data.items[0].error.length, 200);
  assert.equal(data.items.find((b) => b.name === 'Running').overdue, false);
  assert.equal(badge, 3);
  assert.equal(backupData([{ name: 'ok', lastSuccess: now - h }], { now }).badge, null);
});

test('backups in demo mode: the sample dates move to just now', () => {
  const now = Date.UTC(2026, 11, 4, 12);
  const { data } = backupData([{ name: 'a', lastSuccess: Date.UTC(2026, 9, 30), next: Date.UTC(2026, 9, 31) }], { demo: true, now });
  assert.equal(data.items[0].lastSuccess, now - 3 * 3600e3);
  assert.ok(data.items[0].next > now);
  assert.equal(data.items[0].overdue, false);
});
