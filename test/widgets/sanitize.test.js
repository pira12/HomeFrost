import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sanitizeOutput, text, num, list, safeLink } from '../../lib/widgets/sanitize.js';

test('caps strings arrays depth', () => {
  const out = sanitizeOutput({ s: 'x'.repeat(900), a: Array.from({ length: 80 }, (_, i) => i) });
  assert.equal(out.s.length, 500);
  assert.equal(out.a.length, 50);
  let deep = { v: 1 };
  for (let i = 0; i < 10; i++) deep = { n: deep };
  let cur = sanitizeOutput(deep);
  let d = 0;
  while (cur && typeof cur === 'object') { cur = cur.n; d++; }
  assert.equal(cur, null);
  assert.ok(d <= 7);
});

test('normalises odd values', () => {
  const out = sanitizeOutput({ n: NaN, i: Infinity, f() {}, u: undefined, s: Symbol('x'), d: new Date(0), ok: 1.5, b: true, z: null });
  assert.deepEqual(out, { n: null, i: null, d: '1970-01-01T00:00:00.000Z', ok: 1.5, b: true, z: null });
});

test('drops prototype keys', () => {
  assert.deepEqual(sanitizeOutput(JSON.parse('{"__proto__":{"x":1},"a":1,"constructor":2,"prototype":3}')), { a: 1 });
  assert.equal({}.x, undefined);
});

test('throws when too large', () => {
  const big = Array.from({ length: 50 }, () => Array.from({ length: 50 }, () => 'y'.repeat(400)));
  assert.throws(() => sanitizeOutput({ big }), /too much data/);
});

test('helpers', () => {
  assert.equal(text('abcdef', 3), 'abc');
  assert.equal(text(null), '');
  assert.equal(text(12), '12');
  assert.equal(num('4'), 4);
  assert.equal(num('x'), null);
  assert.equal(num(Infinity), null);
  assert.equal(num(null), null);
  assert.equal(list([1, 2, 3], 2).length, 2);
  assert.deepEqual(list('nope'), []);
});

test('safeLink rejects javascript:', () => {
  assert.equal(safeLink('javascript:alert(1)'), '');
  assert.equal(safeLink('data:text/html,x'), '');
  assert.equal(safeLink('nonsense'), '');
  assert.equal(safeLink(5), '');
  assert.equal(safeLink('https://a.b/c?d=1'), 'https://a.b/c?d=1');
  assert.equal(safeLink('http://nas:8989/x'), 'http://nas:8989/x');
});
