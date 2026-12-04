// Docker discovery: works on any host where the Docker API is reachable
// (the mounted socket, or a docker-socket-proxy over tcp://).
import http from 'node:http';
import https from 'node:https';
import os from 'node:os';
import { prettify, slugify, guessGroup } from '../util.js';

const WEB_PORTS = [80, 443, 8080, 8443, 9443, 3000, 5000, 8096, 32400, 9000, 8123, 8081, 8888, 7878, 8989, 9696, 5055, 8000];
const TLS_PORTS = new Set([443, 8443, 9443]);

const MAX_BODY = 16 * 1024 * 1024;

// The endpoint to use: the one set in the admin page, else DOCKER_HOST (as the compose file sets it
// for docker-socket-proxy), else the mounted socket. unix:// prefixes become plain socket paths.
export function dockerEndpoint(setting, envHost = process.env.DOCKER_HOST) {
  const e = String(setting || envHost || '').trim();
  return e.replace(/^unix:\/\//, '') || '/var/run/docker.sock';
}

function dockerGet(endpoint, urlPath) {
  return new Promise((resolve, reject) => {
    let opts;
    let client = http;
    if (/^(tcp|https?):\/\//.test(endpoint)) {
      const u = new URL(endpoint.replace(/^tcp:/, 'http:'));
      if (u.protocol === 'https:') client = https;
      opts = { host: u.hostname, port: u.port || (client === https ? 2376 : 2375), path: urlPath };
    } else {
      opts = { socketPath: endpoint || '/var/run/docker.sock', path: urlPath };
    }
    const req = client.get(opts, (res) => {
      let body = '';
      let size = 0;
      res.setEncoding('utf8');
      res.on('data', (c) => {
        size += c.length;
        if (size > MAX_BODY) { req.destroy(new Error('Docker API response too large')); return; }
        body += c;
      });
      res.on('end', () => {
        if (res.statusCode !== 200) return reject(new Error(`Docker API returned ${res.statusCode}`));
        try { resolve(JSON.parse(body)); } catch { reject(new Error('Docker API returned invalid JSON')); }
      });
    });
    req.setTimeout(5000, () => req.destroy(new Error('Docker API timed out')));
    req.on('error', (e) => reject(e.code === 'ENOENT' || e.code === 'EACCES'
      ? new Error(`Docker socket not available (${e.code})`) : e));
  });
}

const label = (L, ...keys) => {
  for (const k of keys) if (L[k] != null && L[k] !== '') return String(L[k]);
  return undefined;
};

function pickPort(ports = []) {
  const seen = new Map();
  for (const p of ports) {
    if (p.Type !== 'tcp' || !p.PublicPort) continue;
    if (p.IP === '127.0.0.1' || p.IP === '::1') continue; // not reachable from the LAN
    if (!seen.has(p.PublicPort)) seen.set(p.PublicPort, p);
  }
  const list = [...seen.values()];
  if (!list.length) return null;
  list.sort((a, b) => {
    const ia = WEB_PORTS.indexOf(a.PrivatePort), ib = WEB_PORTS.indexOf(b.PrivatePort);
    return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib) || a.PublicPort - b.PublicPort;
  });
  return list[0];
}

/**
 * Where a reverse proxy could be sending this app's traffic, to match proxied sites by address rather than by name:
 * `addrs` are the containers' own addresses (network IP or name, and the port inside), `ports` the published ones.
 */
export function targetsOf(list) {
  const addrs = new Set(), ports = new Set();
  for (const c of list) {
    const L = c.Labels || {};
    const hosts = [
      ...Object.values(c.NetworkSettings?.Networks || {}).map((n) => n?.IPAddress),
      ...(c.Names || []).map((n) => String(n).replace(/^\//, '')),
      L['com.docker.compose.service'],
    ].filter((h) => typeof h === 'string' && h).map((h) => h.toLowerCase());
    for (const p of c.Ports || []) {
      if (p.Type !== 'tcp') continue;
      if (p.PrivatePort) for (const h of hosts) addrs.add(`${h}:${p.PrivatePort}`);
      if (p.PublicPort && p.IP !== '127.0.0.1' && p.IP !== '::1') ports.add(p.PublicPort);
    }
  }
  return { addrs: [...addrs], ports: [...ports] };
}

function mapState(c) {
  if (c.State === 'running') return /unhealthy/.test(c.Status || '') ? 'error' : 'running';
  if (c.State === 'restarting') return 'starting';
  if (c.State === 'paused') return 'stopped';
  if (c.State === 'dead') return 'error';
  return 'stopped';
}

export async function discoverDocker({ endpoint, skipTrueNASApps }) {
  const containers = await dockerGet(endpoint, '/containers/json?all=1');
  const selfId = os.hostname();
  const groups = new Map();

  for (const c of containers) {
    if (c.Id.startsWith(selfId)) continue; // don't list Butler itself
    const L = c.Labels || {};
    const project = L['com.docker.compose.project'];
    if (skipTrueNASApps && project && project.startsWith('ix-')) continue;
    const key = project || (c.Names?.[0] || c.Id).replace(/^\//, '');
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(c);
  }

  const apps = [];
  for (const [key, list] of groups) {
    const labelled = list.find((c) => label(c.Labels || {}, 'butler.url', 'homefrost.url', 'glassboard.url', 'homepage.href'));
    const withPort = list.filter((c) => pickPort(c.Ports));
    const primary = labelled
      || withPort.find((c) => (c.Labels || {})['com.docker.compose.service'] === key.replace(/^ix-/, ''))
      || withPort[0];
    if (!primary) continue; // nothing reachable (databases, workers…)

    const L = primary.Labels || {};
    if (label(L, 'butler.hide', 'homefrost.hide', 'glassboard.hide') === 'true' || label(L, 'butler.enable', 'homefrost.enable', 'glassboard.enable') === 'false') continue; // homefrost.* and glassboard.* labels (earlier names) still work

    let url = label(L, 'butler.url', 'homefrost.url', 'glassboard.url', 'homepage.href');
    const labelUrl = !!url;
    if (!url) {
      const p = pickPort(primary.Ports);
      const host = p.IP && p.IP !== '0.0.0.0' && p.IP !== '::' ? p.IP : '{host}';
      url = `${TLS_PORTS.has(p.PrivatePort) ? 'https' : 'http'}://${host}:${p.PublicPort}`;
    }

    const base = key.replace(/^ix-/, '');
    const image = (primary.Image || '').split('@')[0].split(':')[0].split('/').pop();
    const service = L['com.docker.compose.service'] || '';
    const candidates = [...new Set([slugify(base), slugify(service), slugify(image)].filter(Boolean))];
    const states = list.map(mapState);

    apps.push({
      id: `docker:${key}`,
      source: 'docker',
      title: label(L, 'butler.name', 'homefrost.name', 'glassboard.name', 'homepage.name') || prettify(base),
      description: label(L, 'butler.description', 'homefrost.description', 'glassboard.description', 'homepage.description') || '',
      url,
      icon: label(L, 'butler.icon', 'homefrost.icon', 'glassboard.icon', 'homepage.icon') || '',
      iconCandidates: candidates,
      group: label(L, 'butler.group', 'homefrost.group', 'glassboard.group', 'homepage.group') || guessGroup(candidates),
      state: states.includes('error') ? 'error' : mapState(primary),
      version: '',
      upgrade: false,
      labelUrl,
      targets: targetsOf(list),
    });
  }
  return apps;
}
