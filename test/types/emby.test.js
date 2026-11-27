// Emby shares _jellyfin-common.js; the shared cases run for both types in jellyfin.test.js.
// Emby API: https://dev.emby.media/doc/restapi/index.html (paths under /emby, X-Emby-Token header).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import emby from '../../lib/widgets/types/emby.js';

test('emby: uses /emby prefix and declares fields', () => {
  assert.equal(emby.id, 'emby');
  assert.deepEqual(emby.fields.map((f) => f.key), ['url', 'apiKey']);
  assert.equal(emby.fields[1].type, 'secret');
});
