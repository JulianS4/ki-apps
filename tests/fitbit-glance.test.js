import test from 'node:test';
import assert from 'node:assert/strict';
import { series, normal, verdict, glance, PICK } from '../js/areas/body/glance.js';
import { addDays } from '../js/core/dates.js';

const T = '2026-12-07';
// n days back from T with a value from fn(i) (i = 0 is T); null leaves the day out
function mkDays(n, fn) {
  const out = {};
  for (let i = 0; i < n; i++) { const v = fn(i); if (v) out[addDays(T, -i)] = v; }
  return out;
}

test('glance: series keeps gaps as null, oldest first', () => {
  const days = { [T]: { rhr: 50 }, [addDays(T, -2)]: { rhr: 54 } };
  assert.deepEqual(series(days, PICK.rhr, T, 3), [{ d: addDays(T, -2), v: 54 }, { d: addDays(T, -1), v: null }, { d: T, v: 50 }]);
});

test('glance: no normal below 5 values; the 30 days before the day count', () => {
  const few = mkDays(5, i => (i ? { rhr: 50 } : null)); // 4 values before T
  assert.equal(normal(few, PICK.rhr, T), null);
  const many = mkDays(40, i => ({ rhr: i < 31 ? 50 + (i % 2) * 2 : 90 }));
  const n = normal(many, PICK.rhr, T);
  assert.equal(n.n, 30);
  assert.equal(n.avg, 51);
  assert.equal(n.sd, 1);
});

test('glance: verdict – lower pulse is better, higher HRV is better, same spread is "wie sonst"', () => {
  const nm = { avg: 50, sd: 2, n: 10 };
  assert.equal(verdict(47, nm, true), 'besser');
  assert.equal(verdict(53, nm, true), 'schlechter');
  assert.equal(verdict(50.5, nm, true), 'wie sonst');
  assert.equal(verdict(53, nm, false), 'besser');
  assert.equal(verdict(50, { avg: 50, sd: 0, n: 10 }, false), 'wie sonst');
  assert.equal(verdict(60, { avg: 50, sd: 0, n: 10 }, false), 'besser');
  assert.equal(verdict(50, null, false), null);
});

test('glance: freshly connected – values, but no normal and no verdict', () => {
  const g = glance({ status: 'ok', days: mkDays(3, () => ({ rhr: 52, hrv: 40, steps: 9000, sleep: { asleep: 420 } })) }, T);
  assert.equal(g.rhr.last.v, 52);
  assert.equal(g.rhr.normal, null);
  assert.equal(g.rhr.verdict, null);
  assert.equal(g.rhr.line.length, 14);
  assert.equal(g.sleep.bars.length, 7);
});

test('glance: steps of today are half a day – no verdict; a past day gets one', () => {
  const days = mkDays(20, i => ({ steps: i ? 8000 + (i % 2) * 400 : 2000 }));
  const g = glance({ days }, T);
  assert.equal(g.steps.today, true);
  assert.equal(g.steps.last.v, 2000);
  assert.equal(g.steps.verdict, null);
  const y = glance({ days: mkDays(20, i => (i ? { steps: 3000 + (i % 2) * 400 } : null)) }, T);
  assert.equal(y.steps.today, false);
  assert.equal(y.steps.last.d, addDays(T, -1));
});

test('glance: a missing last night shows the night before, bars end there', () => {
  const g = glance({ days: mkDays(10, i => (i >= 2 ? { sleep: { asleep: 400 + i } } : { steps: 10 })) }, T);
  assert.equal(g.sleep.last.d, addDays(T, -2));
  assert.equal(g.sleep.last.v, 402);
  assert.equal(g.sleep.bars[6].d, T);
  assert.equal(g.sleep.bars[6].v, null);
});

test('glance: SpO2 and skin temperature only warn when something stands out', () => {
  const g = glance({ days: { [T]: { spo2: 92, temp: 0.4 } } }, T);
  assert.deepEqual(g.warn, ['SpO2 niedrig: 92 %']);
  const h = glance({ days: { [T]: { spo2: 97, temp: -1.2 } } }, T);
  assert.deepEqual(h.warn, ['Hauttemperatur -1,2 °C']);
  assert.equal(h.spo2.v, 97);
});

test('glance: nothing from the watch yet – null', () => {
  assert.equal(glance(null, T), null);
});

// ---- Task 2: the view on Gesundheit ----
import { fitbitGlance, glanceLine } from '../js/areas/body/glanceview.js';
import { createStore } from '../js/core/store.js';
import { memBackend } from './helpers.js';
import * as body from '../js/areas/body/index.js';

const full = () => ({ status: 'ok', at: '2026-12-07T08:00:00.000Z', days: mkDays(40, i => ({ rhr: 52 + (i % 3), hrv: 45 + (i % 4), steps: i ? 8000 + i * 10 : 6430, sleep: { asleep: 400 + (i % 5) * 10, bed: '23:00', wake: '06:30' }, spo2: 96, temp: 0.2 })) });

