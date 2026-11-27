// System: host load, memory, uptime and the disk holding /data; TrueNAS pools when connected. No secrets, no HTTP.
import os from 'node:os';
import fs from 'node:fs/promises';
import { DATA_DIR } from '../../store.js';

const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

async function dataDisk() {
  try {
    const s = await fs.statfs(DATA_DIR);
    const total = Number(s.blocks) * Number(s.bsize);
    const free = Number(s.bavail) * Number(s.bsize);
    return total > 0 ? { total, used: Math.max(0, total - free), free } : null;
  } catch { return null; }
}

async function pools(client) {
  if (!client) return [];
  try {
    const list = await client.call('pool.query', []);
    if (!Array.isArray(list)) return [];
    return list.slice(0, 20).map((p) => ({
      name: String(p?.name ?? 'pool').slice(0, 60), used: num(p?.allocated), total: num(p?.size),
      state: p?.healthy === false || ['OFFLINE', 'FAULTED', 'UNAVAIL', 'REMOVED'].includes(p?.status) ? 'error' : 'ok',
    }));
  } catch { return []; }
}

export default {
  id: 'system',
  name: 'System',
  category: 'Built-in',
  icon: 'server',
  description: 'CPU load, memory, uptime and storage of this Glassboard host.',
  builtin: true,
  fields: [],
  views: { overview: 'Overview', storage: 'Storage' },
  sizes: ['small', 'medium', 'large'],
  interval: 30,
  async fetch({ view, services }) {
    const snap = services?.system?.() || {};
    const hostname = String(snap.hostname || os.hostname()).slice(0, 80);
    const disk = await dataDisk();
    if (view === 'storage') {
      return { data: { hostname, pools: await pools(services?.truenas?.() || null), disk } };
    }
    const cores = num(snap.cores) || os.cpus().length || 1;
    const load = num(snap.load) ?? os.loadavg()[0];
    const total = num(snap.memTotal) || os.totalmem();
    // free memory is only known for this host; with a TrueNAS snapshot we still show this host's usage
    const used = Math.min(total, Math.max(0, total - os.freemem()));
    return { data: {
      hostname,
      cpu: { load, cores, percent: Math.max(0, Math.min(1, load / cores)) },
      memory: { used, total },
      uptime: num(snap.uptime) || os.uptime(),
      disk,
    } };
  },
  demo(view) {
    const disk = { total: 2 * 2 ** 40, used: 1.3 * 2 ** 40, free: 0.7 * 2 ** 40 };
    if (view === 'storage') {
      return { hostname: 'demo-nas', disk, pools: [
        { name: 'tank', used: 5.8 * 2 ** 40, total: 10.9 * 2 ** 40, state: 'ok' },
        { name: 'fast', used: 0.9 * 2 ** 40, total: 0.93 * 2 ** 40, state: 'ok' },
      ] };
    }
    return { hostname: 'demo-nas', cpu: { load: 0.42, cores: 8, percent: 0.0525 }, memory: { used: 28 * 2 ** 30, total: 64 * 2 ** 30 }, uptime: 1036800, disk };
  },
};
