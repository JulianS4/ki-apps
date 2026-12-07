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
