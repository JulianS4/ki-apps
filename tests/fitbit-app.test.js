import test from 'node:test';
import assert from 'node:assert/strict';
import { createStore } from '../js/core/store.js';
import { memBackend } from './helpers.js';
import { fitbitDay, morningWithFitbit, sleepHours } from '../js/core/fitbit.js';
import * as recovery from '../js/areas/recovery/index.js';
import * as body from '../js/areas/body/index.js';
import * as home from '../js/areas/cockpit/home.js';
import * as settings from '../js/areas/settings.js';

const DAYS = {
  '2026-12-01': { rhr: 54, hrv: 61.5, spo2: 96.2, temp: -0.3, sleep: { bed: '22:40', wake: '06:10', asleep: 412, awake: 38, deep: 70, rem: 95, light: 247 } },
  '2026-11-30': { rhr: 57, hrv: 55, steps: 11234, azm: 42 },
};
const mk = (extra = {}) => {
  const store = createStore(memBackend());
  store.set('cx.health', { at: '2026-12-01T09:00:00.000Z', status: 'ok', days: DAYS, workouts: [{ id: 'ex1', type: 'RUNNING', date: '2026-11-26', start: '16:15', min: 31, km: 5.12, hr: 138 }], ...extra });
  return { store, now: () => new Date(2026, 11, 1, 9, 0), rerender() {}, toast() {}, setStatus() {} };
};

test('a Fitbit night: bed, wake and resting pulse, and the hours asleep', () => {
  const ctx = mk();
  assert.deepEqual(fitbitDay(ctx.store, '2026-12-01'), { bed: '22:40', wake: '06:10', puls: 54 });
  assert.equal(fitbitDay(ctx.store, '2026-11-20'), null);
  assert.equal(sleepHours(DAYS['2026-12-01'].sleep), '6 h 52 min');
});

test('the morning check takes the Fitbit values where the person entered nothing; what they entered wins', () => {
  const ctx = mk();
  ctx.store.set('rec.morning', { '2026-11-30': { schlaf: 4, puls: 60, bed: '23:30', wake: '07:00' }, '2026-12-01': { schlaf: 3, puls: null } });
  const m = morningWithFitbit(ctx.store);
  assert.equal(m['2026-12-01'].puls, 54);
  assert.equal(m['2026-12-01'].schlaf, 3);
  assert.equal(m['2026-11-30'].puls, 60, 'entered by hand');
  assert.equal(m['2026-11-30'].bed, '23:30');
});

test('Recovery: today’s morning check shows the night from the Fitbit', () => {
  const ctx = mk();
  const html = recovery.render({ area: 'recovery', view: 'today' }, ctx);
  assert.match(html, /data-a="bed" value="22:40"/);
  assert.match(html, /data-a="wake" value="06:10"/);
  assert.match(html, /data-a="puls"[^>]*value="54"/);
  assert.match(html, /von deiner Fitbit/);
  assert.match(html, /6 h 52 min geschlafen · Tiefschlaf 70 min · REM 95 min/);
});

test('Recovery: a raised resting pulse from the Fitbit counts as a deload sign', () => {
  const days = {};
  for (let i = 0; i < 14; i++) { const d = new Date(Date.UTC(2026, 10, 18 + i)).toISOString().slice(0, 10); days[d] = { rhr: i >= 10 ? 62 : 54 }; }
  const ctx = mk({ days });
  const html = recovery.render({ area: 'recovery', view: 'cycle' }, ctx);
  assert.match(html, /Ruhepuls erhöht<\/span><span class="s">trifft zu/);
});

test('Gesundheit: a Fitbit section with the last nights, HRV, resting pulse, steps and the latest runs', () => {
  const ctx = mk();
  body.reload && body.reload(ctx);
  const html = body.render({ area: 'body', view: 'overview' }, ctx);
  assert.match(html, /<h2>Fitbit<\/h2>/);
  assert.match(html, /HRV[\s\S]*61,5 ms/);
  assert.match(html, /Ruhepuls[\s\S]*54 bpm/);
  assert.match(html, /6 h 52 min/);
  assert.match(html, /11\.234 Schritte|11 234 Schritte|11234 Schritte/);
  assert.match(html, /Laufen[\s\S]*5,12 km[\s\S]*31 min[\s\S]*Ø 138 bpm/);
});

test('Übersicht and Einstellungen: a Google sign-in that ran out asks to reconnect', () => {
  const ctx = mk({ status: 'neu-verbinden' });
  home.onNavigate(null, ctx);
  assert.match(home.render({ area: 'cockpit' }, ctx), /Fitbit neu verbinden/);
  const cloud = { state: () => ({ phase: 'on', email: 'j@example.com', msg: '', conn: { url: 'https://abcdefghij.supabase.co' }, keys: { list: [], fresh: null, msg: '' } }), keys: { load() {} } };
  const html = settings.render({ area: 'settings' }, { ...ctx, cloud });
  assert.match(html, /<h2>Fitbit<\/h2>[\s\S]*abgelaufen[\s\S]*data-a="gconnect"[^>]*>Mit Google neu verbinden/);
  const fresh = createStore(memBackend());
  assert.match(settings.render({ area: 'settings' }, { store: fresh, now: () => new Date(), cloud }), /<h2>Fitbit<\/h2>[\s\S]*data-a="gconnect"[^>]*>Mit Google verbinden/);
});
