// Runs the enabled providers on a timer and keeps the latest results in memory.
import os from 'node:os';
import { discoverDocker, dockerEndpoint } from './providers/docker.js';
import { TrueNASClient, discoverTrueNAS } from './providers/truenas.js';
import { discoverTraefik, discoverNpm, discoverKubernetes, mergeProxied } from './providers/proxies.js';
import { demoApps } from './demo.js';

const INTERVAL = 15000;
const PROXY_INTERVAL = 60000; // reverse proxies change rarely; don't log in to them every 15 s

export class Discovery {
  constructor(getSettings) {
    this.getSettings = getSettings;
    this.apps = [];
    this.system = null;
    this.status = { docker: { state: 'off' }, truenas: { state: 'off' }, traefik: { state: 'off' }, npm: { state: 'off' }, kubernetes: { state: 'off' } };
    this.client = null;
    this.clientKey = '';
    this.running = null;
    this.proxyCache = {}; // source -> { key, at, apps }
    this.demo = process.env.DEMO === '1';
  }

  start() {
    this.refresh();
    this.timer = setInterval(() => this.refresh(), INTERVAL);
    this.timer.unref();
  }

  refresh({ force = false } = {}) {
    if (force) this.proxyCache = {};
    if (!this.running) this.running = this.#run().finally(() => { this.running = null; });
    return this.running;
  }

  // One proxy-style provider, cached for a minute (and re-run at once when its settings change).
  async #proxy(name, cfg, ready, fn) {
    if (!cfg.enabled) { this.status[name] = { state: 'off', message: 'Disabled' }; return []; }
    if (!ready) { this.status[name] = { state: 'off', message: 'Add the address and credentials' }; return []; }
    const key = JSON.stringify(cfg);
    const c = this.proxyCache[name];
    if (c && c.key === key && Date.now() - c.at < PROXY_INTERVAL) return c.apps;
    try {
      const apps = await fn(cfg);
      this.proxyCache[name] = { key, at: Date.now(), apps };
      this.status[name] = { state: 'ok', message: 'Connected', count: apps.length };
      return apps;
    } catch (e) {
      this.proxyCache[name] = { key, at: Date.now(), apps: c?.apps || [] };
      this.status[name] = { state: 'error', message: e.message };
      return c?.apps || [];
    }
  }

  async #run() {
    const s = this.getSettings();
    const results = [];
    let system = null;

    if (this.demo) {
      this.apps = demoApps();
      this.system = { hostname: 'demo-nas', version: 'Demo mode', uptime: 1036800, load: 0.42, memTotal: 64 * 2 ** 30, cores: 8 };
      this.status = { ...this.status, docker: { state: 'ok', message: 'Demo data', count: this.apps.length } };
      return;
    }

    // TrueNAS
    let truenasOk = false;
    const tn = s.truenas;
    if (tn.enabled && tn.host && tn.apiKey) {
      const key = JSON.stringify([tn.host, tn.apiKey, tn.verifyTls]);
      if (key !== this.clientKey) { this.client?.close(); this.client = new TrueNASClient(tn); this.clientKey = key; }
      try {
        const r = await discoverTrueNAS(this.client);
        results.push(...r.apps);
        system = r.system;
        truenasOk = true;
        this.status.truenas = { state: 'ok', message: `Connected to ${r.system?.hostname || tn.host}`, count: r.apps.length };
      } catch (e) {
        this.status.truenas = { state: 'error', message: e.message };
      }
    } else {
      this.client?.close(); this.client = null; this.clientKey = '';
      this.status.truenas = { state: 'off', message: tn.enabled ? 'Add a host and API key' : 'Disabled' };
    }

    // Docker (or Podman, through its Docker-compatible socket)
    if (s.docker.enabled) {
      try {
        const apps = await discoverDocker({ endpoint: dockerEndpoint(s.docker.endpoint), skipTrueNASApps: truenasOk });
        results.push(...apps);
        this.status.docker = { state: 'ok', message: 'Connected', count: apps.length };
      } catch (e) {
        this.status.docker = { state: 'error', message: e.message };
      }
    } else {
      this.status.docker = { state: 'off', message: 'Disabled' };
    }

    // Reverse proxies and Kubernetes: their addresses replace matching container links.
    const [traefik, npm, k8s] = await Promise.all([
      this.#proxy('traefik', s.traefik, !!s.traefik.url, discoverTraefik),
      this.#proxy('npm', s.npm, !!(s.npm.url && s.npm.email && s.npm.password), discoverNpm),
      this.#proxy('kubernetes', s.kubernetes, true, discoverKubernetes),
    ]);
    const containers = results.map((a) => ({ ...a }));
    const extra = mergeProxied(containers, [...k8s, ...traefik, ...npm]);

    this.apps = [...containers, ...extra];
    // the addresses used for matching stay on the server: not on tiles, in the admin page or for the assistant
    for (const a of this.apps) { delete a.targets; delete a.backends; }
    this.system = system || {
      hostname: process.env.HOST_NAME || os.hostname(), version: '', uptime: os.uptime(),
      load: os.loadavg()[0], memTotal: os.totalmem(), cores: os.cpus().length,
    };
  }
}
