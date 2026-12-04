// The wall display: which pages it takes turns with, when it is night, and its settings.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isNight, wallPages, pageShows, describeShow } from '../../public/js/wall-logic.js';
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
  assert.deepEqual(settings.wall, { pages: ['media'], every: 10, status: false, nightFrom: '23:30', nightTo: '07:00', dim: 95, when: {}, controls: 'off' });
  assert.deepEqual(applySettings(s, { wall: { nightTo: '25:00' } }).errors, ['Night times must look like 22:00']);
  assert.deepEqual(publicView(settings).wall, settings.wall);
  // older settings without a wall get the defaults
  const old = { ...s };
  delete old.wall;
  assert.equal(wallView(old).every, 60);
  assert.equal(applySettings(old, { wall: { every: 30 } }).settings.wall.dim, 80);
});

const media = (state) => ({ id: 'w1', type: 'jellyfin', data: { sessions: [{ title: 'Severance', state }] } });

test('wall: a page can show only while something holds', () => {
  const ctx = { now: at(20, 0), apps: [{ state: 'running' }], widgets: [media('playing'), { id: 'q', type: 'qbittorrent', data: { active: 0, items: [] } }, { id: 's', type: 'sonarr', data: { queued: 12 }, badge: 3 }] };
  assert.equal(pageShows(undefined, ctx), true);
  assert.equal(pageShows({ show: 'hours', from: '18:00', to: '23:00' }, ctx), true);
  assert.equal(pageShows({ show: 'hours', from: '06:00', to: '09:00' }, ctx), false);
  assert.equal(pageShows({ show: 'playing' }, ctx), true);
  assert.equal(pageShows({ show: 'playing' }, { ...ctx, widgets: [media('paused')] }), false, 'paused is not playing');
  assert.equal(pageShows({ show: 'downloading' }, ctx), false);
  assert.equal(pageShows({ show: 'down' }, ctx), false);
  assert.equal(pageShows({ show: 'down' }, { ...ctx, apps: [{ state: 'stopped' }] }), true);
  assert.equal(pageShows({ show: 'widget', widgetId: 's', path: 'data.queued', op: '>', value: 10 }, ctx), true);
  assert.equal(pageShows({ show: 'widget', widgetId: 's', path: 'badge', op: '>', value: 10 }, ctx), false);
  assert.equal(pageShows({ show: 'widget', widgetId: 'gone', path: 'badge', op: '>', value: 0 }, ctx), false);
  assert.equal(describeShow({ show: 'widget', widgetId: 's', path: 'badge', op: '>=', value: 3 }, () => 'Sonarr'), 'while Sonarr: badge at least 3');
});

test('wall: pages that come and go; never an empty wall', () => {
  const pages = [{ id: 'home' }, { id: 'media' }, { id: 'night' }];
  const when = { media: { show: 'playing' }, night: { show: 'hours', from: '22:00', to: '06:00' } };
  const playing = { now: at(20, 0), widgets: [media('playing')] };
  const quiet = { now: at(20, 0), widgets: [] };
  assert.deepEqual(wallPages(pages, ['home', 'media', 'night'], null, { when, ctx: playing }), ['home', 'media']);
  assert.deepEqual(wallPages(pages, ['home', 'media', 'night'], null, { when, ctx: quiet }), ['home']);
  assert.deepEqual(wallPages(pages, ['media', 'night'], null, { when, ctx: quiet }), ['home'], 'nothing holds and nothing always shows: the first page');
  assert.deepEqual(wallPages(pages, ['media'], 'media', { when, ctx: quiet }), ['media'], '?page= keeps its page');
});

test('wall: page conditions are checked when saved', () => {
  const s = defaults().settings;
  const { settings, errors } = applySettings(s, { wall: { when: {
    media: { show: 'playing', jump: true }, home: { show: 'always', jump: true }, 'Bad!': { show: 'playing' },
    night: { show: 'hours', from: '22:00', to: '06:00' }, q: { show: 'widget', widgetId: 'w1', path: 'badge', op: '>', value: 10 },
  } } });
  assert.deepEqual(errors, []);
  assert.deepEqual(settings.wall.when, {
    media: { show: 'playing', jump: true }, night: { show: 'hours', jump: false, from: '22:00', to: '06:00' },
    q: { show: 'widget', jump: false, widgetId: 'w1', path: 'badge', op: '>', value: 10 },
  });
  assert.match(applySettings(s, { wall: { when: { a: { show: 'hours', from: '7am', to: '09:00' } } } }).errors.join(), /hours/);
  assert.match(applySettings(s, { wall: { when: { a: { show: 'widget', widgetId: 'w1', op: 'eval' } } } }).errors.join(), /widget value/);
  assert.deepEqual(publicView(settings).wall.when, settings.wall.when);
});
