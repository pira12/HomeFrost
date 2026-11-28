// Frigate NVR (https://frigate.video): cameras, detector speed and the latest detections.
// The unauthenticated port (5000) needs no login; the authenticated one (8971) needs a Frigate user.
import { WidgetError, joinUrl } from '../http.js';
import { text, num } from '../sanitize.js';

export function camerasOf(stats) {
  // Frigate 0.12+ nests cameras under `cameras`; older versions put them at the top level.
  const src = stats && typeof stats.cameras === 'object' && stats.cameras ? stats.cameras : stats || {};
  return Object.entries(src)
    .filter(([, c]) => c && typeof c === 'object' && 'camera_fps' in c)
    .map(([name, c]) => ({ name: text(name, 60), fps: num(c.camera_fps), detect: num(c.detection_fps), skipped: num(c.skipped_fps), online: num(c.camera_fps) > 0 }));
}

export default {
  id: 'frigate',
  name: 'Frigate',
  category: 'Home & Monitoring',
  icon: 'frigate',
  description: 'Camera status, detector speed and the latest detections.',
  fields: [
    { key: 'url', label: 'URL', type: 'url', required: true, placeholder: 'http://192.168.1.2:5000', help: 'Port 5000 needs no login. For the authenticated port (8971) add a Frigate user below.' },
    { key: 'username', label: 'Username', type: 'text' },
    { key: 'password', label: 'Password', type: 'secret' },
  ],
  views: { cameras: 'Cameras', events: 'Latest detections' },
  sizes: ['small', 'medium', 'large'],
  badge: 'Cameras offline',
  interval: 30,
  async fetch({ view, config, secrets, http, image }) {
    if (config.username) {
      // sets the frigate_token cookie in this widget's cookie jar
      await http.post(joinUrl(config.url, 'api/login'), { user: config.username, password: secrets.password ?? '' }, { as: 'text' });
    }
    const stats = (await http.get(joinUrl(config.url, 'api/stats'))).data;
    if (!stats || typeof stats !== 'object') throw new WidgetError('Frigate returned unexpected data');
    const cameras = camerasOf(stats);
    const offline = cameras.filter((c) => !c.online).length;
    if (view === 'events') {
      const ev = (await http.get(joinUrl(config.url, 'api/events', { limit: 8 }))).data;
      if (!Array.isArray(ev)) throw new WidgetError('Frigate returned unexpected data');
      return { data: { events: ev.slice(0, 8).map((e) => ({
        label: text(e.label, 40), camera: text(e.camera, 60), start: num(e.start_time), score: num(e.data?.top_score ?? e.top_score),
        image: e.id ? image(joinUrl(config.url, `api/events/${encodeURIComponent(e.id)}/thumbnail.jpg`)) : null,
      })) }, badge: offline };
    }
    const detectors = Object.entries(stats.detectors || {}).map(([name, d]) => ({ name: text(name, 40), speed: num(d?.inference_speed) }));
    return { data: { cameras, detectors, version: text(stats.service?.version, 30), uptime: num(stats.service?.uptime) }, badge: offline };
  },
  demo(view) {
    if (view === 'events') return { events: [
      { label: 'person', camera: 'front_door', start: Date.now() / 1000 - 300, score: 0.87, image: null },
      { label: 'car', camera: 'driveway', start: Date.now() / 1000 - 3600, score: 0.91, image: null },
      { label: 'cat', camera: 'garden', start: Date.now() / 1000 - 7200, score: 0.78, image: null },
    ] };
    return { version: '0.16.2', uptime: 864000, detectors: [{ name: 'coral', speed: 8.4 }], cameras: [
      { name: 'front_door', fps: 5, detect: 1.2, skipped: 0, online: true }, { name: 'driveway', fps: 5, detect: 0.4, skipped: 0, online: true },
      { name: 'garden', fps: 0, detect: 0, skipped: 0, online: false },
    ] };
  },
};
