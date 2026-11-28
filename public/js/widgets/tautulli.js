// data: activity { streams, direct, transcodes, bandwidth (kbit/s), sessions: [...] } | recent { items: [...] }
import { stats, rows, empty, fmt } from './kit.js';

export function render(body, d, { size, view }) {
  if (view === 'recent') {
    const items = Array.isArray(d.items) ? d.items : [];
    if (!items.length) { body.append(empty('Nothing added recently')); return; }
    body.append(rows(items.map((i) => ({ title: i.title, subtitle: i.subtitle, image: i.image, imageShape: 'poster', right: i.added ? fmt.relTime(i.added * 1000) : '' })), { max: size === 'small' ? 2 : size === 'medium' ? 4 : 8 }));
    return;
  }
  const bw = d.bandwidth != null ? `${fmt.number(d.bandwidth / 1000)} Mbit/s` : '';
  if (size === 'small' || !d.sessions?.length) {
    body.append(stats([{ label: d.streams === 1 ? 'Stream' : 'Streams', value: d.streams, sub: d.streams ? `${d.transcodes} transcoding${bw ? ` · ${bw}` : ''}` : 'Nobody is watching' }]));
    return;
  }
  body.append(stats([{ label: 'Streams', value: d.streams }, { label: 'Transcoding', value: d.transcodes, state: d.transcodes ? 'warn' : undefined }, { label: 'Bandwidth', value: bw || '–' }]));
  body.append(rows(d.sessions.map((s) => ({
    title: s.title, subtitle: [s.subtitle, s.user, s.player].filter(Boolean).join(' · '), image: s.image, imageShape: 'poster',
    progress: s.progress, state: s.paused ? 'warn' : 'ok', right: s.transcode ? 'Transcode' : 'Direct',
  })), { max: size === 'large' ? 8 : 3 }));
}
