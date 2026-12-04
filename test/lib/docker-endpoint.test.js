import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { dockerEndpoint, discoverDocker } from '../../lib/providers/docker.js';

test('the admin setting wins over DOCKER_HOST', () => {
  assert.equal(dockerEndpoint('/run/podman/podman.sock', 'tcp://socket-proxy:2375'), '/run/podman/podman.sock');
});

test('DOCKER_HOST is used when nothing is set in the admin page', () => {
  assert.equal(dockerEndpoint('', 'tcp://socket-proxy:2375'), 'tcp://socket-proxy:2375');
  assert.equal(dockerEndpoint(undefined, 'unix:///var/run/docker.sock'), '/var/run/docker.sock');
});

test('falls back to the mounted socket', () => {
  assert.equal(dockerEndpoint('', ''), '/var/run/docker.sock');
  assert.equal(dockerEndpoint('', undefined), '/var/run/docker.sock');
});

test('labels: butler.*, and the earlier homefrost.* and glassboard.* names', async () => {
  const containers = [
    { Id: 'a1', Names: ['/jelly'], State: 'running', Ports: [], Labels: { 'butler.name': 'Jellyfin', 'butler.url': 'https://jf.example.com', 'butler.group': 'Media' } },
    { Id: 'b2', Names: ['/graf'], State: 'running', Ports: [], Labels: { 'homefrost.name': 'Grafana', 'homefrost.url': 'https://g.example.com' } },
    { Id: 'c3', Names: ['/old'], State: 'running', Ports: [], Labels: { 'glassboard.url': 'https://old.example.com', 'glassboard.name': 'Old one' } },
    { Id: 'd4', Names: ['/hidden'], State: 'running', Ports: [], Labels: { 'homefrost.hide': 'true', 'homefrost.url': 'https://h.example.com' } },
  ];
  const server = http.createServer((req, res) => { res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(containers)); });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  try {
    const apps = await discoverDocker({ endpoint: `tcp://127.0.0.1:${server.address().port}` });
    assert.deepEqual(apps.map((a) => [a.title, a.url]).sort(), [['Grafana', 'https://g.example.com'], ['Jellyfin', 'https://jf.example.com'], ['Old one', 'https://old.example.com']]);
    assert.equal(apps.find((a) => a.title === 'Jellyfin').group, 'Media');
  } finally { server.close(); }
});
