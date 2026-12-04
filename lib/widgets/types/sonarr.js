import { arrType } from './_arr-common.js';

const ep = (r) => `S${String(r.seasonNumber ?? 0).padStart(2, '0')}E${String(r.episodeNumber ?? 0).padStart(2, '0')}`;
const poster = (id) => (Number.isInteger(id) ? `mediacover/${id}/poster-250.jpg` : null);
const inDays = (n, h = 20) => new Date(Date.now() + n * 86400000 + h * 3600000).toISOString();

export default arrType({
  id: 'sonarr', name: 'Sonarr', api: 'api/v3', noun: 'episodes',
  description: 'Upcoming episodes, the download queue and missing episodes.',
  placeholder: 'http://sonarr:8989',
  library: { path: 'series', page: 'series', poster: (id) => poster(id), title: (r) => r.title, slug: (r) => r.titleSlug,
    subtitle: (r) => [r.year, r.statistics ? `${r.statistics.episodeFileCount ?? 0}/${r.statistics.episodeCount ?? 0} episodes` : ''].filter(Boolean).join(' · ') },
  searchDemo: [{ title: 'Severance', subtitle: '2022 · 19/19 episodes' }, { title: 'Andor', subtitle: '2022 · 24/24 episodes' }, { title: 'The Bear', subtitle: '2022 · 38/38 episodes' }, { title: 'Dune: Prophecy', subtitle: '2024 · 6/6 episodes' }],
  calendarQuery: { includeSeries: true },
  queueQuery: { includeSeries: true, includeEpisode: true },
  calendarItem: (r) => r && r.series ? {
    title: r.series.title, subtitle: `${ep(r)} · ${r.title || 'TBA'}`, date: r.airDateUtc || r.airDate || '',
    hasFile: !!r.hasFile, imagePath: poster(r.seriesId ?? r.series.id),
  } : null,
  queueItem: (r) => ({
    title: r.series?.title, subtitle: r.episode ? `${ep(r.episode)} · ${r.episode.title || ''}`.replace(/ · $/, '') : '',
    imagePath: poster(r.seriesId ?? r.series?.id),
  }),
  demo: {
    upcoming: {
      total: 6, items: [
        { title: 'Severance', subtitle: 'S03E04 · Cold Harbor', date: inDays(0, 3), hasFile: false, image: null },
        { title: 'Andor', subtitle: 'S02E07 · Harvest', date: inDays(1), hasFile: false, image: null },
        { title: 'The Bear', subtitle: 'S04E02 · Dishes', date: inDays(2), hasFile: false, image: null },
        { title: 'Slow Horses', subtitle: 'S05E03 · Dead Letters', date: inDays(3), hasFile: false, image: null },
        { title: 'Foundation', subtitle: 'S03E06 · The Mule', date: inDays(5), hasFile: false, image: null },
        { title: 'Silo', subtitle: 'S02E09 · The Flamekeeper', date: inDays(6), hasFile: false, image: null },
      ],
    },
    queue: {
      total: 4, items: [
        { title: 'Severance', subtitle: 'S03E03 · Who Is Alive?', state: 'ok', status: 'downloading', progress: 0.62, timeleft: 540, image: null },
        { title: 'Andor', subtitle: 'S02E06 · Messenger', state: 'ok', status: 'downloading', progress: 0.18, timeleft: 1500, image: null },
        { title: 'The Bear', subtitle: 'S04E01 · Tomorrow', state: 'warn', status: 'warning', progress: 0.95, timeleft: null, image: null },
        { title: 'Silo', subtitle: 'S02E08 · Solo', state: 'idle', status: 'queued', progress: 0, timeleft: null, image: null },
      ],
    },
    overview: {
      missing: 37, queued: 4, downloading: 2, problems: 1, issues: 0, noun: 'episodes',
      disks: [{ label: '/tv', free: 1.4e12, total: 8e12 }, { label: '/downloads', free: 210e9, total: 1e12 }],
    },
  },
});
