// Syncthing: folders (in sync, syncing, failing) and devices (connected or not), trouble first.
// The API key is under Actions → Settings → General.
import { joinUrl, WidgetError } from '../http.js';

const n = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const seen = (v) => { const t = Date.parse(String(v ?? '')); return Number.isFinite(t) && new Date(t).getUTCFullYear() > 1970 ? new Date(t).toISOString() : ''; };

function folderState(f) {
  if (f.paused) return 'idle';
  if (f.errors > 0 || f.state === 'error' || f.error) return 'error';
  if (f.need > 0 || /sync|scan|clean/.test(f.state)) return 'warn';
  return 'ok';
}
const RANK = { error: 0, warn: 1, ok: 2, idle: 3 };

export default {
  id: 'syncthing',
  name: 'Syncthing',
  category: 'Files & Photos',
  icon: 'syncthing',
  description: 'Syncthing folders and devices: what is in sync, what is behind and who is connected.',
  fields: [
    { key: 'url', label: 'URL', type: 'url', required: true, placeholder: 'http://syncthing:8384' },
    { key: 'apiKey', label: 'API key', type: 'secret', required: true, help: 'Syncthing → Actions → Settings → General → API Key' },
  ],
  views: { folders: 'Folders', devices: 'Devices' },
  sizes: ['small', 'medium', 'large'],
  badge: 'Folders out of sync',
  interval: 120,
  minInterval: 30,
  async fetch({ view, config, secrets, http }) {
    const auth = { type: 'header', name: 'X-API-Key', value: secrets.apiKey };
    const get = async (path, query) => {
      try { return (await http.get(joinUrl(config.url, `rest/${path}`, query), { auth })).data; } catch (e) {
        if (e.status === 401 || e.status === 403) throw new WidgetError('Syncthing did not accept the API key', { status: e.status });
        throw e;
      }
    };
    const folders = await get('config/folders');
    if (!Array.isArray(folders)) throw new WidgetError('Syncthing returned unexpected data');
    // Folder status is Syncthing's expensive call, so it is read for at most 20 folders.
    const list = await Promise.all(folders.slice(0, 20).map(async (f) => {
      const s = f.paused ? null : await get('db/status', { folder: String(f.id) }).catch(() => null);
      const out = {
        label: String(f.label || f.id).slice(0, 80), paused: !!f.paused, state: String(s?.state || (f.paused ? 'paused' : 'unknown')),
        global: n(s?.globalBytes), inSync: n(s?.inSyncBytes), need: n(s?.needBytes), errors: n(s?.pullErrors), error: s?.error ? String(s.error).slice(0, 200) : '',
      };
      out.state = folderState(out);
      return out;
    }));
    list.sort((a, b) => RANK[a.state] - RANK[b.state] || a.label.localeCompare(b.label));
    const behind = list.filter((f) => f.state === 'error' || f.state === 'warn').length;

    let devices = [];
    if (view === 'devices' || view === 'folders') {
      const [cfg, conns, status] = await Promise.all([get('config/devices'), get('system/connections'), get('system/status').catch(() => null)]);
      const c = conns?.connections || {};
      devices = (Array.isArray(cfg) ? cfg : []).filter((d) => d.deviceID !== status?.myID).map((d) => {
        const x = c[d.deviceID] || {};
        const paused = !!(d.paused || x.paused);
        return { name: String(d.name || String(d.deviceID).slice(0, 7)).slice(0, 80), connected: !!x.connected, paused, state: paused ? 'idle' : x.connected ? 'ok' : 'warn' };
      }).sort((a, b) => RANK[a.state] - RANK[b.state] || a.name.localeCompare(b.name));
    }
    const online = devices.filter((d) => d.connected).length;
    return { data: { folders: list, devices: devices.slice(0, 30), behind, online, deviceCount: devices.length }, badge: behind };
  },
  demo() {
    const folders = [
      { label: 'Phone camera', paused: false, state: 'warn', global: 52e9, inSync: 49e9, need: 3e9, errors: 0, error: '' },
      { label: 'Documents', paused: false, state: 'ok', global: 8e9, inSync: 8e9, need: 0, errors: 0, error: '' },
      { label: 'Music', paused: false, state: 'ok', global: 140e9, inSync: 140e9, need: 0, errors: 0, error: '' },
      { label: 'Old laptop', paused: true, state: 'idle', global: 0, inSync: 0, need: 0, errors: 0, error: '' },
    ];
    const devices = [
      { name: 'Pixel', connected: false, paused: false, state: 'warn' },
      { name: 'Laptop', connected: true, paused: false, state: 'ok' },
      { name: 'NAS', connected: true, paused: false, state: 'ok' },
    ];
    return { folders, devices, behind: 1, online: 2, deviceCount: 3 };
  },
};
