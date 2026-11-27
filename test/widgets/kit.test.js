import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fmt } from '../../public/js/widgets/format.js';
import * as kit from '../../public/js/widgets/kit.js';

test('kit imports without a DOM and re-exports fmt', () => {
  assert.equal(kit.fmt, fmt);
  for (const k of ['el', 'stat', 'stats', 'meter', 'progress', 'row', 'rows', 'dot', 'empty']) assert.equal(typeof kit[k], 'function', k);
});

test('fmt.bytes', () => {
  assert.equal(fmt.bytes(1536), '1.5 KB');
  assert.equal(fmt.bytes(0), '0 B');
  assert.equal(fmt.bytes(999), '999 B');
  assert.equal(fmt.bytes(10 * 1024 ** 3), '10 GB');
  assert.equal(fmt.bytes(5.25 * 1024 ** 4), '5.3 TB');
  assert.equal(fmt.bytes(null), '–');
  assert.equal(fmt.bytes(NaN), '–');
});

test('fmt.speed', () => {
  assert.equal(fmt.speed(2_500_000), '2.5 MB/s');
  assert.equal(fmt.speed(0), '0 B/s');
  assert.equal(fmt.speed(1500), '1.5 kB/s');
  assert.equal(fmt.speed(undefined), '–');
});

test('fmt.duration', () => {
  assert.equal(fmt.duration(3725), '1h 2m');
  assert.equal(fmt.duration(45), '45s');
  assert.equal(fmt.duration(125), '2m 5s');
  assert.equal(fmt.duration(90000), '1d 1h');
  assert.equal(fmt.duration(0), '0s');
  assert.equal(fmt.duration(-5), '–');
});

test('fmt.percent', () => {
  assert.equal(fmt.percent(0.4236), '42%');
  assert.equal(fmt.percent(1), '100%');
  assert.equal(fmt.percent(0.004), '0%');
  assert.equal(fmt.percent(null), '–');
});

test('fmt.number', () => {
  assert.equal(fmt.number(1234), '1,234');
  assert.equal(fmt.number(1500000, { compact: true }), '1.5M');
  assert.equal(fmt.number(null), '–');
});

test('fmt.temp', () => {
  assert.equal(fmt.temp('metric')(21.6), '22°C');
  assert.equal(fmt.temp('imperial')(0), '32°F');
  assert.equal(fmt.temp('metric')(null), '–');
});

test('fmt.relTime', () => {
  const now = Date.parse('2026-11-27T12:00:00Z');
  assert.equal(fmt.relTime(now - 20_000, now), 'just now');
  assert.equal(fmt.relTime(now - 3 * 60_000, now), '3 min ago');
  assert.equal(fmt.relTime(now - 2 * 3600_000, now), '2 h ago');
  assert.equal(fmt.relTime(now - 3 * 86400_000, now), '3 d ago');
  assert.equal(fmt.relTime(now + 5 * 60_000, now), 'in 5 min');
  assert.equal(fmt.relTime(new Date(now - 60_000).toISOString(), now), '1 min ago');
  assert.equal(fmt.relTime(null, now), '–');
});

test('isIconName accepts library names only', () => {
  assert.equal(kit.isIconName('plex'), true);
  assert.equal(kit.isIconName('home-assistant'), true);
  assert.equal(kit.isIconName('https://evil.example/x.png'), false);
  assert.equal(kit.isIconName('//evil/x'), false);
  assert.equal(kit.isIconName(''), false);
  assert.equal(kit.isIconName(5), false);
});

test('loader retries after failure, caches success, times out', async () => {
  const { makeLoader } = await import('../../public/js/widgets/loader.js');
  let calls = 0;
  const load = makeLoader(async () => { calls++; if (calls === 1) throw new Error('net'); return { render() {} }; }, { timeoutMs: 50 });
  assert.equal(await load('x'), null);
  assert.equal(typeof (await load('x')).render, 'function');
  await load('x');
  assert.equal(calls, 2);
  assert.equal(await load('Bad Type'), null);
  const hang = makeLoader(() => new Promise(() => {}), { timeoutMs: 30 });
  assert.equal(await hang('y'), null);
  assert.equal(await makeLoader(async () => ({}))('z'), null);
});

test('badgeText: hidden only when empty or exactly 0; small fractions keep a decimal', async () => {
  const { badgeText } = await import('../../public/js/widgets/format.js');
  for (const v of [null, undefined, '', 0, false, NaN, Infinity]) assert.equal(badgeText(v), '', String(v));
  assert.equal(badgeText(0.4), '0.4');
  assert.equal(badgeText(0.04), '<0.1');
  assert.equal(badgeText(2.5), '2.5');
  assert.equal(badgeText(9.96), '10');
  assert.equal(badgeText(3), '3');
  assert.equal(badgeText(17.7), '18');
  assert.equal(badgeText(99), '99');
  assert.equal(badgeText(99.6), '99+');
  assert.equal(badgeText(1234), '99+');
  assert.equal(badgeText(-3), '-3');
  assert.equal(badgeText(-0.5), '-0.5');
  assert.equal(badgeText(-250), '-250');
  assert.equal(badgeText('warning'), 'warn');
});

test('iconSources: builtin: icons are served locally; built-in widget types use them', async () => {
  const { iconSources } = await import('../../public/js/common.js');
  assert.deepEqual(iconSources({ icon: 'builtin:clock' }), ['/icons-builtin/clock.svg']);
  assert.deepEqual(iconSources({ icon: 'builtin:../x' }), ['/icons/auto/builtin%3A..%2Fx']);
  const fs = await import('node:fs');
  for (const id of ['clock', 'system', 'weather']) {
    const { default: t } = await import(`../../lib/widgets/types/${id}.js`);
    const m = /^builtin:([a-z0-9-]+)$/.exec(t.icon);
    assert.ok(m, id);
    assert.ok(fs.existsSync(new URL(`../../public/icons-builtin/${m[1]}.svg`, import.meta.url)), id);
  }
});
