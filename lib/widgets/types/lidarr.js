import { arrType } from './_arr-common.js';

const inDays = (n) => new Date(Date.now() + n * 86400000).toISOString();
const cover = (id) => (Number.isInteger(id) ? `mediacover/album/${id}/cover-250.jpg` : null);

export default arrType({
  id: 'lidarr', name: 'Lidarr', api: 'api/v1', noun: 'albums',
  description: 'Upcoming album releases, the download queue and missing albums.',
  placeholder: 'http://lidarr:8686',
  library: { path: 'artist', page: 'artist', poster: (id) => `mediacover/artist/${id}/poster-250.jpg`, title: (r) => r.artistName, slug: (r) => r.foreignArtistId,
    subtitle: (r) => (r.statistics ? `${r.statistics.albumCount ?? 0} albums` : '') },
  searchDemo: [{ title: 'Radiohead', subtitle: '9 albums' }, { title: 'Tame Impala', subtitle: '4 albums' }, { title: 'Four Tet', subtitle: '11 albums' }],
  calendarQuery: { includeArtist: true },
  queueQuery: { includeArtist: true, includeAlbum: true },
  calendarItem: (r) => r ? {
    title: r.artist?.artistName || r.title, subtitle: r.artist?.artistName ? r.title : '', date: r.releaseDate || '',
    hasFile: (r.statistics?.trackFileCount || 0) > 0, imagePath: cover(r.id),
  } : null,
  queueItem: (r) => ({
    title: r.artist?.artistName, subtitle: r.album?.title || '', imagePath: cover(r.albumId ?? r.album?.id),
  }),
  demo: {
    upcoming: {
      total: 4, items: [
        { title: 'Radiohead', subtitle: 'Kid A Mnesia (Reissue)', date: inDays(1), hasFile: false, image: null },
        { title: 'Tame Impala', subtitle: 'Deadbeat', date: inDays(3), hasFile: false, image: null },
        { title: 'Four Tet', subtitle: 'Three', date: inDays(5), hasFile: false, image: null },
        { title: 'Mount Kimbie', subtitle: 'The Sunset Violent', date: inDays(10), hasFile: false, image: null },
      ],
    },
    queue: {
      total: 3, items: [
        { title: 'Boards of Canada', subtitle: 'Music Has the Right to Children', state: 'ok', status: 'downloading', progress: 0.81, timeleft: 210, image: null },
        { title: 'Burial', subtitle: 'Untrue', state: 'ok', status: 'downloading', progress: 0.4, timeleft: 600, image: null },
        { title: 'Aphex Twin', subtitle: 'Syro', state: 'idle', status: 'paused', progress: 0.1, timeleft: null, image: null },
      ],
    },
    overview: {
      missing: 58, queued: 3, downloading: 2, problems: 0, issues: 0, noun: 'albums',
      disks: [{ label: '/music', free: 900e9, total: 4e12 }],
    },
  },
});
