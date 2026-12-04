import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

// Browsers ignore autocomplete="off" on password fields: a field for a service's key or password would get the saved
// Butler password filled in, which is then saved as that service's secret (every widget then reports "Access denied").
test('admin page: only the sign-in and password forms may be filled with the Butler password', () => {
  const html = fs.readFileSync(new URL('../../public/admin.html', import.meta.url), 'utf8');
  const ours = new Set(['password', 'confirm', 'current', 'next']);
  const fields = [...html.matchAll(/<input\b[^>]*type="password"[^>]*>/g)].map((m) => m[0]);
  assert.ok(fields.length > 5);
  for (const tag of fields) {
    const key = /(?:name|id)="([^"]+)"/.exec(tag)[1];
    const ac = /autocomplete="([^"]*)"/.exec(tag)?.[1];
    if (ours.has(key) && /current-password|new-password/.test(ac) && !tag.includes('data-lpignore')) continue;
    assert.equal(ac, 'new-password', `${key}: autocomplete="new-password"`);
    assert.match(tag, /data-1p-ignore/, `${key}: password managers told to skip it`);
    assert.match(tag, /data-lpignore="true"/, `${key}: password managers told to skip it`);
  }
});

test('widget editor: secret fields are never filled in by the browser', () => {
  const js = fs.readFileSync(new URL('../../public/js/admin-widgets.js', import.meta.url), 'utf8');
  assert.match(js, /autocomplete = t === 'secret' \? 'new-password' : 'off'/);
  assert.match(js, /data-1p-ignore/);
});