test('view: three cards – Schlaf, Erholung, Bewegung – each with a small graph that says its values', () => {
  const html = fitbitGlance(glance(full(), T));
  for (const h of ['Schlaf', 'Erholung', 'Bewegung']) assert.match(html, new RegExp(`<p class="k">${h}</p>`));
  assert.equal((html.match(/<svg class="mg[^"]*" [^>]*role="img"/g) || []).length, 4); // sleep bars, pulse line, HRV line, step bars
  assert.match(html, /aria-label="Schlaf, letzte 7 Nächte:[^"]*6 h 40[^"]*"/);
  assert.match(html, /class="gl"/); // goal line at 8 h / 8000 steps
  assert.match(html, /class="nb"/); // normal band behind pulse and HRV
  assert.match(html, /6\.430/);
  assert.match(html, /heute bisher/);
  assert.match(html, /SpO2 96 %/);
  assert.doesNotMatch(html, /Letzte Nächte|Letzte Trainings|<table/);
});

test('view: freshly connected – numbers without normal band or verdict', () => {
  const html = fitbitGlance(glance({ days: mkDays(2, () => ({ rhr: 52, hrv: 40 })) }, T));
  assert.match(html, /52 bpm/);
  assert.doesNotMatch(html, /class="nb"/);
  assert.doesNotMatch(html, /besser|schlechter|wie sonst/);
  assert.match(html, /Noch keine Nacht/);
});

test('view: a warning stands out; a sign-in that ran out says so', () => {
  const h = full(); h.days[T].spo2 = 92; h.status = 'neu-verbinden';
  const html = fitbitGlance(glance(h, T));
  assert.match(html, /class="note warnl"[^>]*>[^<]*SpO2 niedrig: 92 %/);
  assert.match(html, /Anmeldung abgelaufen/);
});

test('view: the line for the overview tile', () => {
  assert.equal(glanceLine(glance(full(), T)), 'Schlaf 6 h 40 · Ruhepuls 52 · 6.430 Schritte');
  assert.equal(glanceLine(glance({ days: {} }, T)), '');
  assert.equal(glanceLine(null), '');
});

test('view: Gesundheit uses the glance, and shows nothing of Fitbit without a watch', () => {
  const store = createStore(memBackend()), ctx = { store, now: () => new Date(2026, 11, 7, 9, 0), rerender() {}, toast() {} };
  assert.doesNotMatch(body.render({ area: 'body', view: 'overview' }, ctx), /<h2>Fitbit<\/h2>/);
  store.set('cx.health', full());
  const html = body.render({ area: 'body', view: 'overview' }, ctx);
  assert.match(html, /<h2>Fitbit<\/h2>[\s\S]*<p class="k">Erholung<\/p>/);
});

// ---- Task 3: overview tile, English, offline cache ----
import * as home from '../js/areas/cockpit/home.js';
import fs from 'node:fs';

test('overview: the Gesundheit tile has the Fitbit line', () => {
  const store = createStore(memBackend()), ctx = { store, now: () => new Date(2026, 11, 7, 9, 0), rerender() {}, toast() {} };
  store.set('cx.health', full());
  assert.match(home.render({ area: 'cockpit' }, ctx), /w-health[\s\S]*Schlaf 6 h 40 · Ruhepuls 52 · 6\.430 Schritte/);
});

test('english: the glance speaks English', async () => {
  const { tr } = await import('../js/core/i18n.js');
  const pairs = [['Erholung', 'Recovery'], ['Bewegung', 'Activity'], ['besser als sonst', 'better than usual'], ['schlechter als sonst', 'worse than usual'], ['wie sonst', 'as usual'],
    ['letzte Nacht', 'last night'], ['heute bisher', 'today so far'], ['Linie: 8 h', 'Line: 8 h'], ['Linie: 8.000 Schritte', 'Line: 8.000 steps'], ['auf einen Blick', 'at a glance'],
    ['Mehr Details in der Google-Health-App.', 'More detail in the Google Health app.'], ['Grau: dein Normalbereich der letzten 30 Tage', 'Grey: your normal range of the last 30 days'],
    ['Noch keine Nacht von der Uhr.', 'No night from the watch yet.'], ['Noch keine Schritte von der Uhr.', 'No steps from the watch yet.'], ['Noch kein Ruhepuls und keine HRV von der Uhr.', 'No resting pulse or HRV from the watch yet.'],
    ['SpO2 niedrig: 92 %', 'SpO2 low: 92 %'], ['Schlaf 6 h 40 · Ruhepuls 52 · 6.430 Schritte', 'Sleep 6 h 40 · Resting pulse 52 · 6.430 steps'], ['normal 52 bpm', 'normal 52 bpm']];
  for (const [d, e] of pairs) assert.equal(tr(d), e, d);
});

test('offline: the glance files are cached, cache v30', () => {
  const sw = fs.readFileSync(new URL('../sw.js', import.meta.url), 'utf8');
  assert.match(sw, /ki-apps-v30/);
  for (const f of ['js/areas/body/glance.js', 'js/areas/body/glanceview.js']) assert.ok(sw.includes(`'${f}'`), f);
});
