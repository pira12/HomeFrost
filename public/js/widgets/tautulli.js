// data: activity { streams, direct, transcodes, bandwidth (kbit/s), sessions: [...] } | recent { items: [...] }
import { stats, rows, empty, fmt } from './kit.js';
import { t } from '../i18n.js';

export function render(body, d, { size, view }) {
  if (view === 'recent') {
    const items = Array.isArray(d.items) ? d.items : [];
    if (!items.length) { body.append(empty(t('Nothing added recently'))); return; }
    body.append(rows(items.map((i) => ({ title: i.title, subtitle: i.subtitle, image: i.image, imageShape: 'poster', right: i.added ? fmt.relTime(i.added * 1000) : '' })), { max: size === 'small' ? 2 : size === 'medium' ? 4 : 8 }));
    return;
  }
  const bw = d.bandwidth != null ? `${fmt.number(d.bandwidth / 1000)} Mbit/s` : '';
  if (size === 'small' || !d.sessions?.length) {
    body.append(stats([{ label: d.streams === 1 ? t('Stream') : t('Streams'), value: d.streams, sub: d.streams ? `${t('{n} transcoding', { n: d.transcodes })}${bw ? ` · ${bw}` : ''}` : t('Nobody is watching') }]));
    return;
  }
  body.append(stats([{ label: t('Streams'), value: d.streams }, { label: t('Transcoding'), value: d.transcodes, state: d.transcodes ? 'warn' : undefined }, { label: t('Bandwidth'), value: bw || '–' }]));
  body.append(rows(d.sessions.map((s) => ({
    title: s.title, subtitle: [s.subtitle, s.user, s.player].filter(Boolean).join(' · '), image: s.image, imageShape: 'poster',
    progress: s.progress, state: s.paused ? 'warn' : 'ok', right: s.transcode ? t('Transcode') : t('Direct'),
  })), { max: size === 'large' ? 8 : 3 }));
}
