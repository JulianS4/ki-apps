import test from 'node:test';
import assert from 'node:assert/strict';
import { createStore } from '../js/core/store.js';
import { memBackend } from './helpers.js';
import { gcalOn, gcalTime } from '../js/areas/cockpit/gcal.js';
import * as calendar from '../js/areas/cockpit/calendar.js';
import * as home from '../js/areas/cockpit/home.js';

const EVENTS = [
  { id: 'a', t: 'Zahnarzt', s: '2026-11-30T09:30', e: '2026-11-30T10:15', ort: 'Praxis' },
  { id: 'b', t: 'Urlaub', s: '2026-12-01', e: '2026-12-03', ganz: true },
  { id: 'c', t: 'Spät', s: '2026-11-30T23:00', e: '2026-12-01T01:00' },
];
const mk = (now = new Date(2026, 10, 30, 8, 0)) => {
  const store = createStore(memBackend());
  store.set('cx.gcal', { at: '2026-11-30T07:00:00.000Z', events: EVENTS });
  return { store, now: () => now, rerender() {}, toast() {} };
};

test('which events touch a day, and how their time reads', () => {
  const ctx = mk();
  assert.deepEqual(gcalOn(ctx, '2026-11-30').map(e => e.t), ['Zahnarzt', 'Spät']);
  assert.deepEqual(gcalOn(ctx, '2026-12-02').map(e => e.t), ['Urlaub']);
  assert.equal(gcalTime(EVENTS[0], '2026-11-30'), '09:30–10:15');
  assert.equal(gcalTime(EVENTS[1], '2026-12-02'), 'ganztägig');
  assert.equal(gcalTime(EVENTS[2], '2026-12-01'), 'bis 01:00');
  assert.equal(gcalTime(EVENTS[2], '2026-11-30'), 'ab 23:00');
});

test('Kalender: Google events on their days, first; examples hide them', () => {
  const ctx = mk();
  const html = calendar.render({ area: 'calendar' }, ctx);
  const mon = html.split('data-day="2026-11-30"')[1].split('<section')[0];
  assert.match(mon, /class="ev ev-cal"><b>Zahnarzt<\/b><small>09:30–10:15 · Praxis<\/small>/);
  assert.match(html.split('data-day="2026-12-02"')[1].split('<section')[0], /Urlaub[\s\S]*ganztägig/);
  assert.match(html, /Google Kalender/);
  ctx.store.set('cx.demo', true);
  assert.doesNotMatch(calendar.render({ area: 'calendar' }, ctx), /Zahnarzt/);
});

test('Übersicht: today’s next Google events in "Jetzt wichtig", past ones not', () => {
  const ctx = mk(new Date(2026, 10, 30, 11, 0));
  home.onNavigate(null, ctx);
  const html = home.render({ area: 'cockpit' }, ctx);
  assert.match(html, /<b>Spät<\/b><small>ab 23:00<\/small>/);
  assert.doesNotMatch(html, /<b>Zahnarzt<\/b>/);
});
