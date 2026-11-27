// Runs the enabled providers on a timer and keeps the latest results in memory.
import os from 'node:os';
import { discoverDocker } from './providers/docker.js';
import { TrueNASClient, discoverTrueNAS } from './providers/truenas.js';
import { demoApps } from './demo.js';

const INTERVAL = 15000;

export class Discovery {
  constructor(getSettings) {
    this.getSettings = getSettings;
    this.apps = [];
    this.system = null;
    this.status = { docker: { state: 'off' }, truenas: { state: 'off' } };
    this.client = null;
    this.clientKey = '';
    this.running = null;
    this.demo = process.env.DEMO === '1';
  }

  start() {
    this.refresh();
    this.timer = setInterval(() => this.refresh(), INTERVAL);
    this.timer.unref();
  }

  refresh() {
    if (!this.running) this.running = this.#run().finally(() => { this.running = null; });
    return this.running;
  }

  async #run() {
    const s = this.getSettings();
    const results = [];
    let system = null;

    if (this.demo) {
      this.apps = demoApps();
      this.system = { hostname: 'demo-nas', version: 'Demo mode', uptime: 1036800, load: 0.42, memTotal: 64 * 2 ** 30, cores: 8 };
      this.status = { docker: { state: 'ok', message: 'Demo data', count: this.apps.length }, truenas: { state: 'off' } };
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

    // Docker
    if (s.docker.enabled) {
      try {
        const apps = await discoverDocker({ endpoint: s.docker.endpoint, skipTrueNASApps: truenasOk });
        results.push(...apps);
        this.status.docker = { state: 'ok', message: 'Connected', count: apps.length };
      } catch (e) {
        this.status.docker = { state: 'error', message: e.message };
      }
    } else {
      this.status.docker = { state: 'off', message: 'Disabled' };
    }

    this.apps = results;
    this.system = system || {
      hostname: process.env.HOST_NAME || os.hostname(), version: '', uptime: os.uptime(),
      load: os.loadavg()[0], memTotal: os.totalmem(), cores: os.cpus().length,
    };
  }
}
