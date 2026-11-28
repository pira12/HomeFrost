// Sample data used when DEMO=1, so the UI can be tried without Docker or TrueNAS.
const d = (name, title, group, port, state = 'running', extra = {}) => ({
  id: `docker:${name}`, source: 'docker', title, description: '', url: `http://{host}:${port}`,
  icon: '', iconCandidates: [name], group, state, version: '', upgrade: false, ...extra,
});

export const demoApps = () => [
  d('plex', 'Plex', 'Media', 32400, 'running', { description: 'Movies & TV' }),
  d('jellyfin', 'Jellyfin', 'Media', 8096),
  d('sonarr', 'Sonarr', 'Media', 8989, 'running', { upgrade: true }),
  d('radarr', 'Radarr', 'Media', 7878),
  d('prowlarr', 'Prowlarr', 'Media', 9696),
  d('qbittorrent', 'qBittorrent', 'Media', 8080, 'stopped'),
  d('immich', 'Immich', 'Files & Photos', 2283, 'running', { description: 'Photo backup' }),
  d('nextcloud', 'Nextcloud', 'Files & Photos', 9001),
  d('syncthing', 'Syncthing', 'Files & Photos', 8384),
  d('home-assistant', 'Home Assistant', 'Home & IoT', 8123),
  d('zigbee2mqtt', 'Zigbee2MQTT', 'Home & IoT', 8099, 'error'),
  d('adguard-home', 'AdGuard Home', 'Network', 3003),
  d('nginx-proxy-manager', 'Nginx Proxy Manager', 'Network', 81),
  d('uptime-kuma', 'Uptime Kuma', 'Monitoring', 3001),
  d('grafana', 'Grafana', 'Monitoring', 3000),
  d('vaultwarden', 'Vaultwarden', 'Tools', 8222),
];

export const demoBookmarks = () => [
  { id: 'demo-bm-1', name: 'Daily', page: '', order: 0, links: [
    { title: 'Hacker News', url: 'https://news.ycombinator.com', icon: '' },
    { title: 'GitHub', url: 'https://github.com', icon: 'github' },
    { title: 'Router', url: 'http://192.168.1.1', icon: '' },
  ] },
  { id: 'demo-bm-2', name: 'Docs', page: '', order: 1, links: [
    { title: 'Docker docs', url: 'https://docs.docker.com', icon: 'docker' },
    { title: 'Proxmox wiki', url: 'https://pve.proxmox.com/wiki', icon: 'proxmox' },
    { title: 'Home Assistant docs', url: 'https://www.home-assistant.io/docs/', icon: 'home-assistant' },
  ] },
];
