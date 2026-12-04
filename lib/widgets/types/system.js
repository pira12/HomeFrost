// System: host CPU, memory (ZFS cache apart), uptime and the disk holding /data; TrueNAS pools when connected.
import os from 'node:os';
import fs from 'node:fs/promises';
import { DATA_DIR } from '../../store.js';

const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

export async function dataDisk() {
  try {
    const s = await fs.statfs(DATA_DIR);
    const total = Number(s.blocks) * Number(s.bsize);
    const free = Number(s.bavail) * Number(s.bsize);
    return total > 0 ? { total, used: Math.max(0, total - free), free } : null;
  } catch { return null; }
}

// Usable space the way TrueNAS shows it: the pool's root dataset (used + available), which accounts for
// mirrors and RAIDZ. pool.query's size and allocated are raw disk space, so they only serve as a fallback.
async function pools(client) {
  if (!client) return [];
  try {
    const list = await client.call('pool.query', []);
    if (!Array.isArray(list)) return [];
    const names = list.slice(0, 20).map((p) => String(p?.name ?? 'pool').slice(0, 60));
    const roots = new Map();
    try {
      const ds = await client.call('pool.dataset.query', [[['id', 'in', names]], { extra: { retrieve_children: false } }]);
      for (const d of Array.isArray(ds) ? ds : []) {
        const used = num(d?.used?.parsed), avail = num(d?.available?.parsed);
        if (typeof d?.id === 'string' && used != null && avail != null) roots.set(d.id, { used, total: used + avail });
      }
    } catch { /* older TrueNAS or no access: raw sizes below */ }
    return list.slice(0, 20).map((p, i) => {
      const root = roots.get(names[i]);
      return {
        name: names[i], used: root ? root.used : num(p?.allocated), total: root ? root.total : num(p?.size),
        status: typeof p?.status === 'string' ? p.status.slice(0, 20) : '',
        state: p?.healthy === false || ['OFFLINE', 'FAULTED', 'UNAVAIL', 'REMOVED', 'DEGRADED'].includes(p?.status) ? 'error' : 'ok',
      };
    });
  } catch { return []; }
}

// Real CPU use over a short moment (not the load average): host-wide, as /proc/stat isn't per container.
const cpuTimes = () => os.cpus().reduce((a, c) => {
  const t = c.times;
  a.idle += t.idle; a.total += t.user + t.nice + t.sys + t.idle + t.irq;
  return a;
}, { idle: 0, total: 0 });
async function cpuUse() {
  const a = cpuTimes();
  await new Promise((r) => setTimeout(r, 250));
  const b = cpuTimes();
  const total = b.total - a.total;
  return total > 0 ? Math.max(0, Math.min(1, 1 - (b.idle - a.idle) / total)) : null;
}

// Memory like TrueNAS counts it: what apps really use, with the ZFS cache (ARC) apart, because ZFS hands it
// back when memory is needed. Without /proc (or ZFS) it falls back to Node's numbers.
export async function memory() {
  const total = os.totalmem();
  let available = null, arc = 0;
  try {
    const m = (await fs.readFile('/proc/meminfo', 'utf8')).match(/^MemAvailable:\s+(\d+) kB/m);
    if (m) available = Number(m[1]) * 1024;
  } catch { /* not Linux */ }
  try {
    const m = (await fs.readFile('/proc/spl/kstat/zfs/arcstats', 'utf8')).match(/^size\s+\d+\s+(\d+)$/m);
    if (m) arc = Number(m[1]);
  } catch { /* no ZFS */ }
  const free = available ?? os.freemem();
  const used = Math.min(total, Math.max(0, total - free - arc));
  return { used, total, cache: arc || null };
}

// Inside Docker the hostname is the container's ID; the TrueNAS name (if connected) or HOST_NAME reads better.
async function hostName(client) {
  if (process.env.HOST_NAME) return String(process.env.HOST_NAME).slice(0, 80);
  const own = os.hostname().slice(0, 80);
  if (!/^[0-9a-f]{12}$/.test(own)) return own;
  if (!client) return '';
  try {
    const info = await client.call('system.info', []);
    return typeof info?.hostname === 'string' ? info.hostname.slice(0, 80) : '';
  } catch { return ''; }
}

export default {
  id: 'system',
  name: 'System',
  category: 'Built-in',
  icon: 'builtin:server',
  description: 'CPU load, memory, uptime and storage of this HomeFrost host.',
  builtin: true,
  fields: [],
  views: { overview: 'Overview', storage: 'Storage' },
  sizes: ['small', 'medium', 'large'],
  interval: 30,
  async fetch({ view, services }) {
    // CPU, memory and uptime describe the HomeFrost host. TrueNAS (when connected) adds its pools, and its name
    // when the container's own hostname is just an ID.
    const client = services?.truenas?.() || null;
    const [hostname, disk, poolList] = await Promise.all([hostName(client), dataDisk(), pools(client)]);
    if (view === 'storage') return { data: { hostname, pools: poolList, disk } };
    const cores = os.cpus().length || 1;
    const load = os.loadavg()[0];
    const percent = (await cpuUse()) ?? Math.max(0, Math.min(1, load / cores));
    return { data: {
      hostname,
      cpu: { load, cores, percent },
      memory: await memory(),
      uptime: os.uptime(),
      disk,
      pools: poolList,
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
    return { hostname: 'demo-nas', cpu: { load: 0.42, cores: 8, percent: 0.12 }, memory: { used: 18 * 2 ** 30, total: 64 * 2 ** 30, cache: 31 * 2 ** 30 }, uptime: 1036800, disk,
      pools: [{ name: 'tank', used: 5.8 * 2 ** 40, total: 10.9 * 2 ** 40, status: 'ONLINE', state: 'ok' }] };
  },
};
