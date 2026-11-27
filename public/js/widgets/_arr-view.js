// Shared renderer for Sonarr, Radarr and Lidarr. `labels` holds the per-service wording.
import { stats, meter, rows, empty, fmt, el } from './kit.js';

const MAX = { small: 0, medium: 4, large: 8 };

function when(iso) {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return '';
  const d = new Date(t);
  const startOf = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const days = Math.round((startOf(d) - startOf(new Date())) / 86400000);
  const hasTime = /T\d\d:\d\d/.test(iso) && !/T00:00:00/.test(iso);
  const time = hasTime ? d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : '';
  const label = days === 0 ? 'Today' : days === 1 ? 'Tomorrow' : days > 1 && days < 7 ? d.toLocaleDateString([], { weekday: 'short' }) : d.toLocaleDateString([], { month: 'short', day: 'numeric' });
  return time && days >= 0 && days < 7 ? `${label} ${time}` : label;
}

export function makeRenderer(labels) {
  return function render(body, data, { size, view }) {
    const n = MAX[size] ?? 4;
    if (view === 'queue') {
      const items = data.items || [];
      if (!items.length) return body.append(empty('Nothing downloading'));
      if (size === 'small') {
        const active = items.filter((i) => i.state !== 'idle').length;
        const warn = items.some((i) => i.state === 'error') ? 'error' : items.some((i) => i.state === 'warn') ? 'warn' : undefined;
        return body.append(stats([{ label: 'In queue', value: fmt.number(data.total), sub: `${active} active`, state: warn }]));
      }
      return body.append(rows(items.map((i) => ({
        image: i.image, imageShape: 'poster', title: i.title, subtitle: i.subtitle, state: i.state, progress: i.progress,
        right: i.timeleft != null ? fmt.duration(i.timeleft) : i.status || '',
      })), { max: n }));
    }
    if (view === 'upcoming') {
      const items = data.items || [];
      if (!items.length) return body.append(empty(labels.none));
      if (size === 'small') {
        const first = items[0];
        return body.append(stats([{ label: labels.soon, value: fmt.number(items.length), sub: `Next: ${first.title}` }]));
      }
      return body.append(rows(items.map((i) => ({
        image: i.image, imageShape: 'poster', title: i.title, subtitle: i.subtitle, right: when(i.date), state: i.hasFile ? 'ok' : undefined,
      })), { max: n }));
    }
    // overview
    const items = [{ label: `Missing ${data.noun || ''}`.trim(), value: fmt.number(data.missing), state: data.missing > 0 ? 'warn' : 'ok' }];
    if (data.queued != null) items.push({ label: 'In queue', value: fmt.number(data.queued), state: data.problems ? 'warn' : undefined });
    if (size === 'small') return body.append(stats(items.slice(0, 2)));
    if (data.issues) items.push({ label: 'Health issues', value: fmt.number(data.issues), state: 'warn' });
    body.append(stats(items));
    const disks = (data.disks || []).slice(0, size === 'large' ? 4 : 2);
    if (disks.length) {
      const list = el('div', 'w-arr-disks');
      for (const d of disks) {
        const used = d.total - d.free;
        list.append(meter({ label: `${d.label || 'Disk'} · ${fmt.bytes(d.free)} free`, value: Math.round(used / d.total * 100), max: 100, unit: '%', state: d.free / d.total < 0.1 ? 'error' : d.free / d.total < 0.2 ? 'warn' : 'ok' }));
      }
      body.append(list);
    }
  };
}

