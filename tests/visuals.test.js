import test from 'node:test';
import assert from 'node:assert/strict';
import { glass, shaker, banknote, battery, level } from '../js/core/visuals.js';

test('level: share of the goal, clamped to 0..1, nothing for missing numbers', () => {
  assert.equal(level(500, 2000), 0.25);
  assert.equal(level(3000, 2000), 1);
  assert.equal(level(-5, 10), 0);
  assert.equal(level(5, 0), 0);
  assert.equal(level(undefined, 10), 0);
});

const fillY = svg => +svg.match(/class="vfill"[^>]*transform="translate\(0 ([\d.]+)\)"/)[1];

test('the water glass fills with the drunk amount and marks the day goal', () => {
  const empty = glass({ ml: 0, goal: 2500, full: 3500 }), half = glass({ ml: 1750, goal: 2500, full: 3500 }), full = glass({ ml: 5000, goal: 2500, full: 3500 });
  assert.ok(fillY(empty) > fillY(half) && fillY(half) > fillY(full));
  assert.equal(fillY(full), 0);
  assert.match(half, /role="img" aria-label="Wasser: 1,75 von 2,5 L"/);
  assert.match(half, /class="vline vgoal"/);
  assert.doesNotMatch(empty, /NaN/);
});

test('the protein shaker fills to the target and says when it is passed', () => {
  const s = shaker({ g: 90, target: 180 });
  assert.match(s, /aria-label="Protein: 90 von 180 g"/);
  assert.ok(fillY(s) > 0);
  const over = shaker({ g: 200, target: 180 });
  assert.equal(fillY(over), 0);
  assert.match(over, /class="vis vshake over"/);
  assert.doesNotMatch(shaker({ g: 0, target: 0 }), /NaN/);
});

const noteW = svg => +svg.match(/class="vfill" [^>]*width="([\d.]+)"/)[1];

test('the banknote fills from left to right towards the savings goal', () => {
  const a = banknote({ have: 250000, goal: 1000000, text: '2.500 € von 10.000 €' }), b = banknote({ have: 750000, goal: 1000000, text: 'x' });
  assert.ok(noteW(b) > noteW(a));
  assert.match(a, /aria-label="Sparziel zu 25 % erreicht: 2\.500 € von 10\.000 €"/);
  assert.match(a, />25 %</);
  assert.equal(noteW(banknote({ have: -5, goal: 100, text: '' })), 0);
});

test('the recovery battery: charge from the morning check, coloured like the traffic light', () => {
  const g = battery({ sum: 15, key: 'gruen' }), r = battery({ sum: 6, key: 'rot' });
  assert.match(g, /class="vis vbat gruen"/);
  assert.match(r, /class="vis vbat rot"/);
  assert.ok(noteW(g) > noteW(r));
  assert.match(r, /aria-label="Erholung: 6 von 15"/);
  assert.match(battery({ sum: null, key: '' }), /aria-label="Erholung: Morgen-Check fehlt noch"/);
});

import { createStore } from '../js/core/store.js';
import { memBackend } from './helpers.js';
import * as finance from '../js/areas/cockpit/finance.js';

test('Finanzen: the savings goal is set on the overview and the banknote fills with the chosen accounts', () => {
  const store = createStore(memBackend());
  store.set('cx.accounts', [
    { id: 'g', name: 'Giro', type: 'giro', cur: 'EUR', bal: 100000, asOf: '2026-11-20', hist: [{ d: '2026-11-20', c: 100000 }] },
    { id: 'd', name: 'Depot', type: 'depot', cur: 'EUR', bal: 300000, asOf: '2026-11-20', hist: [{ d: '2026-11-20', c: 300000 }] },
  ]);
  const ctx = { store, now: () => new Date(2026, 10, 29, 12), rerender() {}, toast() {} };
  let html = finance.render({ area: 'finance', view: 'overview' }, ctx);
  assert.match(html, /<h2>Sparziel<\/h2><p>noch keins/);
  finance.onChange({ target: { dataset: { a: 'fgamt' }, value: '8000' } }, {}, ctx);
  assert.deepEqual(store.get('cx.fingoal'), { amt: 800000, basis: 'nw' });
  html = finance.render({ area: 'finance', view: 'overview' }, ctx);
  assert.match(html, /class="vis vnote"[^>]*aria-label="Sparziel zu 50 % erreicht/);
  finance.onChange({ target: { dataset: { a: 'fgbasis' }, value: 'invest' } }, {}, ctx);
  assert.match(finance.render({ area: 'finance', view: 'overview' }, ctx), /aria-label="Sparziel zu 38 % erreicht/);
  finance.onChange({ target: { dataset: { a: 'fgamt' }, value: '' } }, {}, ctx);
  assert.match(finance.render({ area: 'finance', view: 'overview' }, ctx), /noch keins/);
});
