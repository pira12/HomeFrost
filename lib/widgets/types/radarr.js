import { arrType } from './_arr-common.js';

const poster = (id) => (Number.isInteger(id) ? `mediacover/${id}/poster-250.jpg` : null);
const inDays = (n) => new Date(Date.now() + n * 86400000).toISOString();

// A movie can have up to three release dates; show the first one inside the calendar window.
function releaseOf(r, start) {
  const kinds = [['digitalRelease', 'Digital'], ['physicalRelease', 'Physical'], ['inCinemas', 'In cinemas']];
  const found = kinds.filter(([k]) => r[k]).map(([k, label]) => ({ date: r[k], label }));
  if (!found.length) return null;
  found.sort((a, b) => a.date.localeCompare(b.date));
  const today = new Date(start).toISOString().slice(0, 10);
  return found.find((f) => f.date.slice(0, 10) >= today) || found[found.length - 1];
}

export default arrType({
  id: 'radarr', name: 'Radarr', api: 'api/v3', noun: 'movies',
  description: 'Upcoming movie releases, the download queue and missing movies.',
  placeholder: 'http://radarr:7878',
  library: { path: 'movie', page: 'movie', poster: (id) => poster(id), title: (r) => r.title, slug: (r) => r.titleSlug ?? (r.tmdbId ? String(r.tmdbId) : ''),
    subtitle: (r) => [r.year, r.hasFile ? 'Downloaded' : r.monitored ? 'Wanted' : ''].filter(Boolean).join(' · ') },
  searchDemo: [{ title: 'Dune', subtitle: '2021 · Downloaded' }, { title: 'Dune: Part Two', subtitle: '2024 · Downloaded' }, { title: 'Arrival', subtitle: '2016 · Downloaded' }, { title: 'Past Lives', subtitle: '2023 · Wanted' }],
  calendarQuery: {},
  queueQuery: { includeMovie: true },
  calendarItem: (r, start) => {
    const rel = r && releaseOf(r, start);
    return rel ? {
      title: r.title, subtitle: [r.year, rel.label].filter(Boolean).join(' · '), date: rel.date,
      hasFile: !!r.hasFile, imagePath: poster(r.id),
    } : null;
  },
  queueItem: (r) => ({
    title: r.movie?.title, subtitle: r.movie?.year ? String(r.movie.year) : '', imagePath: poster(r.movieId ?? r.movie?.id),
  }),
  demo: {
    upcoming: {
      total: 5, items: [
        { title: 'Dune: Part Three', subtitle: '2026 · Digital', date: inDays(1), hasFile: false, image: null },
        { title: 'The Brutalist', subtitle: '2024 · Physical', date: inDays(2), hasFile: false, image: null },
        { title: 'Sinners', subtitle: '2025 · Digital', date: inDays(4), hasFile: false, image: null },
        { title: 'Project Hail Mary', subtitle: '2026 · In cinemas', date: inDays(6), hasFile: false, image: null },
        { title: 'Nosferatu', subtitle: '2024 · Physical', date: inDays(9), hasFile: false, image: null },
      ],
    },
    queue: {
      total: 3, items: [
        { title: 'Dune: Part Two', subtitle: '2024', state: 'ok', status: 'downloading', progress: 0.74, timeleft: 780, image: null },
        { title: 'Challengers', subtitle: '2024', state: 'ok', status: 'downloading', progress: 0.33, timeleft: 2400, image: null },
        { title: 'Anora', subtitle: '2024', state: 'error', status: 'failed', progress: 0.5, timeleft: null, image: null },
      ],
    },
    overview: {
      missing: 12, queued: 3, downloading: 2, problems: 1, issues: 1, noun: 'movies',
      disks: [{ label: '/movies', free: 2.9e12, total: 12e12 }, { label: '/downloads', free: 210e9, total: 1e12 }],
    },
  },
});
