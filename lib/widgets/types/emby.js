import { makeMediaServer } from './_jellyfin-common.js';
import { joinUrl } from '../http.js';
import { mediaDemo, mediaSearchDemo } from './_media-demo.js';

export default makeMediaServer({
  id: 'emby', name: 'Emby', icon: 'emby', prefix: '/emby',
  description: 'Who is watching what, library counts and recent additions.',
  keyHelp: 'Emby → Settings (gear) → Advanced → API Keys → New API Key.',
  demo: mediaDemo,
  searchDemo: mediaSearchDemo,
  link: (base, item, server) => joinUrl(base, '/web/index.html') + `#!/item?id=${item}${server ? `&serverId=${server}` : ''}`,
});
