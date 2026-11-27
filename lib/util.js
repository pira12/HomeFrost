export const slugify = (s) => String(s || '').toLowerCase()
  .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');

export const prettify = (s) => String(s || '')
  .replace(/[-_.]+/g, ' ').trim()
  .replace(/\b\w/g, (m) => m.toUpperCase());

const GROUPS = {
  Media: ['plex', 'jellyfin', 'emby', 'sonarr', 'radarr', 'lidarr', 'readarr', 'prowlarr', 'bazarr', 'overseerr',
    'jellyseerr', 'tautulli', 'qbittorrent', 'transmission', 'sabnzbd', 'nzbget', 'deluge', 'navidrome', 'audiobookshelf',
    'kavita', 'komga', 'calibre-web', 'tdarr', 'handbrake'],
  'Home & IoT': ['home-assistant', 'homeassistant', 'node-red', 'nodered', 'zigbee2mqtt', 'esphome', 'mosquitto', 'frigate', 'scrypted'],
  Network: ['pihole', 'pi-hole', 'adguard', 'adguardhome', 'adguard-home', 'nginx-proxy-manager', 'traefik', 'wireguard',
    'wg-easy', 'tailscale', 'unifi', 'unifi-controller', 'caddy', 'cloudflared'],
  Monitoring: ['grafana', 'prometheus', 'uptime-kuma', 'netdata', 'glances', 'portainer', 'dozzle', 'scrutiny', 'speedtest-tracker', 'influxdb'],
  'Files & Photos': ['nextcloud', 'immich', 'syncthing', 'photoprism', 'paperless-ngx', 'paperless', 'filebrowser', 'seafile', 'minio'],
  Tools: ['vaultwarden', 'bitwarden', 'gitea', 'forgejo', 'code-server', 'n8n', 'mealie', 'actual', 'firefly-iii', 'stirling-pdf', 'it-tools', 'ollama', 'open-webui'],
};

export function guessGroup(slugs) {
  for (const s of slugs) for (const [g, list] of Object.entries(GROUPS)) if (list.includes(s)) return g;
  return 'Apps';
}
