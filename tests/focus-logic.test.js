import test from 'node:test';
import assert from 'node:assert/strict';
import { createStore } from '../js/core/store.js';
import { memBackend } from './helpers.js';
import { POMO, newRun, left, advance, nextWork, cancel, pauseRun, resumeRun, focusDays, addSession, getRun, setRun, dayMinutes, weekMinutes, byRef, focusStreak } from '../js/areas/focus/logic.js';

const T0 = new Date(2026, 11, 7, 10, 0).getTime();
const min = m => T0 + m * 60000;
const pomo = () => newRun({ mode: 'pomo', kind: 'lernen', ref: 'Mathe', note: '' }, T0);
const mk = () => ({ store: createStore(memBackend()), now: () => new Date(2026, 11, 7, 19, 0) });

test('focus: pomodoro is 25 / 5, a long break after four rounds', () => {
  assert.deepEqual(POMO, { work: 25, short: 5, long: 15, rounds: 4 });
  const r = pomo();
  assert.equal(r.phase, 'work');
  assert.equal(r.round, 1);
  assert.equal(left(r, min(10)), 900);
});

test('focus: closed past the work end, the session is saved once and the break follows', () => {
  const a = advance(pomo(), min(27));
  assert.equal(a.sessions.length, 1);
  assert.deepEqual({ ...a.sessions[0], id: 'x' }, { id: 'x', day: '2026-12-07', start: '10:00', min: 25, kind: 'lernen', ref: 'Mathe', note: '' });
  assert.equal(a.run.phase, 'break');
  assert.equal(left(a.run, min(27)), 180);
  assert.equal(advance(a.run, min(27)).sessions.length, 0);
});

test('focus: past the break it waits for the next round', () => {
  const a = advance(pomo(), min(40));
  assert.equal(a.sessions.length, 1);
  assert.equal(a.run.phase, 'wait');
  assert.equal(a.run.round, 2);
  assert.equal(advance(a.run, min(90)).sessions.length, 0);
  const w = nextWork(a.run, min(41));
  assert.equal(w.phase, 'work');
  assert.equal(left(w, min(41)), 1500);
});

test('focus: the fourth round ends in a long break', () => {
  let r = pomo(), t = 0;
  for (let i = 0; i < 3; i++) { t += 30; r = nextWork(advance(r, min(t)).run, min(t)); }
  assert.equal(r.round, 4);
  const a = advance(r, min(t + 25));
  assert.equal(a.run.phase, 'break');
  assert.equal(left(a.run, min(t + 25)), 900);
});

test('focus: a free session ends without a break', () => {
  const r = newRun({ mode: 'free', min: 50, kind: 'projekt', ref: 'p1', note: 'Shop' }, T0);
  assert.equal(advance(r, min(49)).sessions.length, 0);
  const a = advance(r, min(60));
  assert.equal(a.sessions[0].min, 50);
  assert.equal(a.run, null);
});

test('focus: cancelling keeps the minutes from five on', () => {
  assert.equal(cancel(pomo(), min(4)), null);
  assert.equal(cancel(pomo(), min(12)).min, 12);
});

test('focus: paused time does not count', () => {
  const p = pauseRun(pomo(), min(10));
  assert.equal(left(p, min(30)), 900);
  assert.equal(advance(p, min(60)).sessions.length, 0);
  const r = resumeRun(p, min(30));
  assert.equal(left(r, min(35)), 600);
});

test('focus: sessions are stored once per id, minutes add up', () => {
  const ctx = mk(), s = advance(pomo(), min(27)).sessions[0];
  addSession(ctx, s);
  addSession(ctx, s);
  addSession(ctx, { ...s, id: 'other', min: 10, day: '2026-12-05', kind: 'projekt', ref: 'p1' });
  const m = focusDays(ctx);
  assert.equal(m['2026-12-07'].length, 1);
  assert.equal(dayMinutes(m['2026-12-07']), 25);
  assert.equal(weekMinutes(m, '2026-11-30'), 10);
  assert.equal(weekMinutes(m, '2026-12-07'), 25);
  assert.deepEqual(byRef(m, '2026-12-01', '2026-12-07'), [{ kind: 'lernen', ref: 'Mathe', min: 25 }, { kind: 'projekt', ref: 'p1', min: 10 }]);
});

test('focus: the running timer is kept on this device', () => {
  const ctx = mk();
  assert.equal(getRun(ctx), null);
  setRun(ctx, pomo());
  assert.equal(getRun(ctx).phase, 'work');
  setRun(ctx, null);
  assert.equal(getRun(ctx), null);
  ctx.store.set('focus.run', { phase: 'work' });
  assert.equal(getRun(ctx), null);
});

test('focus: the streak counts days with focus, an empty today does not end it', () => {
  const m = { '2026-12-05': [{ id: 'a', min: 25 }], '2026-12-06': [{ id: 'b', min: 10 }] };
  assert.equal(focusStreak(m, '2026-12-07'), 2);
  assert.equal(focusStreak({ ...m, '2026-12-07': [{ id: 'c', min: 5 }] }, '2026-12-07'), 3);
  assert.equal(focusStreak({ '2026-12-04': [{ id: 'a', min: 25 }] }, '2026-12-07'), 0);
});
