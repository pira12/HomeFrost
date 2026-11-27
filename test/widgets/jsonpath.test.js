import { test } from 'node:test';
import assert from 'node:assert/strict';
import { getPath } from '../../lib/widgets/jsonpath.js';

test('getPath basics', () => {
  assert.equal(getPath({ a: [{ b: 2 }] }, 'a[0].b'), 2);
  assert.equal(getPath({ a: { b: { c: 3 } } }, 'a.b.c'), 3);
  assert.equal(getPath({ 'x y': 5 }, '["x y"]'), 5);
  assert.equal(getPath({ a: { 'x y': 5 } }, 'a["x y"]'), 5);
  assert.equal(getPath({ a: [[1, 2], [3]] }, 'a[1][0]'), 3);
});

test('getPath length', () => {
  assert.equal(getPath({ a: [1, 2] }, 'a.length'), 2);
  assert.equal(getPath({ a: 'hello' }, 'a.length'), 5);
  assert.equal(getPath({ a: { length: 9 } }, 'a.length'), 9);
});

test('getPath missing and unsafe', () => {
  assert.equal(getPath({ a: 1 }, 'b.c'), undefined);
  assert.equal(getPath({ a: [1] }, 'a[5]'), undefined);
  assert.equal(getPath({ a: 1 }, 'a.b'), undefined);
  assert.equal(getPath({}, '__proto__.polluted'), undefined);
  assert.equal(getPath({}, 'constructor.name'), undefined);
  assert.equal(getPath({ a: {} }, 'a["prototype"]'), undefined);
  assert.equal(getPath({}, 'toString'), undefined);
  assert.equal(getPath({ a: 1 }, 'a[1'), undefined);
  assert.deepEqual(getPath({ a: 1 }, ''), { a: 1 });
});
