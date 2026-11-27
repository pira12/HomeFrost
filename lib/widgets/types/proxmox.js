// Proxmox VE: one call to /cluster/resources covers nodes, VMs and containers (also on a single node).
import { joinUrl, WidgetError } from '../http.js';

const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

export default {
  id: 'proxmox',
  name: 'Proxmox VE',
  category: 'Home & Monitoring',
  icon: 'proxmox',
  description: 'CPU and memory per node, and which VMs and containers are running.',
  fields: [
    { key: 'url', label: 'URL', type: 'url', required: true, placeholder: 'https://pve.lan:8006', help: 'Proxmox usually has a self-signed certificate: turn off "Verify certificate" for this widget if you see a certificate error.' },
    { key: 'tokenId', label: 'API token ID', type: 'text', required: true, placeholder: 'user@pam!glassboard', help: 'Datacenter -> Permissions -> API Tokens. Format: user@realm!tokenname. A read-only role (PVEAuditor) is enough.' },
    { key: 'tokenSecret', label: 'API token secret', type: 'secret', required: true, help: 'The secret shown once when the token is created.' },
  ],
  views: { nodes: 'Nodes', guests: 'Guests' },
  sizes: ['small', 'medium', 'large'],
  badge: 'Offline nodes',
  interval: 30,
  async fetch(ctx) {
    const header = `PVEAPIToken=${String(ctx.config.tokenId).trim().replace(/^PVEAPIToken=/i, '')}=${ctx.secrets.tokenSecret}`;
    const { data } = await ctx.http.get(joinUrl(ctx.config.url, 'api2/json/cluster/resources'), { auth: { type: 'header', name: 'Authorization', value: header } });
    if (!data || !Array.isArray(data.data)) throw new WidgetError('Proxmox returned unexpected data');
    const res = data.data;
    const nodes = res.filter((r) => r.type === 'node').map((n) => ({
      name: String(n.node || ''), online: n.status === 'online', cpu: num(n.cpu), cores: num(n.maxcpu), mem: num(n.mem), maxmem: num(n.maxmem), uptime: num(n.uptime),
    })).sort((a, b) => a.name.localeCompare(b.name));
    const offline = nodes.filter((n) => !n.online).length;
    if (ctx.view === 'nodes') return { data: { nodes: nodes.slice(0, 50) }, badge: offline };
    const all = res.filter((r) => (r.type === 'qemu' || r.type === 'lxc') && !r.template);
    const count = (t) => { const g = all.filter((r) => r.type === t); return { running: g.filter((r) => r.status === 'running').length, total: g.length }; };
    const guests = all.map((g) => ({
      vmid: num(g.vmid), name: String(g.name || g.vmid), kind: g.type === 'lxc' ? 'ct' : 'vm', node: String(g.node || ''),
      running: g.status === 'running', cpu: num(g.cpu), mem: num(g.mem), maxmem: num(g.maxmem),
    })).sort((a, b) => Number(b.running) - Number(a.running) || a.name.localeCompare(b.name)).slice(0, 50);
    const vms = count('qemu'), lxc = count('lxc');
    return { data: { vms, lxc, running: vms.running + lxc.running, total: vms.total + lxc.total, guests }, badge: offline };
  },
  demo(view) {
    if (view === 'guests') {
      return { vms: { running: 4, total: 6 }, lxc: { running: 9, total: 10 }, running: 13, total: 16, guests: [
        { vmid: 100, name: 'haos', kind: 'vm', node: 'pve1', running: true, cpu: 0.03, mem: 2147483648, maxmem: 4294967296 },
        { vmid: 200, name: 'pihole', kind: 'ct', node: 'pve1', running: true, cpu: 0.01, mem: 134217728, maxmem: 536870912 },
        { vmid: 201, name: 'jellyfin', kind: 'ct', node: 'pve2', running: true, cpu: 0.18, mem: 3221225472, maxmem: 8589934592 },
        { vmid: 101, name: 'win11', kind: 'vm', node: 'pve1', running: false, cpu: null, mem: null, maxmem: 8589934592 },
      ] };
    }
    return { nodes: [
      { name: 'pve1', online: true, cpu: 0.12, cores: 8, mem: 17179869184, maxmem: 34359738368, uptime: 864000 },
      { name: 'pve2', online: true, cpu: 0.37, cores: 4, mem: 12884901888, maxmem: 17179869184, uptime: 432000 },
    ] };
  },
};
