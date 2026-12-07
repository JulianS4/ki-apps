import test from 'node:test';
import assert from 'node:assert/strict';
import { parts, total, WEIGHTS, AREAS } from '../js/areas/score/logic.js';

const NONE = { check: null, sleepH: null, train: null, protein: null, steps: null, tasks: null, focusMin: null, learnMin: null, money: null, routines: null, habits: null };
const inp = o => ({ ...NONE, ...o });

test('score: weights and areas as specified', () => {
  assert.deepEqual(WEIGHTS, { health: 25, prod: 25, learn: 25, money: 15, disc: 10 });
  assert.deepEqual(AREAS.map(a => a[0]), ['health', 'prod', 'learn', 'money', 'disc']);
});

test('score: nothing recorded is no score, never a low one', () => {
  const p = parts(inp({}));
  for (const [k] of AREAS) assert.equal(p[k].v, null);
  assert.deepEqual(total(p), { score: null, n: 0 });
});

test('score: health from morning check, sleep and protein', () => {
  assert.equal(parts(inp({ check: 15, sleepH: 8, protein: { got: 160, target: 160 } })).health.v, 100);
  const low = parts(inp({ check: 3 })).health;
  assert.equal(low.v, 0);
  assert.equal(parts(inp({ sleepH: 9.5 })).health.v, 100);
  assert.equal(parts(inp({ train: { done: 12, total: 24 }, steps: 8000 })).health.v, 75);
});

test('score: finance follows the month’s budget pace', () => {
  const m = spent => parts(inp({ money: { spent, budget: 1200, dayOfMonth: 15, daysInMonth: 30 } })).money.v;
  assert.equal(m(600), 100);
  assert.equal(m(1050), 0);
  assert.equal(m(750), 50);
  assert.equal(m(0), 100);
});

test('score: the total re-weighs over the areas with data and needs two of them', () => {
  const p = parts(inp({ check: 3 + 12 * 0.8, tasks: 0, focusMin: 96 }));
  assert.equal(p.health.v, 80);
  assert.equal(p.prod.v, 40);
  assert.deepEqual(total(p), { score: 60, n: 2 });
  assert.deepEqual(total(parts(inp({ check: 15 }))), { score: null, n: 1 });
});

test('score: all five weighted', () => {
  const p = parts(inp({ check: 15, tasks: 3, focusMin: 120, learnMin: { focus: 60, log: 60 }, money: { spent: 1800, budget: 1200, dayOfMonth: 30, daysInMonth: 30 }, routines: { done: 10, total: 10 } }));
  assert.equal(p.money.v, 0);
  assert.deepEqual(total(p), { score: 85, n: 5 });
});

test('score: every part says where it comes from, in German', () => {
  const p = parts(inp({ check: 12, sleepH: 7.5, protein: { got: 140, target: 160 }, tasks: 2, focusMin: 50, learnMin: { focus: 50, log: 34 }, routines: { done: 9, total: 10 }, habits: { done: 3, planned: 3 } }));
  const texts = Object.values(p).flatMap(a => a.bits.map(b => b.text));
  for (const t of ['Morgen-Check 12/15', 'Schlaf 7,5 h', 'Protein 140 / 160 g', '2 Aufgaben', '50 min Fokus', '84 min (Fokus 50 + Business Log 34)', 'Routinen 9/10', 'Gewohnheiten 3/3']) assert.ok(texts.includes(t), t);
  assert.ok(parts(inp({ tasks: 1 })).prod.bits.some(b => b.text === '1 Aufgabe'));
});
