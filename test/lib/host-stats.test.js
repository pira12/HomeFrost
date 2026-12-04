// The status pill's live numbers: fractions 0..1 (or null), kept for a few seconds, steady in demo mode.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hostStats } from '../../lib/host-stats.js';

const frac = (v) => v === null || (typeof v === 'number' && v >= 0 && v <= 1);

test('host stats are fractions, and a second call within a few seconds is served from memory', async () => {
  const a = await hostStats({ now: 1_000_000 });
  for (const k of ['cpu', 'memory', 'storage']) assert.ok(frac(a[k]), `${k} = ${a[k]}`);
  assert.equal(await hostStats({ now: 1_002_000 }), a);
  const b = await hostStats({ now: 1_010_000 });
  assert.notEqual(b, a);
  for (const k of ['cpu', 'memory', 'storage']) assert.ok(frac(b[k]), `${k} = ${b[k]}`);
});

test('demo mode has sample numbers, the CPU drifting a little', async () => {
  const a = await hostStats({ demo: true, now: 0 });
  assert.deepEqual(a, { cpu: 0.12, memory: 0.28, storage: 0.65 });
  const b = await hostStats({ demo: true, now: 14_000 });
  assert.ok(b.cpu !== a.cpu && b.cpu >= 0.06 && b.cpu <= 0.18);
});
