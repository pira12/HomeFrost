// SABnzbd API: https://sabnzbd.org/wiki/configuration/5.1/api  (mode=queue&output=json&apikey=...)
import { joinUrl, WidgetError } from '../http.js';
import { pauseResume } from '../actions.js';
import { VIEWS, SIZES, num, unexpected, clamp01, clockToSeconds, sortItems, trimName } from './_downloads.js';

const DENIED = () => new WidgetError('Access denied: check the API key', { status: 401 });
const ACTIVE = new Set(['Downloading', 'Fetching', 'Grabbing']);
const GB = 1024 ** 3;

async function queue(ctx, limit) {
  const res = await ctx.http.get(joinUrl(ctx.config.url, 'api', { mode: 'queue', output: 'json', limit }), { as: 'text', auth: { type: 'query', name: 'apikey', value: ctx.secrets.apiKey } });
  let d = res.data;
  const text = typeof d === 'string' ? d : '';
  if (typeof d === 'string') { try { d = JSON.parse(d); } catch { d = null; } }
  const err = String((d && d.error) || (d === null ? text : '') || '');
  if (/api key|not authori[sz]ed|incorrect|required/i.test(err)) throw DENIED();
  if (!d || typeof d.queue !== 'object' || d.queue === null || !Array.isArray(d.queue.slots)) throw unexpected('SABnzbd');
  return d.queue;
}

async function mode(ctx, query) {
  const res = await ctx.http.get(joinUrl(ctx.config.url, 'api', { ...query, output: 'json' }), { as: 'text', auth: { type: 'query', name: 'apikey', value: ctx.secrets.apiKey } });
  let d = res.data;
  if (typeof d === 'string') { try { d = JSON.parse(d); } catch { d = null; } }
  if (d && /api key|not authori[sz]ed|incorrect|required/i.test(String(d.error || ''))) throw DENIED();
  if (!d || d.status === false) throw unexpected('SABnzbd');
}

export default {
  id: 'sabnzbd',
  name: 'SABnzbd',
  category: 'Downloads',
  icon: 'sabnzbd',
  description: 'Usenet download speed, queue and progress.',
  fields: [
    { key: 'url', label: 'URL', type: 'url', required: true, placeholder: 'http://192.168.1.10:8080', help: 'Address of SABnzbd (include a URL base such as /sabnzbd if you set one).' },
    { key: 'apiKey', label: 'API key', type: 'secret', required: true, help: 'SABnzbd → Config → General → Security → API Key.' },
  ],
  views: VIEWS,
  sizes: SIZES,
  badge: 'Downloads in progress',
  interval: 15,
  // mode=pause / resume; a timed pause is config set_pause, which resumes by itself
  actions: pauseResume({
    what: 'downloads',
    pause: (ctx, minutes) => (minutes ? mode(ctx, { mode: 'config', name: 'set_pause', value: minutes }) : mode(ctx, { mode: 'pause' })),
    resume: (ctx) => mode(ctx, { mode: 'resume' }),
  }),
  async fetch(ctx) {
    const q = await queue(ctx, ctx.view === 'overview' ? 1 : 50);
    const paused = q.paused === true;
    const down = paused ? 0 : (num(q.kbpersec) ?? 0) * 1024;
    const downloading = q.slots.filter((s) => ACTIVE.has(s.status));
    const active = paused ? 0 : downloading.length;
    if (ctx.view === 'overview') {
      const free = num(q.diskspace1);
      return { data: { down, up: null, active, total: num(q.noofslots_total), free: free === null ? null : Math.round(free * GB) }, badge: active };
    }
    const items = sortItems(q.slots.map((s) => {
      const isActive = !paused && ACTIVE.has(s.status);
      return {
        name: trimName(s.filename),
        progress: clamp01((num(s.percentage) || 0) / 100),
        down: isActive && downloading.length === 1 ? down : null,
        up: null,
        eta: isActive ? clockToSeconds(s.timeleft) : null,
        state: isActive ? 'ok' : 'idle',
      };
    }));
    return { data: { down, up: null, active, items }, badge: active };
  },
  demo(view) {
    if (view === 'overview') return { down: 8800000, up: null, active: 1, total: 4, free: 550000000000 };
    return {
      down: 8800000, up: null, active: 1,
      items: [
        { name: 'Some.Show.S01E01.1080p.WEB-DL', progress: 0.58, down: 8800000, up: null, eta: 205, state: 'ok' },
        { name: 'Another.Movie.2026.2160p', progress: 0, down: null, up: null, eta: null, state: 'idle' },
        { name: 'Documentary.S03E02.720p', progress: 0, down: null, up: null, eta: null, state: 'idle' },
      ],
    };
  },
};
