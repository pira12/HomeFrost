// Believable demo data shared by the media playback widgets.
export function mediaDemo(view) {
  const ago = (h) => new Date(Date.now() - h * 3600_000).toISOString();
  if (view === 'library') return { counts: [{ label: 'Movies', value: 1284 }, { label: 'Series', value: 142 }, { label: 'Episodes', value: 6731 }] };
  if (view === 'recent') {
    return { items: [
      { title: 'Severance', subtitle: 'S2E4 · Woe\'s Hollow', image: null, added: ago(3) },
      { title: 'Dune: Part Two', subtitle: '2024', image: null, added: ago(20) },
      { title: 'Andor', subtitle: 'S1E9 · Nobody\'s Listening!', image: null, added: ago(31) },
      { title: 'Past Lives', subtitle: '2023', image: null, added: ago(52) },
      { title: 'The Bear', subtitle: 'S3E1 · Tomorrow', image: null, added: ago(70) },
      { title: 'Arrival', subtitle: '2016', image: null, added: ago(96) },
    ] };
  }
  return { streams: 3, sessions: [
    { user: 'maya', device: 'Living Room TV', title: 'Severance', subtitle: 'S2E3 · Who Is Alive?', image: null, progress: 0.42, remaining: 1860, state: 'playing', method: 'Direct play' },
    { user: 'jonas', device: 'iPhone', title: 'Dune: Part Two', subtitle: '2024', image: null, progress: 0.18, remaining: 6600, state: 'playing', method: 'Transcode' },
    { user: 'sam', device: 'Firefox', title: 'The Bear', subtitle: 'S3E5 · Ice Chips', image: null, progress: 0.77, remaining: 780, state: 'paused', method: 'Direct stream' },
  ] };
}

// What the command palette finds in a media library in demo mode.
export const mediaSearchDemo = [
  { title: 'Dune', subtitle: 'Movie · 2021' }, { title: 'Dune: Part Two', subtitle: 'Movie · 2024' },
  { title: 'Severance', subtitle: 'Series · 2022' }, { title: 'The Bear', subtitle: 'Series · 2022' },
  { title: 'Arrival', subtitle: 'Movie · 2016' }, { title: 'Past Lives', subtitle: 'Movie · 2023' }, { title: 'Andor', subtitle: 'Series · 2022' },
];
