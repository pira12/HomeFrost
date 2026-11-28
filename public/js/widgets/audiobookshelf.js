// data: libraries { libraries: [{ name, type, items, authors, duration, size }] } | listening { sessions: [...] }
import { stats, rows, empty, fmt } from './kit.js';

export function render(body, d, { size, view }) {
  if (view === 'listening') {
    const s = Array.isArray(d.sessions) ? d.sessions : [];
    if (!s.length) { body.append(empty('Nobody is listening')); return; }
    body.append(rows(s.map((x) => ({ title: x.title, subtitle: [x.author, x.user].filter(Boolean).join(' · '), progress: x.progress, state: 'ok' })), { max: size === 'small' ? 1 : size === 'medium' ? 3 : 8 }));
    return;
  }
  const libs = Array.isArray(d.libraries) ? d.libraries : [];
  if (!libs.length) { body.append(empty('No libraries')); return; }
  if (size === 'small') {
    body.append(stats(libs.slice(0, 2).map((l) => ({ label: l.name, value: fmt.number(l.items, { compact: true }) }))));
    return;
  }
  body.append(rows(libs.map((l) => ({
    title: l.name, subtitle: [l.type === 'podcast' ? 'Podcasts' : `${fmt.number(l.authors)} authors`, l.duration ? `${Math.round(l.duration / 3600)} h` : '', fmt.bytes(l.size)].filter(Boolean).join(' · '),
    right: `${fmt.number(l.items)} ${l.type === 'podcast' ? 'shows' : 'books'}`,
  })), { max: size === 'large' ? 10 : 4 }));
}
