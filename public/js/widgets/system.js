// System renderer. overview: { hostname, cpu: { load, cores, percent }, memory: { used, total, cache }, uptime, disk, pools }
//                  storage:  { hostname, pools: [{ name, used, total, status, state }], disk }
import { el, stats, rows, progress, empty, fmt } from './kit.js';
import { t } from '../i18n.js';

const level = (f) => (f > 0.92 ? 'error' : f > 0.8 ? 'warn' : 'ok');
// big numbers are only tinted when something needs attention
const alert = (f) => (f != null && f > 0.8 ? level(f) : undefined);
const frac = (used, total) => (total > 0 && used != null ? Math.min(1, used / total) : null);

function bar(label, valueText, f, state) {
  const box = el('div', 'w-meter');
  const head = el('div', 'w-meter-head');
  head.append(el('span', 'w-meter-label', label), el('span', 'w-meter-value', valueText));
  box.append(head, progress(f ?? 0, state || (f == null ? 'idle' : level(f))));
  return box;
}

function overview(body, d, size) {
  const cpu = d.cpu || {};
  const mem = d.memory || {};
  const disk = d.disk;
  const memF = frac(mem.used, mem.total);
  const diskF = disk ? frac(disk.used, disk.total) : null;
  if (size === 'small') {
    body.append(stats([
      { label: 'CPU', value: fmt.percent(cpu.percent), state: alert(cpu.percent) },
      { label: t('Memory'), value: fmt.percent(memF), state: alert(memF) },
    ]));
    return;
  }
  const bars = el('div', 'w-sys-bars');
  bars.append(
    bar('CPU', `${fmt.percent(cpu.percent)} · ${t('load {n}', { n: fmt.number(cpu.load) })}`, cpu.percent),
    bar(t('Memory'), `${t('{used} of {total}', { used: fmt.bytes(mem.used), total: fmt.bytes(mem.total) })}${mem.cache ? ` · ${t('{size} ZFS cache', { size: fmt.bytes(mem.cache) })}` : ''}`, memF),
  );
  // With TrueNAS connected, its pools say more than the folder HomeFrost keeps its settings in.
  const pools = Array.isArray(d.pools) ? d.pools : [];
  for (const p of pools.slice(0, size === 'large' ? 4 : 2)) {
    const f = frac(p.used, p.total);
    bars.append(bar(p.name, `${t('{used} of {total}', { used: fmt.bytes(p.used), total: fmt.bytes(p.total) })}${p.state === 'error' ? ` · ${p.status || t('needs attention')}` : ''}`, f, p.state === 'error' ? 'error' : null));
  }
  if (!pools.length && disk) bars.append(bar(t('Disk'), t('{used} of {total}', { used: fmt.bytes(disk.used), total: fmt.bytes(disk.total) }), diskF));
  if (size === 'large') {
    body.append(stats([
      { label: 'CPU', value: fmt.percent(cpu.percent), sub: t('{n} cores', { n: cpu.cores ?? '–' }) },
      { label: t('Memory'), value: fmt.percent(memF), sub: fmt.bytes(mem.total) },
      pools.length
        ? { label: pools[0].name, value: fmt.percent(frac(pools[0].used, pools[0].total)), sub: fmt.bytes(pools[0].total) }
        : { label: t('Disk'), value: fmt.percent(diskF), sub: disk ? fmt.bytes(disk.total) : t('unavailable') },
      { label: t('Uptime'), value: fmt.duration(d.uptime), sub: d.hostname },
    ]));
    body.append(bars);
    return;
  }
  body.append(bars, el('div', 'w-stat-sub', `${t('Up {time}', { time: fmt.duration(d.uptime) })}${d.hostname ? ` · ${d.hostname}` : ''}`));
}

function storage(body, d, size) {
  const pools = Array.isArray(d.pools) ? d.pools : [];
  const items = pools.length
    ? pools.map((p) => {
      const f = frac(p.used, p.total);
      return { name: p.name, used: p.used, total: p.total, f, state: p.state === 'error' ? 'error' : f == null ? 'idle' : level(f) };
    })
    : d.disk ? [{ name: t('Data disk'), used: d.disk.used, total: d.disk.total, f: frac(d.disk.used, d.disk.total), state: level(frac(d.disk.used, d.disk.total) ?? 0) }] : [];
  if (!items.length) { body.append(empty(t('Storage information unavailable'))); return; }
  if (size === 'small') {
    const p = items[0];
    body.append(stats([{ label: p.name, value: fmt.percent(p.f), sub: t('{used} of {total}', { used: fmt.bytes(p.used), total: fmt.bytes(p.total) }), state: p.state === 'ok' ? undefined : p.state }]));
    return;
  }
  body.append(rows(items.map((p) => ({
    title: p.name, subtitle: t('{used} of {total}', { used: fmt.bytes(p.used), total: fmt.bytes(p.total) }), right: fmt.percent(p.f), progress: p.f ?? 0, state: p.state,
  })), { max: size === 'large' ? 8 : 3 }));
}

export function render(body, data, { size, view }) {
  if (view === 'storage') storage(body, data, size);
  else overview(body, data, size);
}
