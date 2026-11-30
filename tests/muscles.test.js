import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { DEF } from '../js/areas/training/plan-default.js';
import { weekLoad, muscleFigure, muscleList, MUSCLES, CAT_MUSCLES, FRONT, BACK, fillFor } from '../js/areas/training/muscles.js';
import * as training from '../js/areas/training/index.js';
import * as home from '../js/areas/cockpit/home.js';
import { createStore } from '../js/core/store.js';
import { memBackend } from './helpers.js';

const GROUPS = ['chest', 'frontdelt', 'sidedelt', 'reardelt', 'biceps', 'triceps', 'forearms', 'abs', 'obliques', 'traps', 'upperback', 'lats', 'lowerback',
  'glutes', 'abductors', 'adductors', 'quads', 'hamstrings', 'calves', 'tibialis'];

test('the muscle groups of the chart, and every exercise category lights up some of them', () => {
  assert.deepEqual(MUSCLES.map(m => m[0]).sort(), [...GROUPS].sort());
  const names = new Set(GROUPS);
  for (const c of ['push', 'pull', 'sch', 'quad', 'hk', 'ws', 'core', 'ath']) {
    assert.ok(CAT_MUSCLES[c].length, c);
    for (const m of CAT_MUSCLES[c]) assert.ok(names.has(m), `${c} → ${m}`);
  }
  assert.deepEqual(CAT_MUSCLES.sch.sort(), ['frontdelt', 'reardelt', 'sidedelt', 'traps']);
  assert.deepEqual(CAT_MUSCLES.prep, []);
  // every group is drawn somewhere, front or back
  const drawn = new Set([...FRONT, ...BACK].map(p => p[0]));
  for (const g of GROUPS) assert.ok(drawn.has(g), `${g} is drawn`);
});

test('the week load: done sets against the plan per muscle group, only this week', () => {
  const sess = {
    's_2026-11-23_mo': { day: 'mo', date: '2026-11-23', sets: { pistol: [{ ok: true }, { ok: true }, { ok: true }], nordic: [{ ok: true }, { ok: false }] } },
    's_2026-11-16_mo': { day: 'mo', date: '2026-11-16', sets: { pistol: [{ ok: true }, { ok: true }, { ok: true }] } },
  };
  const w = weekLoad(DEF, sess, '2026-11-23');
  assert.equal(w.groups.quads.done, 3, 'pistol squats: three quad sets this week, last week does not count');
  assert.equal(w.groups.hamstrings.done, 1);
  assert.equal(w.groups.chest.done, 0);
  assert.equal(w.total.done, 4);
});

test('colour by load: dark untrained, then three steps – trained once, half the sets, all of them', () => {
  const [none, once, half, full] = ['#48484e', '#78787e', '#b4b4b9', '#ffffff'];
  assert.equal(fillFor(0), none);
  assert.equal(fillFor(0.05), once);
  assert.equal(fillFor(0.49), once);
  assert.equal(fillFor(0.5), half);
  assert.equal(fillFor(0.99), half);
  assert.equal(fillFor(1), full);
});

test('the figure: front and back side by side like an anatomy chart, every plate named', () => {
  const w = weekLoad(DEF, { 's_2026-11-23_mo': { day: 'mo', date: '2026-11-23', sets: { pistol: [{ ok: true }] } } }, '2026-11-23');
  const svg = muscleFigure(w);
  assert.match(svg, /<div class="mfig"[^>]*>[\s\S]*class="mface front"[\s\S]*class="mface back"/);
  assert.match(svg, /<path class="mg" data-m="quads"[^>]*fill="#[0-9a-f]{6}"[^>]*><title>Quadrizeps: 1 von \d+ Sätzen<\/title>/);
  assert.match(svg, /data-m="tibialis"[\s\S]*<title>Schienbein: 0 von \d+ Sätzen<\/title>/, 'the shins, added to the chart');
  assert.doesNotMatch(svg, /data-a="mflip"/, 'no turning: both sides are shown');
  assert.match(svg, /class="minfo"/);
  assert.match(svg, /role="img" aria-label="Muskeln diese Woche:[^"]*Quadrizeps 1\/\d+/);
  assert.match(muscleFigure(w, { mini: true }), /class="mfig mini"/);
  assert.match(muscleList(w), /Schienbein/);
});

test('the training page and the overview show the figure for this week; the 3D figure is gone', () => {
  const store = createStore(memBackend());
  store.set('train.sess', { 's_2026-11-23_mo': { day: 'mo', date: '2026-11-23', sets: { pistol: [{ ok: true }] } } });
  const ctx = { store, now: () => new Date(2026, 10, 25, 9, 0), rerender() {}, toast() {}, go() {} };
  training.reload(ctx);
  const page = training.render({ area: 'training', view: 'day', day: null }, ctx);
  assert.match(page, /<section class="blk mbody">[\s\S]*Muskeln diese Woche[\s\S]*class="mfig"/);
  home.onNavigate(null, ctx);
  const tile = (home.render({ area: 'cockpit' }, ctx).split('data-w="train"')[1] || '').split('<section class="w ')[0];
  assert.match(tile, /class="mfig mini"/);
  assert.equal(existsSync(new URL('../js/areas/training/figure3d.js', import.meta.url)), false);
});

test('a legend says what the four shades mean', async () => {
  const { muscleLegend, STEPS } = await import('../js/areas/training/muscles.js');
  const html = muscleLegend();
  for (const s of STEPS) assert.ok(html.includes(s), s);
  assert.match(html, /Nicht trainiert[\s\S]*Mindestens 1 Satz[\s\S]*Ab 50 % der Sätze[\s\S]*Alle Sätze/);
});
