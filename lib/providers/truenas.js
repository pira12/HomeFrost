// TrueNAS (24.10+) discovery over the JSON-RPC 2.0 WebSocket API, authenticated with an API key.
// Always uses wss:// — TrueNAS revokes API keys that are sent over plain HTTP.
import { prettify, slugify } from '../util.js';
import { connectWebSocket } from '../ws.js';

export class TrueNASClient {
  constructor({ host, apiKey, verifyTls }) {
    this.host = host.replace(/^(wss?|https?):\/\//, '').replace(/\/.*$/, '');
    this.apiKey = apiKey;
    this.verifyTls = !!verifyTls;
    this.ws = null;
    this.ready = null;
    this.nextId = 1;
    this.pending = new Map();
  }

  connect() {
    if (this.ready) return this.ready;
    this.ready = (async () => {
      let ws;
      try {
        // Certificate checks are per connection; homelab TrueNAS boxes often use a
        // self-signed certificate, so verification is a setting in the admin page.
        ws = await connectWebSocket(`wss://${this.host}/api/current`, { rejectUnauthorized: this.verifyTls, timeout: 8000 });
      } catch (e) {
        const tlsHint = /certificate|self[- ]signed|CERT_|UNABLE_TO_VERIFY/i.test(`${e.code} ${e.message}`)
          ? ', or turn off certificate verification if TrueNAS uses a self-signed certificate' : '';
        throw new Error(`Could not connect to TrueNAS at ${this.host} (${e.message}). Check the address${tlsHint}.`);
      }
      this.ws = ws;
      ws.on('message', (data) => {
        let msg;
        try { msg = JSON.parse(data); } catch { return; }
        const p = this.pending.get(msg.id);
        if (!p) return;
        this.pending.delete(msg.id);
        clearTimeout(p.timer);
        if (msg.error) p.reject(new Error(msg.error.data?.reason || msg.error.message || 'TrueNAS error'));
        else p.resolve(msg.result);
      });
      ws.on('error', () => { /* followed by close */ });
      ws.on('close', () => {
        for (const p of this.pending.values()) { clearTimeout(p.timer); p.reject(new Error('Connection closed')); }
        this.pending.clear();
        this.ready = null;
        if (this.ws === ws) this.ws = null;
      });
      try {
        const ok = await this.call('auth.login_with_api_key', [this.apiKey]);
        if (!ok) throw new Error('TrueNAS rejected the API key');
      } catch (e) { ws.close(); throw e; }
    })();
    this.ready.catch(() => { this.ready = null; });
    return this.ready;
  }

  call(method, params = []) {
    return new Promise((resolve, reject) => {
      if (!this.ws || !this.ws.open) return reject(new Error('Not connected'));
      const id = this.nextId++;
      const timer = setTimeout(() => { this.pending.delete(id); reject(new Error(`${method} timed out`)); }, 15000);
      this.pending.set(id, { resolve, reject, timer });
      this.ws.send(JSON.stringify({ jsonrpc: '2.0', id, method, params }));
    });
  }

  close() { try { this.ws?.close(); } catch { /* ignore */ } }
}

const STATE = { RUNNING: 'running', STOPPED: 'stopped', DEPLOYING: 'starting', STOPPING: 'stopping', CRASHED: 'error' };

function portalUrl(portals) {
  if (!portals || typeof portals !== 'object') return '';
  const raw = portals['Web UI'] || Object.values(portals)[0];
  if (!raw) return '';
  try {
    const u = new URL(raw);
    if (['0.0.0.0', '[::]', '::', 'localhost', '127.0.0.1'].includes(u.hostname)) {
      return `${u.protocol}//{host}${u.port ? `:${u.port}` : ''}${u.pathname === '/' ? '' : u.pathname}${u.search}`;
    }
    return raw;
  } catch { return ''; }
}

export async function discoverTrueNAS(client) {
  await client.connect();
  const [apps, info] = await Promise.all([
    client.call('app.query', []),
    client.call('system.info', []).catch(() => null),
  ]);
  const list = apps.map((a) => {
    const m = a.metadata || {};
    const cat = Array.isArray(m.categories) && m.categories[0];
    return {
      id: `truenas:${a.name}`,
      source: 'truenas',
      title: m.title || prettify(a.name),
      description: m.description || '',
      url: portalUrl(a.portals),
      icon: m.icon || '',
      iconCandidates: [...new Set([slugify(a.name), slugify(m.name)].filter(Boolean))],
      group: cat ? prettify(cat) : (a.custom_app ? 'Custom apps' : 'Apps'),
      state: STATE[a.state] || 'stopped',
      version: a.human_version || a.version || '',
      upgrade: !!a.upgrade_available,
    };
  });
  const system = info ? {
    hostname: info.hostname, version: info.version, uptime: info.uptime_seconds,
    load: info.loadavg?.[0], memTotal: info.physmem, cores: info.cores,
  } : null;
  return { apps: list, system };
}
