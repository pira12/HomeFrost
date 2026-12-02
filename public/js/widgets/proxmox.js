// Proxmox renderer. nodes: { nodes: [{ name, online, cpu, cores, mem, maxmem }] }; guests: { vms, lxc, running, total, guests: [...] }.
import { stats, meter, rows, empty, el, fmt } from './kit.js';
import { t } from '../i18n.js';

const load = (f) => (f >= 0.9 ? 'error' : f >= 0.75 ? 'warn' : 'ok');

export function render(body, d, { size, view }) {
  if (view === 'guests') {
    if (!d.total) { body.append(empty(t('No VMs or containers'))); return; }
    body.append(stats(size === 'small'
      ? [{ label: t('Running'), value: `${d.running}/${d.total}` }]
      : [{ label: t('VMs running'), value: `${d.vms.running}/${d.vms.total}` }, { label: t('Containers running'), value: `${d.lxc.running}/${d.lxc.total}` }]));
    if (size !== 'small') body.append(rows(d.guests.map((g) => ({
      title: g.name, subtitle: size === 'large' ? t('{guest} on {node}', { guest: `${g.kind === 'ct' ? 'LXC' : 'VM'} ${g.vmid ?? ''}`.trim(), node: g.node }) : undefined,
      state: g.running ? 'ok' : 'idle', right: g.running ? (g.cpu != null ? fmt.percent(g.cpu) : '') : 'stopped',
    })), { max: size === 'large' ? 10 : 3 }));
    return;
  }
  const nodes = d.nodes || [];
  if (!nodes.length) { body.append(empty(t('No nodes found'))); return; }
  if (size === 'small') {
    const n = nodes[0];
    body.append(stats([{ label: nodes.length > 1 ? `${n.name} CPU (+${nodes.length - 1})` : `${n.name} CPU`, value: n.online ? fmt.percent(n.cpu) : t('Offline'), state: n.online ? load(n.cpu || 0) : 'error' }]));
    return;
  }
  const list = el('div', 'w-proxmox-nodes');
  for (const n of nodes.slice(0, size === 'large' ? 8 : 3)) {
    const box = el('div', 'w-proxmox-node');
    box.append(el('div', 'w-proxmox-name', n.online ? n.name : t('{node} (offline)', { node: n.name })));
    if (n.online) {
      box.append(meter({ label: 'CPU', value: Math.round((n.cpu || 0) * 100), max: 100, unit: '%', state: load(n.cpu || 0) }));
      box.append(meter({ label: `${t('Memory')} ${fmt.bytes(n.mem)} / ${fmt.bytes(n.maxmem)}`, value: n.maxmem ? Math.round(((n.mem || 0) / n.maxmem) * 100) : 0, max: 100, unit: '%', state: load(n.maxmem ? (n.mem || 0) / n.maxmem : 0) }));
    }
    list.append(box);
  }
  body.append(list);
}
