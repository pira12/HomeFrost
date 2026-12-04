// Live numbers for the dashboard's status pill: CPU, memory and storage of the HomeFrost host, as fractions 0..1.
// Cheap enough to serve with every dashboard poll: CPU use is the change in the CPU counters since the previous call
// (no waiting), memory counts the ZFS cache as free like the System widget does, storage is the disk holding /data.
// Results are kept for a few seconds, so many open dashboards don't each read /proc.
import os from 'node:os';
import { memory, dataDisk } from './widgets/types/system.js';

const KEEP_MS = 5000;
let last = null;      // { at, value }
let prevCpu = null;   // CPU counters at the previous sample

const clamp = (v) => (Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : null);

function cpuTimes() {
  return os.cpus().reduce((a, c) => {
    const t = c.times;
    a.idle += t.idle; a.total += t.user + t.nice + t.sys + t.idle + t.irq;
    return a;
  }, { idle: 0, total: 0 });
}

function cpuUse() {
  const now = cpuTimes();
  const prev = prevCpu;
  prevCpu = now;
  const total = prev ? now.total - prev.total : 0;
  if (total > 0) return clamp(1 - (now.idle - prev.idle) / total);
  // first call: the load average is the best guess until there is a previous sample
  return clamp(os.loadavg()[0] / (os.cpus().length || 1));
}

/** { cpu, memory, storage } as fractions (null when unknown). `demo` gives steady sample values. */
export async function hostStats({ demo = false, now = Date.now() } = {}) {
  // demo: sample numbers, with the CPU drifting a little so the ring moves like a real one
  if (demo) return { cpu: Math.round((0.12 + 0.06 * Math.sin(now / 9000)) * 100) / 100, memory: 0.28, storage: 0.65 };
  if (last && now - last.at < KEEP_MS) return last.value;
  const [mem, disk] = await Promise.all([memory().catch(() => null), dataDisk().catch(() => null)]);
  const value = {
    cpu: cpuUse(),
    memory: mem?.total ? clamp(mem.used / mem.total) : null,
    storage: disk?.total ? clamp(disk.used / disk.total) : null,
  };
  last = { at: now, value };
  return value;
}
