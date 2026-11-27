// Fixtures follow the Radarr v3 API: https://radarr.video/docs/api/ (OpenAPI: https://github.com/Radarr/Radarr/blob/develop/src/Radarr.Api.V3/openapi.json)
// calendar, queue (includeMovie), queue/status, wanted/missing, diskspace, health, mediacover/{id}/poster-250.jpg.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type from '../../lib/widgets/types/radarr.js';
import { arrSuite, arrRoutes, ctxFor } from './_arr-helpers.js';

arrSuite(type, 'radarr', 'api/v3', {
  // Fixture dates are in 2099 so they stay in the future; sorted by date, Old Cinema Only (Nov 30) precedes Dune (Dec 2).
  first: { title: 'Old Cinema Only', subtitle: '2025 · In cinemas' }, imagePath: 'mediacover/22/poster-250.jpg', count: 2,
  queueTotal: 2, queueFirst: { title: 'Dune: Part Two', subtitle: '2024', progress: 0.75, timeleft: 780 }, queueSecondState: 'error',
  missing: 12,
});

test('radarr: shows the first release date inside the window', async () => {
  const routes = Object.fromEntries(Object.entries(arrRoutes('radarr', 'api/v3')).map(([k, v]) => [k.replace('/api/', '/base/api/'), v]));
  const soon = new Date(Date.now() + 2 * 86400000).toISOString();
  const later = new Date(Date.now() + 9 * 86400000).toISOString();
  routes['GET /base/api/v3/calendar'] = { data: [{ id: 5, title: 'X', year: 2026, inCinemas: later, digitalRelease: soon }] };
  const { data } = await ctxFor(type, 'upcoming', routes).run();
  assert.equal(data.items[0].subtitle, '2026 · Digital');
  assert.equal(data.items[0].date, soon);
});
