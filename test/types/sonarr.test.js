// Fixtures follow the Sonarr v3 API: https://sonarr.tv/docs/api/ (OpenAPI: https://github.com/Sonarr/Sonarr/blob/develop/src/Sonarr.Api.V3/openapi.json)
// calendar, queue, queue/status, wanted/missing, diskspace, health, mediacover/{id}/poster-250.jpg.
import type from '../../lib/widgets/types/sonarr.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { arrSuite, arrRoutes, ctxFor, fx } from './_arr-helpers.js';

arrSuite(type, 'sonarr', 'api/v3', {
  // Sorted by air date: Andor (Nov 29) comes before Severance (Dec 2).
  first: { title: 'Andor', subtitle: 'S02E07 · Harvest' }, imagePath: 'mediacover/9/poster-250.jpg', count: 2,
  queueTotal: 3, queueFirst: { title: 'Severance', subtitle: 'S03E03 · Who Is Alive?', progress: 0.62, timeleft: 540 }, queueSecondState: 'warn',
  missing: 37,
});

test('sonarr: calendar records without series are skipped', async () => {
  const cal = fx('sonarr', 'calendar');
  const orphan = { ...cal[0], series: undefined, seriesId: undefined };
  const routes = Object.fromEntries(Object.entries(arrRoutes('sonarr', 'api/v3')).map(([k, v]) => [k.replace('/api/v3/', '/base/api/v3/'), v]));
  routes['GET /base/api/v3/calendar'] = { data: [orphan, ...cal] };
  const { data } = await ctxFor(type, 'upcoming', routes).run();
  assert.equal(data.items.length, cal.length);
  assert.equal(data.total, cal.length + 1);
});
