import { makeMediaServer } from './_jellyfin-common.js';
import { joinUrl } from '../http.js';
import { mediaDemo, mediaSearchDemo } from './_media-demo.js';

// The current Jellyfin auth header. The legacy X-Emby-Token header and api_key parameter can be off (EnableLegacyAuthorization),
// and then every request with them is answered 401. Quotes and backslashes can't be part of a key, so they're dropped.
export const jellyfinAuth = (key) => ({ Authorization: `MediaBrowser Token="${String(key ?? '').replace(/["\\]/g, '')}"` });

export default makeMediaServer({
  id: 'jellyfin', name: 'Jellyfin', icon: 'jellyfin', prefix: '', auth: jellyfinAuth,
  description: 'Who is watching what, library counts and recent additions.',
  keyHelp: 'Jellyfin → Dashboard → API Keys → add a key.',
  demo: mediaDemo,
  searchDemo: mediaSearchDemo,
  link: (base, item, server) => joinUrl(base, '/web/') + `#/details?id=${item}${server ? `&serverId=${server}` : ''}`,
});
