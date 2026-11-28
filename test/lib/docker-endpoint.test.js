import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dockerEndpoint } from '../../lib/providers/docker.js';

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
