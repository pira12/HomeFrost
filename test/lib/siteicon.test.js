import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { iconLinks, sniffImage, siteIcon, _resetSiteIcons } from '../../lib/siteicon.js';

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
let dir;
beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hf-siteicon-')); _resetSiteIcons(dir); });

test('picks the best icon a page declares, then /favicon.ico', () => {
  const html = `<html><head>
    <link rel="icon" href="/favicon-16.png" sizes="16x16">
    <link rel='apple-touch-icon' href='/apple.png'>
    <link rel="icon" type="image/png" sizes="192x192" href="icons/big.png">
    <link rel="stylesheet" href="/x.css">
    <link rel="icon" href="data:image/png;base64,AAAA">
    <link rel="icon" href="javascript:alert(1)">
  </head></html>`;
  assert.deepEqual(iconLinks(html, 'https://www.miruro.to/home/'), [
    'https://www.miruro.to/home/icons/big.png',
    'https://www.miruro.to/apple.png',
    'https://www.miruro.to/favicon-16.png',
    'https://www.miruro.to/favicon.ico',
  ]);
  assert.deepEqual(iconLinks('', 'http://10.0.0.5:8080/app'), ['http://10.0.0.5:8080/favicon.ico']);
  assert.equal(iconLinks('<link rel="icon" href="/i.svg">', 'https://a.b/')[0], 'https://a.b/i.svg');
});

test('only real images are accepted', () => {
  assert.equal(sniffImage(PNG), 'image/png');
  assert.equal(sniffImage(Buffer.from([0, 0, 1, 0, 1, 0])), 'image/x-icon');
  assert.equal(sniffImage(Buffer.from('<?xml version="1.0"?><svg xmlns="x"></svg>')), 'image/svg+xml');
  assert.equal(sniffImage(Buffer.from('<html><body>Not found</body></html>')), null);
  assert.equal(sniffImage(Buffer.from('')), null);
});

test('fetches the page, then its icon, and caches it', async () => {
  const calls = [];
  const http = { get: async (url, opts) => {
    calls.push(url);
    if (url === 'https://site.test/') return { data: '<link rel="icon" href="/a.png">' };
    if (url === 'https://site.test/a.png') return { data: PNG };
    throw new Error('404');
  } };
  const a = await siteIcon('https://site.test/', { http });
  assert.equal(a.type, 'image/png');
  assert.deepEqual(calls, ['https://site.test/', 'https://site.test/a.png']);
  const b = await siteIcon('https://site.test/', { http: { get: async () => { throw new Error('no network'); } } });
  assert.equal(b.type, 'image/png'); // from the cache
});

test('skips things that are not images, falls back to /favicon.ico, and remembers a miss', async () => {
  let n = 0;
  const http = { get: async (url) => {
    n++;
    if (url === 'https://x.test/') return { data: '<link rel="icon" href="/fake.png">' };
    if (url === 'https://x.test/fake.png') return { data: Buffer.from('<html>login</html>') };
    if (url === 'https://x.test/favicon.ico') return { data: Buffer.from([0, 0, 1, 0, 1, 0]) };
    throw new Error('404');
  } };
  assert.equal((await siteIcon('https://x.test/', { http })).type, 'image/x-icon');
  const none = { get: async () => { n++; throw new Error('down'); } };
  assert.equal(await siteIcon('https://down.test/', { http: none }), null);
  const before = n;
  assert.equal(await siteIcon('https://down.test/', { http: none }), null);
  assert.equal(n, before); // no new attempt for an hour
  assert.equal(await siteIcon('file:///etc/passwd', { http: none }), null);
});
