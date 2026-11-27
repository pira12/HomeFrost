import { test } from 'node:test';
import assert from 'node:assert/strict';
import clock from '../../lib/widgets/types/clock.js';

test('clock passes options through and rejects unknown timezones', async () => {
  const { data } = await clock.fetch({ config: { timezone: '', format: '24h', seconds: true } });
  assert.deepEqual(data, { tz: null, format: '24h', seconds: true });
  assert.deepEqual((await clock.fetch({ config: { format: 'weird' } })).data, { tz: null, format: 'auto', seconds: false });
  await assert.rejects(() => clock.fetch({ config: { timezone: 'Mars/Olympus' } }), (e) => /timezone/i.test(e.message) && !e.message.includes('Olympus'));
  assert.deepEqual(Object.keys(clock.views), ['digital', 'analog']);
});
