import { test } from 'node:test';
import assert from 'node:assert/strict';
import system from '../../lib/widgets/types/system.js';

const ctx = (view, services = {}) => ({ view, size: 'medium', config: {}, secrets: {}, options: {}, http: null, settings: {}, services: { system: () => null, truenas: () => null, ...services } });

test('overview has cpu ram disk', async () => {
  const { data } = await system.fetch(ctx('overview'));
  assert.ok(data.cpu.cores >= 1);
  assert.ok(data.cpu.load >= 0 && data.cpu.percent >= 0 && data.cpu.percent <= 1);
  assert.ok(data.memory.total > 0 && data.memory.used >= 0 && data.memory.used <= data.memory.total);
  assert.ok(data.disk === null || (data.disk.total > 0 && data.disk.used <= data.disk.total));
  assert.ok(data.uptime > 0);
  assert.equal(typeof data.hostname, 'string');
});

test('overview describes only the HomeFrost host, never the truenas snapshot', async () => {
  const os = await import('node:os');
  const snap = { hostname: 'truenas-box', memTotal: 999 * 2 ** 30, cores: 128, load: 77, uptime: 5 };
  const { data } = await system.fetch(ctx('overview', { system: () => snap }));
  assert.equal(data.memory.total, os.totalmem());
  assert.equal(data.cpu.cores, os.cpus().length || 1);
  assert.notEqual(data.cpu.load, 77);
  assert.notEqual(data.uptime, 5);
  assert.notEqual(data.hostname, 'truenas-box');
  assert.equal(data.hostname, process.env.HOST_NAME || os.hostname());
});

const fakeTrueNAS = (calls = []) => ({ call: async (m, args) => {
  calls.push(m);
  if (m === 'pool.query') return [
    { name: 'tank', size: 1000, allocated: 400, healthy: true, status: 'ONLINE' },
    { name: 'bad', size: 100, allocated: 95, healthy: false, status: 'DEGRADED' },
  ];
  if (m === 'pool.dataset.query') {
    assert.deepEqual(args[0], [['id', 'in', ['tank', 'bad']]]);
    return [{ id: 'tank', used: { parsed: 380 }, available: { parsed: 520 } }]; // usable space, after redundancy
  }
  if (m === 'system.info') return { hostname: 'truenas' };
  throw new Error(`unexpected ${m}`);
} });

test('storage uses truenas pools when connected: usable space from the root dataset, raw size as fallback', async () => {
  const { data } = await system.fetch(ctx('storage', { truenas: () => fakeTrueNAS() }));
  assert.deepEqual(data.pools, [
    { name: 'tank', used: 380, total: 900, status: 'ONLINE', state: 'ok' },
    { name: 'bad', used: 95, total: 100, status: 'DEGRADED', state: 'error' },
  ]);
});

test('overview shows the pools too, and memory without the ZFS cache', async () => {
  const { data } = await system.fetch(ctx('overview', { truenas: () => fakeTrueNAS() }));
  assert.equal(data.pools.length, 2);
  assert.ok(data.memory.used <= data.memory.total);
  assert.ok(data.memory.cache === null || data.memory.cache > 0);
  assert.ok(data.cpu.percent >= 0 && data.cpu.percent <= 1);
});

test('a container ID as hostname is replaced by the TrueNAS name, or left out', async (t) => {
  const os = await import('node:os');
  t.mock.method(os.default, 'hostname', () => '2c0195d41264');
  const saved = process.env.HOST_NAME;
  delete process.env.HOST_NAME;
  try {
    assert.equal((await system.fetch(ctx('storage', { truenas: () => fakeTrueNAS() }))).data.hostname, 'truenas');
    assert.equal((await system.fetch(ctx('storage'))).data.hostname, '');
    process.env.HOST_NAME = 'nas';
    assert.equal((await system.fetch(ctx('storage', { truenas: () => fakeTrueNAS() }))).data.hostname, 'nas');
  } finally { if (saved === undefined) delete process.env.HOST_NAME; else process.env.HOST_NAME = saved; }
});

test('storage falls back to the data disk without truenas or when it fails', async () => {
  const a = (await system.fetch(ctx('storage'))).data;
  assert.deepEqual(a.pools, []);
  const b = (await system.fetch(ctx('storage', { truenas: () => ({ call: async () => { throw new Error('secret-ish'); } }) }))).data;
  assert.deepEqual(b.pools, []);
  assert.ok('disk' in b);
});
