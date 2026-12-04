import { makeMediaServer } from './_jellyfin-common.js';
import { joinUrl } from '../http.js';
import { mediaDemo, mediaSearchDemo } from './_media-demo.js';

export default makeMediaServer({
  id: 'jellyfin', name: 'Jellyfin', icon: 'jellyfin', prefix: '',
  description: 'Who is watching what, library counts and recent additions.',
  keyHelp: 'Jellyfin → Dashboard → API Keys → add a key.',
  demo: mediaDemo,
  searchDemo: mediaSearchDemo,
  link: (base, item, server) => joinUrl(base, '/web/') + `#/details?id=${item}${server ? `&serverId=${server}` : ''}`,
});
