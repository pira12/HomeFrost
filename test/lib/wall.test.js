// The wall display: which pages it takes turns with, when it is night, and its settings.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isNight, wallPages } from '../../public/js/wall-logic.js';
import { applySettings, publicView, wallView } from '../../lib/settings.js';
import { defaults } from '../../lib/store.js';

const at = (hh, mm) => new Date(2026, 11, 3, hh, mm);

test('wall: night runs overnight, or within a day', () => {
  assert.equal(isNight(at(23, 0), '22:00', '07:00'), true);
  assert.equal(isNight(at(3, 0), '22:00', '07:00'), true);
  assert.equal(isNight(at(7, 0), '22:00', '07:00'), false);
  assert.equal(isNight(at(12, 0), '22:00', '07:00'), false);
  assert.equal(isNight(at(13, 30), '13:00', '14:00'), true);
  assert.equal(isNight(at(13, 30), '10:00', '10:00'), false);
});

test('wall: pages it takes turns with', () => {
  const pages = [{ id: 'home' }, { id: 'media' }, { id: 'net' }];
  assert.deepEqual(wallPages(pages, [], null), ['home']);
  assert.deepEqual(wallPages(pages, ['net', 'gone', 'media'], null), ['net', 'media']);
  assert.deepEqual(wallPages(pages, ['net'], 'media'), ['media']);
  assert.deepEqual(wallPages(pages, ['net'], 'nope'), ['net']);
  assert.deepEqual(wallPages([], ['x'], null), ['']);
});

test('wall: settings are checked and given to the dashboard', () => {
  const s = defaults().settings;
  const { settings, errors } = applySettings(s, { wall: { pages: ['media', 'Bad Id!'], every: 5, dim: 200, status: false, nightFrom: '23:30' } });
  assert.deepEqual(errors, []);
  assert.deepEqual(settings.wall, { pages: ['media'], every: 10, status: false, nightFrom: '23:30', nightTo: '07:00', dim: 95 });
  assert.deepEqual(applySettings(s, { wall: { nightTo: '25:00' } }).errors, ['Night times must look like 22:00']);
  assert.deepEqual(publicView(settings).wall, settings.wall);
  // older settings without a wall get the defaults
  const old = { ...s };
  delete old.wall;
  assert.equal(wallView(old).every, 60);
  assert.equal(applySettings(old, { wall: { every: 30 } }).settings.wall.dim, 80);
});
