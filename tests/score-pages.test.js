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

test('cross-cutting: focus sessions and habits travel to the server, the running timer stays here', async () => {
  const { syncable } = await import('../js/core/sync.js');
  assert.equal(syncable('focus.days'), true);
  assert.equal(syncable('focus.run'), false);
  assert.equal(syncable('rout.habits'), true);
  assert.equal(syncable('rout.habitdays'), true);
});

test('cross-cutting: a backup adds habit ticks and focus days per day instead of replacing them', async () => {
  const { importBackup } = await import('../js/core/backup.js');
  const ctx = mk();
  ctx.store.set('rout.habitdays', { [T]: { h1: true } });
  ctx.store.set('focus.days', { [T]: [{ id: 'a', min: 25, kind: 'sonst', ref: '' }] });
  importBackup({ app: 'ki-apps', v: 1, data: { 'rout.habitdays': { '2026-12-01': { h1: true } }, 'focus.days': { '2026-12-01': [{ id: 'b', min: 10, kind: 'sonst', ref: '' }] } } }, ctx.store);
  assert.deepEqual(Object.keys(ctx.store.get('rout.habitdays')).sort(), ['2026-12-01', T]);
  assert.deepEqual(Object.keys(ctx.store.get('focus.days')).sort(), ['2026-12-01', T]);
});

test('cross-cutting: the new pages speak English', async () => {
  const { tr } = await import('../js/core/i18n.js');
  const pairs = [['Tages-Score', 'Daily score'], ['Noch zu wenig Daten', 'Not enough data yet'], ['aus 3 von 5 Bereichen', 'from 3 of 5 areas'], ['Gewohnheiten', 'Habits'], ['Fokus', 'Focus'],
    ['Neue Gewohnheit', 'New habit'], ['Pomodoro 25 / 5', 'Pomodoro 25 / 5'], ['Fokus bis 19:30', 'Focus until 19:30'], ['Morgen-Check 12/15', 'Morning check 12/15'], ['Protein 140 / 160 g', 'Protein 140 / 160 g'],
    ['2 Aufgaben', '2 tasks'], ['50 min Fokus', '50 min focus'], ['Routinen 9/10', 'Routines 9/10'], ['Gewohnheiten 3/3', 'Habits 3/3'], ['läuft noch', 'still running'], ['4 Tage', '4 days'], ['beste 5', 'best 5'],
    ['Lernen & Karriere', 'Learning & career'], ['Produktivität', 'Productivity'], ['Disziplin', 'Discipline'], ['Heute 1 von 2 erledigt.', 'Today 1 of 2 done.'], ['Fokus · Runde 2', 'Focus · round 2']];
  for (const [de, en] of pairs) assert.equal(tr(de), en, de);
});

test('cross-cutting: the new files are cached for offline use, cache v28', async () => {
  const fs = await import('node:fs');
  const sw = fs.readFileSync(new URL('../sw.js', import.meta.url), 'utf8');
  assert.match(sw, /ki-apps-v28/);
  for (const f of ['js/areas/score/logic.js', 'js/areas/score/data.js', 'js/areas/score/index.js', 'js/areas/focus/logic.js', 'js/areas/focus/index.js', 'js/areas/routines/habits.js', 'js/areas/routines/habitsview.js']) assert.ok(sw.includes(`'${f}'`), f);
});
