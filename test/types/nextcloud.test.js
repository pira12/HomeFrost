// Nextcloud serverinfo app: https://github.com/nextcloud/serverinfo and https://docs.nextcloud.com/server/latest/admin_manual/installation/server_info.html
// GET /ocs/v2.php/apps/serverinfo/api/v1/info?format=json with header NC-Token (monitoring token) or an admin's basic auth (app password). Header OCS-APIRequest: true.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import type from '../../lib/widgets/types/nextcloud.js';
import { fakeHttp } from '../helpers/fake-http.js';

const info = JSON.parse(readFileSync(new URL('../fixtures/nextcloud/info.json', import.meta.url), 'utf8'));
const P = 'GET /sub/ocs/v2.php/apps/serverinfo/api/v1/info';
const ctx = (http, view, config = {}, secrets = { token: 'nct' }) => ({ view, size: 'medium', config: { url: 'https://cloud.lan/sub', username: '', ...config }, secrets, options: {}, http, settings: { units: 'metric' } });

test('overview view: users, files, shares, active users, free space; NC-Token header', async () => {
  const http = fakeHttp({ [P]: { data: info } });
  const { data } = await type.fetch(ctx(http, 'overview'));
  assert.equal(http.calls[0].query.format, 'json');
  const h = http.calls[0].headers;
  assert.deepEqual(http.calls[0].auth, { type: 'header', name: 'NC-Token', value: 'nct' });
  assert.equal(h['OCS-APIRequest'] ?? h['ocs-apirequest'], 'true');
  assert.equal(data.users, 12);
  assert.equal(data.files, 482113);
  assert.equal(data.shares, 58);
  assert.equal(data.active24h, 9);
  assert.equal(data.freeSpace, 512110190592);
  assert.equal(data.version, '31.0.4.1');
});

test('system view: cpu load, memory in bytes, php, database', async () => {
  const http = fakeHttp({ [P]: { data: info } });
  const { data } = await type.fetch(ctx(http, 'system'));
  assert.deepEqual(data.cpuload, [0.42, 0.5, 0.61]);
  assert.equal(data.memTotal, 7976 * 1024 * 1024);
  assert.equal(data.memUsed, (7976 - 2056) * 1024 * 1024);
  assert.equal(data.php, '8.3.12');
  assert.equal(data.db, 'mysql 10.11.6');
  assert.equal(data.updates, 2);
});

test('basic auth with an app password when no token is set', async () => {
  const http = fakeHttp({ [P]: { data: info } });
  await type.fetch(ctx(http, 'overview', { username: 'admin' }, { appPassword: 'abcd-efgh' }));
  assert.deepEqual([http.calls[0].auth.type, http.calls[0].auth.user, http.calls[0].auth.pass], ['basic', 'admin', 'abcd-efgh']);
});

test('no credentials is a friendly error', async () => {
  await assert.rejects(type.fetch(ctx(fakeHttp({}), 'overview', {}, {})), /token|app password/i);
});

test('401 says access denied', async () => {
  const http = fakeHttp({ [P]: { status: 401, data: { message: 'Unauthorized' } } });
  await assert.rejects(type.fetch(ctx(http, 'overview')), /Access denied/);
});

test('unexpected data is a friendly error', async () => {
  const http = fakeHttp({ [P]: { data: { ocs: {} } } });
  await assert.rejects(type.fetch(ctx(http, 'overview')), /unexpected data/);
});

test('demo returns data for every view and size', () => {
  for (const v of Object.keys(type.views)) for (const s of type.sizes) assert.ok(type.demo(v, s));
});
