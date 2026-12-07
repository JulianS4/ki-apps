import test from 'node:test';
import assert from 'node:assert/strict';
import { createStore } from '../js/core/store.js';
import { memBackend } from './helpers.js';
import { cleanHabits, plannedOn, dayStatus, streak, yearGrid, habits, saveHabit, setArchived, deleteHabit, toggleHabit, habitMap } from '../js/areas/routines/habits.js';

const TODAY = '2026-12-07'; // a Monday
const MWF = { id: 'h1', name: 'Lesen', emoji: '', days: [0, 2, 4], arch: false, from: '2026-01-01' };
const map = days => Object.fromEntries(days.map(d => [d, { h1: true }]));
const mk = () => ({ store: createStore(memBackend()), now: () => new Date(2026, 11, 7, 19, 0) });

test('habits: cleaned, named, capped', () => {
  const c = cleanHabits([{ id: 'a', name: '  Lesen ', days: [0, 9, 2] }, { id: 'b', name: '' }, null, { id: 'c', name: 'x'.repeat(80) }]);
  assert.equal(c.length, 2);
  assert.deepEqual(c[0].days, [0, 2]);
  assert.equal(c[0].name, 'Lesen');
  assert.equal(c[1].name.length, 60);
  assert.deepEqual(cleanHabits('nope'), []);
  assert.deepEqual(cleanHabits([{ id: 'a', name: 'Täglich', days: [] }])[0].days, [0, 1, 2, 3, 4, 5, 6]);
});

test('habits: planned only on its weekdays and not before it began', () => {
  assert.equal(plannedOn(MWF, '2026-12-07'), true);
  assert.equal(plannedOn(MWF, '2026-12-08'), false);
  assert.equal(plannedOn({ ...MWF, from: '2026-12-08' }, '2026-12-07'), false);
});

test('habits: days off do not break the streak', () => {
  assert.deepEqual(streak(MWF, map(['2026-11-30', '2026-12-02', '2026-12-04', '2026-12-07']), TODAY), { cur: 4, best: 4 });
});

test('habits: an open today does not break the streak, a missed planned day does', () => {
  assert.equal(streak(MWF, map(['2026-11-30', '2026-12-02', '2026-12-04']), TODAY).cur, 3);
  assert.equal(streak(MWF, map(['2026-11-30', '2026-12-04']), TODAY).cur, 1);
});

test('habits: the best streak survives a break', () => {
  const s = streak(MWF, map(['2026-11-13', '2026-11-16', '2026-11-18', '2026-11-20', '2026-11-23', '2026-11-27', '2026-11-30', '2026-12-02', '2026-12-04']), TODAY);
  assert.deepEqual(s, { cur: 4, best: 5 });
});

test('habits: the day status leaves archived habits out', () => {
  const hs = [MWF, { ...MWF, id: 'h2' }, { ...MWF, id: 'h3', arch: true }];
  assert.deepEqual(dayStatus(hs, { [TODAY]: { h1: true, h3: true } }, TODAY), { done: 1, planned: 2 });
  assert.deepEqual(dayStatus(hs, {}, '2026-12-08'), { done: 0, planned: 0 });
});

test('habits: the year grid ends with this week and shows all, some or none done', () => {
  const g = yearGrid([MWF, { ...MWF, id: 'h2' }], { '2026-12-02': { h1: true, h2: true }, '2026-12-04': { h1: true } }, TODAY);
  assert.equal(g.length, 371);
  assert.equal(g[g.length - 1].d, '2026-12-13');
  const at = d => g.find(c => c.d === d).lvl;
  assert.equal(at('2026-12-02'), 2);
  assert.equal(at('2026-12-04'), 1);
  assert.equal(at('2026-11-30'), 0);
  assert.equal(at('2026-12-01'), null);
  assert.equal(at('2026-12-09'), null); // still to come
});

test('habits: saved, ticked, archived and deleted with their ticks', () => {
  const ctx = mk();
  const h = saveHabit(ctx, { name: 'Lesen', emoji: '📖', days: [0, 2, 4] });
  assert.equal(h.from, TODAY);
  assert.equal(habits(ctx).length, 1);
  toggleHabit(ctx, h.id, TODAY);
  assert.deepEqual(habitMap(ctx)[TODAY], { [h.id]: true });
  toggleHabit(ctx, h.id, TODAY);
  assert.equal(habitMap(ctx)[TODAY], undefined);
  toggleHabit(ctx, h.id, TODAY);
  saveHabit(ctx, { id: h.id, name: 'Lesen 20 min', emoji: '', days: [] });
  assert.equal(habits(ctx)[0].name, 'Lesen 20 min');
  assert.equal(habits(ctx)[0].from, TODAY);
  setArchived(ctx, h.id, true);
  assert.equal(habits(ctx)[0].arch, true);
  deleteHabit(ctx, h.id);
  assert.deepEqual(habits(ctx), []);
  assert.deepEqual(habitMap(ctx), {});
});
