import test from 'node:test';
import assert from 'node:assert/strict';
import { merge, equal } from '../js/core/merge.js';

test('equal ignores key order', () => {
  assert.ok(equal({ a: 1, b: [1, { c: 2, d: 3 }] }, { b: [1, { d: 3, c: 2 }], a: 1 }));
  assert.ok(!equal({ a: 1 }, { a: 2 }));
  assert.ok(!equal([1, 2], [2, 1]));
});

test('one side unchanged: the other side wins', () => {
  assert.deepEqual(merge({ x: 1 }, { x: 1 }, { x: 2 }), { x: 2 });
  assert.deepEqual(merge({ x: 1 }, { x: 3 }, { x: 1 }), { x: 3 });
  assert.equal(merge(5, 5, undefined), undefined, 'deleted on the server');
});

test('lists of entries merge entry by entry: adds, edits of different fields, deletes', () => {
  const base = [{ id: 'a', text: 'A', done: false }, { id: 'b', text: 'B', done: false }, { id: 'c', text: 'C' }];
  const local = [{ id: 'a', text: 'A', done: true }, { id: 'b', text: 'B', done: false }, { id: 'c', text: 'C' }, { id: 'l', text: 'neu am Handy' }];
  const remote = [{ id: 'a', text: 'A geändert', done: false }, { id: 'c', text: 'C' }, { id: 'r', text: 'neu am PC' }];
  assert.deepEqual(merge(base, local, remote), [{ id: 'a', text: 'A geändert', done: true }, { id: 'c', text: 'C' }, { id: 'l', text: 'neu am Handy' }, { id: 'r', text: 'neu am PC' }]);
});

test('the same field changed on both sides: the newer side wins; an edit beats a delete', () => {
  const base = [{ id: 'a', amt: 1 }];
  assert.deepEqual(merge(base, [{ id: 'a', amt: 2 }], [{ id: 'a', amt: 3 }], 'local'), [{ id: 'a', amt: 2 }]);
  assert.deepEqual(merge(base, [{ id: 'a', amt: 2 }], [{ id: 'a', amt: 3 }], 'remote'), [{ id: 'a', amt: 3 }]);
  assert.deepEqual(merge(base, [{ id: 'a', amt: 2 }], []), [{ id: 'a', amt: 2 }], 'deleted on the PC but edited on the phone: kept');
});

test('maps merge key by key, also inside a day', () => {
  const base = { '2026-11-26': { water: 500, meals: [{ id: 'm1', g: 30 }] } };
  const local = { '2026-11-26': { water: 1000, meals: [{ id: 'm1', g: 30 }] }, '2026-11-27': { water: 250 } };
  const remote = { '2026-11-26': { water: 500, meals: [{ id: 'm1', g: 30 }, { id: 'm2', g: 40 }] } };
  assert.deepEqual(merge(base, local, remote), { '2026-11-26': { water: 1000, meals: [{ id: 'm1', g: 30 }, { id: 'm2', g: 40 }] }, '2026-11-27': { water: 250 } });
  assert.deepEqual(merge({ a: 1, b: 2 }, { a: 1 }, { a: 1, b: 2, c: 3 }), { a: 1, c: 3 }, 'removed on one side, untouched on the other');
});

test('first sync without a common base: nothing is lost, the preferred side wins real conflicts', () => {
  assert.deepEqual(merge(undefined, [{ id: 'a', x: 1 }], [{ id: 'b', x: 2 }]), [{ id: 'a', x: 1 }, { id: 'b', x: 2 }]);
  assert.deepEqual(merge(undefined, { a: 1, s: 'local' }, { b: 2, s: 'server' }, 'remote'), { a: 1, s: 'server', b: 2 });
  assert.deepEqual(merge(undefined, [], [{ id: 'b' }]), [{ id: 'b' }]);
  assert.deepEqual(merge(undefined, ['x'], ['y'], 'local'), ['x'], 'plain lists are not merged');
});
