// Fixtures follow the Lidarr v1 API: https://lidarr.audio/docs/api/ (OpenAPI: https://github.com/Lidarr/Lidarr/blob/develop/src/Lidarr.Api.V1/openapi.json)
// calendar (includeArtist), queue, queue/status, wanted/missing, diskspace, health, mediacover/album/{id}/cover-250.jpg.
import type from '../../lib/widgets/types/lidarr.js';
import { arrSuite } from './_arr-helpers.js';

arrSuite(type, 'lidarr', 'api/v1', {
  first: { title: 'Tame Impala', subtitle: 'Deadbeat' }, imagePath: 'mediacover/album/55/cover-250.jpg', count: 1,
  queueTotal: 1, queueFirst: { title: 'Tame Impala', subtitle: 'Deadbeat', progress: 0.81, timeleft: 210 },
  missing: 58,
});
