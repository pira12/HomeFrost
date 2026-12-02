// Shared renderer for Jellyfin, Emby and Plex.
// now-playing: { streams, sessions: [{ user, device, title, subtitle, image, progress, remaining, state, method }] }
// library: { counts: [{ label, value }] }   recent: { items: [{ title, subtitle, image, added }] }
import { stats, rows, empty, fmt } from './kit.js';
import { t } from '../i18n.js';

const MAX = { small: 1, medium: 3, large: 6 };

export function render(body, data, { size, view }) {
  if (view === 'library') {
    const c = data.counts || [];
    if (!c.length) { body.append(empty(t('No libraries'))); return; }
    body.append(stats(c.slice(0, size === 'small' ? 2 : 4).map((x) => ({ label: x.label, value: fmt.number(x.value) }))));
    return;
  }
  if (view === 'recent') {
    const items = data.items || [];
    if (!items.length) { body.append(empty(t('Nothing added yet'))); return; }
    body.append(rows(items.map((i) => ({
      image: i.image, imageShape: 'poster', title: i.title, subtitle: i.subtitle,
      right: i.added ? fmt.relTime(i.added) : '',
    })), { max: size === 'small' ? 1 : size === 'medium' ? 3 : 8 }));
    return;
  }
  const s = data.sessions || [];
  if (!s.length) { body.append(empty(t('Nothing playing'))); return; }
  if (size === 'small') {
    const paused = s.filter((x) => x.state !== 'playing').length;
    body.append(stats([{ label: s.length === 1 ? t('Stream') : t('Streams'), value: s.length, sub: paused ? t('{n} paused', { n: paused }) : s.some((x) => x.method === 'Transcode') ? t('transcoding') : t('direct play') }]));
    return;
  }
  body.append(rows(s.map((x) => ({
    image: x.image, imageShape: 'poster', title: x.title,
    subtitle: [x.subtitle, x.device ? t('{user} on {device}', { user: x.user, device: x.device }) : x.user].filter(Boolean).join(' · '),
    right: (x.state === 'paused' ? t('Paused · ') : x.state === 'buffering' ? t('Buffering · ') : '') + x.method,
    progress: x.progress,
    state: x.state === 'playing' ? 'ok' : 'warn',
  })), { max: MAX[size] || 3 }));
}
