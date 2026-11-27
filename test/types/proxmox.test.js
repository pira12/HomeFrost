// Proxmox VE API: https://pve.proxmox.com/wiki/Proxmox_VE_API and https://pve.proxmox.com/pve-docs/api-viewer/
// GET /api2/json/cluster/resources (works for a single node too). Auth header: Authorization: PVEAPIToken=USER@REALM!TOKENID=SECRET
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import type from '../../lib/widgets/types/proxmox.js';
import { fakeHttp } from '../helpers/fake-http.js';

const res = JSON.parse(readFileSync(new URL('../fixtures/proxmox/resources.json', import.meta.url), 'utf8'));
const ctx = (http, view) => ({ view, size: 'medium', config: { url: 'https://pve.lan:8006', tokenId: 'root@pam!glass' }, secrets: { tokenSecret: 's3cret-uuid' }, options: {}, http, settings: { units: 'metric' } });

test('nodes view: cpu and memory, offline node, token header', async () => {
  const http = fakeHttp({ 'GET /api2/json/cluster/resources': { data: res } });
  const { data, badge } = await type.fetch(ctx(http, 'nodes'));
  assert.deepEqual(http.calls[0].auth, { type: 'header', name: 'Authorization', value: 'PVEAPIToken=root@pam!glass=s3cret-uuid' });
  assert.deepEqual(data.nodes.map((n) => n.name), ['pve1', 'pve2']);
  assert.equal(data.nodes[0].cpu, 0.12);
  assert.equal(data.nodes[0].mem, 17179869184);
  assert.equal(data.nodes[0].online, true);
  assert.equal(data.nodes[1].online, false);
  assert.equal(badge, 1);
});

test('a pasted PVEAPIToken= prefix on the token id is not doubled', async () => {
  const http = fakeHttp({ 'GET /api2/json/cluster/resources': { data: res } });
  const c = ctx(http, 'nodes');
  c.config.tokenId = 'PVEAPIToken=root@pam!glass';
  await type.fetch(c);
  assert.equal(http.calls[0].auth.value, 'PVEAPIToken=root@pam!glass=s3cret-uuid');
});

test('guests view: running counts per kind, templates ignored, running first', async () => {
  const http = fakeHttp({ 'GET /api2/json/cluster/resources': { data: res } });
  const { data } = await type.fetch(ctx(http, 'guests'));
  assert.deepEqual(data.vms, { running: 1, total: 2 });
  assert.deepEqual(data.lxc, { running: 1, total: 1 });
  assert.equal(data.running, 2);
  assert.equal(data.total, 3);
  assert.deepEqual(data.guests.map((g) => g.name), ['haos', 'pihole', 'win11']);
  assert.equal(data.guests[0].kind, 'vm');
});

test('401 says access denied', async () => {
  const http = fakeHttp({ 'GET /api2/json/cluster/resources': { status: 401, data: null } });
  await assert.rejects(type.fetch(ctx(http, 'nodes')), /Access denied/);
});

test('demo returns data for every view and size', () => {
  for (const v of Object.keys(type.views)) for (const s of type.sizes) assert.ok(type.demo(v, s));
});
