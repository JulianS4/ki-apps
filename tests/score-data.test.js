import test from 'node:test';
import assert from 'node:assert/strict';
import { createStore } from '../js/core/store.js';
import { memBackend } from './helpers.js';
import { dayInputs, scoreFor, history } from '../js/areas/score/data.js';

// 2026-12-07 is a Monday (strength day), 2026-12-13 the Sunday rest day.
const mk = (h = 19) => ({ store: createStore(memBackend()), now: () => new Date(2026, 11, 7, h, 0) });
const T = '2026-12-07', Y = '2026-12-06';

test('score data: an empty store has no score', () => {
  const s = scoreFor(mk(), T);
  assert.equal(s.score, null);
  assert.equal(s.n, 0);
  const i = dayInputs(mk(), T);
  assert.equal(i.train, null);
  assert.equal(i.tasks, null);
  assert.equal(i.routines, null);
});

test('score data: morning check, sleep and a task done today make a score from two areas', () => {
  const ctx = mk();
  ctx.store.set('rec.morning', { [T]: { schlaf: 4, energie: 4, muskeln: 4, bed: '23:00', wake: '06:30' } });
  ctx.store.set('cx.tasks', [{ id: 't1', text: 'A', done: true, upd: T }, { id: 't2', text: 'B', done: true, upd: Y }, { id: 't3', text: 'C', done: false, upd: T }]);
  const i = dayInputs(ctx, T);
  assert.equal(i.check, 12);
  assert.equal(i.sleepH, 7.5);
  assert.equal(i.tasks, 1);
  const s = scoreFor(ctx, T);
  assert.equal(s.n, 2);
  assert.equal(typeof s.score, 'number');
  assert.equal(s.live, true);
  assert.equal(scoreFor(ctx, Y).live, false);
});

test('score data: tasks from Notion never count as done that day', () => {
  const ctx = mk();
  ctx.store.set('cx.tasks', [{ id: 't1', text: 'A', done: true, upd: T, src: 'notion' }]);
  ctx.store.set('cx.ptasks', [{ id: 'p1', proj: 'reselling', text: 'B', done: true, upd: T }]);
  assert.equal(dayInputs(ctx, T).tasks, 1);
});

test('score data: training counts on training days only, today once a set is done', () => {
  const ctx = mk();
  assert.equal(dayInputs(ctx, '2026-12-13').train, null);
  ctx.store.set('train.sess', { 's_2026-12-05_sa': { sets: {} } });
  assert.equal(dayInputs(ctx, T).train, null);
  const fri = dayInputs(ctx, '2026-12-04').train;
  assert.equal(fri.done, 0);
  assert.ok(fri.total > 0);
  ctx.store.set('train.sess', { 's_2026-12-07_mo': { sets: { pistol: [{ ok: true }, { ok: true }] } } });
  assert.equal(dayInputs(ctx, T).train.done, 2);
});

test('score data: focus and business log make the learning minutes', () => {
  const ctx = mk();
  ctx.store.set('focus.days', { [T]: [{ id: 'a', min: 50, kind: 'lernen', ref: 'Mathe' }, { id: 'b', min: 20, kind: 'sonst', ref: '' }] });
  ctx.store.set('cx.log', [{ id: 'l1', d: T, proj: 'reselling', text: 'Listings', min: 34 }]);
  const i = dayInputs(ctx, T);
  assert.deepEqual(i.learnMin, { focus: 50, log: 34 });
  assert.equal(i.focusMin, 70);
});

test('score data: protein needs a meal and a weight', () => {
  const ctx = mk();
  ctx.store.set('food.days', { [T]: { meals: [{ g: 40 }, { g: 30 }] } });
  assert.equal(dayInputs(ctx, T).protein, null);
  ctx.store.set('body.weight', { '2026-12-01': 80 });
  assert.deepEqual(dayInputs(ctx, T).protein, { got: 70, target: 160 });
});

test('score data: the budget pace from the 1st of the month to the day', () => {
  const ctx = mk();
  ctx.store.set('cx.cats', [{ id: 'food', name: 'Essen', kind: 'ausgabe' }]);
  ctx.store.set('cx.budgets', { food: 31000 });
  ctx.store.set('cx.accounts', [{ id: 'a', name: 'Giro', type: 'giro', cur: 'EUR', bal: 0, asOf: '2026-12-01' }]);
  ctx.store.set('cx.tx', [{ id: 'x1', d: '2026-12-03', amt: -5000, acc: 'a', cat: 'food' }, { id: 'x2', d: '2026-11-30', amt: -9000, acc: 'a', cat: 'food' }, { id: 'x3', d: '2026-12-09', amt: -9000, acc: 'a', cat: 'food' }]);
  assert.deepEqual(dayInputs(ctx, T).money, { spent: 5000, budget: 31000, dayOfMonth: 7, daysInMonth: 31 });
});

test('score data: habits planned that day and ticked routines make discipline', () => {
  const ctx = mk();
  ctx.store.set('rout.habits', [{ id: 'h1', name: 'Lesen', days: [0], from: '2026-11-01' }, { id: 'h2', name: 'Laufen', days: [1], from: '2026-11-01' }]);
  ctx.store.set('rout.habitdays', { [T]: { h1: true } });
  assert.deepEqual(dayInputs(ctx, T).habits, { done: 1, planned: 1 });
  assert.equal(dayInputs(ctx, '2026-12-09').habits, null);
});

test('score data: a history of days, oldest first', () => {
  const ctx = mk();
  ctx.store.set('rec.morning', { [Y]: { schlaf: 5, energie: 5, muskeln: 5, bed: '22:30', wake: '06:30' } });
  ctx.store.set('cx.tasks', [{ id: 't1', text: 'A', done: true, upd: Y }]);
  const h = history(ctx, T, 7);
  assert.equal(h.length, 7);
  assert.equal(h[6].day, T);
  assert.equal(h[5].day, Y);
  assert.equal(typeof h[5].score, 'number');
  assert.equal(h[6].score, null);
});
