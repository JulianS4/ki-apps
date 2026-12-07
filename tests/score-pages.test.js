import test from 'node:test';
import assert from 'node:assert/strict';
import { createStore } from '../js/core/store.js';
import { memBackend } from './helpers.js';
import { parseRoute } from '../js/core/routes.js';
import { NAV } from '../js/areas/cockpit/nav.js';
import * as score from '../js/areas/score/index.js';
import * as focus from '../js/areas/focus/index.js';
import * as routines from '../js/areas/routines/index.js';
import * as home from '../js/areas/cockpit/home.js';
import { newRun, setRun } from '../js/areas/focus/logic.js';
import { saveHabit } from '../js/areas/routines/habits.js';

const T = '2026-12-07';
const mk = () => ({ store: createStore(memBackend()), now: () => new Date(2026, 11, 7, 19, 0), rerender() {}, toast() {}, go() {} });

test('pages: the new addresses', () => {
  assert.deepEqual(parseRoute('#score'), { area: 'score', day: null });
  assert.deepEqual(parseRoute('#score/2026-12-01'), { area: 'score', day: '2026-12-01' });
  assert.deepEqual(parseRoute('#score/quatsch'), { area: 'score', day: null });
  assert.deepEqual(parseRoute('#fokus'), { area: 'focus' });
  assert.deepEqual(parseRoute('#routinen/gewohnheiten'), { area: 'routines', view: 'habits' });
});

test('pages: Tages-Score and Fokus are in the navigation', () => {
  const keys = NAV.map(n => n[0]);
  assert.ok(keys.includes('score'));
  assert.ok(keys.includes('focus'));
  assert.equal(keys.indexOf('score'), keys.indexOf('cockpit') + 1);
});

test('pages: the score page says when there is too little data, and shows the five areas', () => {
  const ctx = mk();
  const empty = score.render({ area: 'score', day: null }, ctx);
  assert.match(empty, /Noch zu wenig Daten/);
  ctx.store.set('rec.morning', { [T]: { schlaf: 4, energie: 4, muskeln: 4, bed: '23:00', wake: '06:30' } });
  ctx.store.set('cx.tasks', [{ id: 't1', text: 'A', done: true, upd: T }]);
  const html = score.render({ area: 'score', day: null }, ctx);
  for (const n of ['Gesundheit', 'Produktivität', 'Lernen &amp; Karriere', 'Finanzen', 'Disziplin']) assert.match(html, new RegExp(n));
  assert.match(html, /aus 2 von 5 Bereichen/);
  assert.match(html, /läuft noch/);
  assert.match(html, /Morgen-Check 12\/15/);
  assert.match(score.render({ area: 'score', day: '2026-12-06' }, ctx), /href="#score\/2026-12-07"/);
});

test('pages: the focus page starts a timer and shows a running one', () => {
  const ctx = mk();
  const idle = focus.render({ area: 'focus' }, ctx);
  assert.match(idle, /data-a="fstart"/);
  assert.match(idle, /Pomodoro/);
  setRun(ctx, newRun({ mode: 'pomo', kind: 'lernen', ref: 'Mathe' }, ctx.now().getTime() - 5 * 60000));
  const run = focus.render({ area: 'focus' }, ctx);
  assert.match(run, /data-left/);
  assert.match(run, /20:00/);
  assert.match(run, /Abbrechen/);
  assert.match(run, /Mathe/);
});

test('pages: the focus chip shows only while a timer runs', () => {
  const ctx = mk();
  assert.equal(focus.focusChip(ctx), '');
  setRun(ctx, newRun({ mode: 'free', min: 30, kind: 'sonst' }, ctx.now().getTime()));
  assert.match(focus.focusChip(ctx), /Fokus bis 19:30/);
});

test('pages: Gewohnheiten tab lists a habit with its streak', () => {
  const ctx = mk();
  assert.match(routines.header({ area: 'routines', view: 'habits' }), /#routinen\/gewohnheiten/);
  assert.match(routines.render({ area: 'routines', view: 'habits' }, ctx), /Noch keine Gewohnheit/);
  saveHabit(ctx, { name: 'Lesen', emoji: '📖', days: [] });
  const html = routines.render({ area: 'routines', view: 'habits' }, ctx);
  assert.match(html, /Lesen/);
  assert.match(html, /0 Tage/);
  assert.match(html, /data-a="habit"/);
});

test('pages: the overview has a score tile with today’s habits', () => {
  const ctx = mk();
  saveHabit(ctx, { name: 'Lesen', emoji: '', days: [] });
  const html = home.render({ area: 'cockpit' }, ctx);
  assert.match(html, /w-score/);
  assert.match(html, /Tages-Score/);
  assert.match(html, /data-a="habit"/);
});
