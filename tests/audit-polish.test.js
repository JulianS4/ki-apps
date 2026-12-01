import test from 'node:test';
import assert from 'node:assert/strict';
import { createStore } from '../js/core/store.js';
import { memBackend } from './helpers.js';
import { autoSources } from '../js/areas/cockpit/inbox.js';
import * as imports from '../js/areas/cockpit/imports.js';
import * as integrations from '../js/areas/cockpit/integrations.js';
import * as settings from '../js/areas/settings.js';
import * as recovery from '../js/areas/recovery/index.js';
import * as school from '../js/areas/cockpit/school.js';
import { tr } from '../js/core/i18n.js';

const mk = () => ({ store: createStore(memBackend()), now: () => new Date(2026, 11, 1, 19, 0), rerender() {}, toast() {}, go() {} });
const cloudOn = { state: () => ({ phase: 'on', email: 'x@example.com', msg: '', conn: { url: 'https://abcdefghij.supabase.co' }, keys: { list: [], fresh: null, msg: '' } }), keys: { load() {} } };
const NOTION = { at: '2026-12-01T17:45:00.000Z', hash: 'h', accounts: [], balances: [], transactions: [], projects: [], log: [], pillars: [] };
const withAuto = ctx => {
  ctx.store.set('cx.inbox.notion', NOTION);
  ctx.store.set('cx.inbox.vault', { at: '2026-12-01T17:30:00.000Z', hash: 'v', name: 'Second Brain', notes: [] });
  ctx.store.set('cx.gcal', { at: '2026-12-01T17:45:00.000Z', events: [] });
  return ctx;
};

test('what the server brings by itself: Notion, Obsidian and Google Kalender with their stand', () => {
  assert.deepEqual(autoSources(mk()), { notion: null, obsidian: null, gcal: null });
  assert.deepEqual(autoSources(withAuto(mk())), { notion: NOTION.at, obsidian: '2026-12-01T17:30:00.000Z', gcal: '2026-12-01T17:45:00.000Z' });
});

test('Import: sources that come by themselves say so, instead of “so aktuell wie die letzte Datei”', () => {
  const ctx = withAuto(mk());
  imports.onNavigate(null, ctx);
  const html = imports.render({ area: 'import' }, ctx);
  assert.match(html, /automatisch alle 15 Minuten/);
  assert.match(html, /<h2>Notion<\/h2><span class="pill ok">automatisch<\/span>/);
  assert.match(html, /<h2>Obsidian<\/h2><span class="pill ok">automatisch<\/span>/);
  assert.doesNotMatch(html, /die nächste Datei bringt sie mit/);
  const plain = mk();
  imports.onNavigate(null, plain);
  assert.match(imports.render({ area: 'import' }, plain), /so aktuell wie die letzte Datei/);
});

test('Einstellungen: with the server, Notion, Obsidian and Google Kalender are shown as automatic and the privacy text no longer says “ohne Cloud”', () => {
  const ctx = withAuto(mk());
  const html = integrations.sections({ ...ctx, cloud: cloudOn });
  assert.doesNotMatch(html, /Die App liest Notion nicht selbst/);
  assert.match(html, /<h2>Notion<\/h2><span class="pill ok">automatisch<\/span>/);
  assert.match(html, /<h2>Obsidian<\/h2><span class="pill ok">automatisch<\/span>/);
  assert.match(html, /<h2>Google Kalender<\/h2><span class="pill ok">automatisch<\/span>/);
  assert.doesNotMatch(html, /ohne Konto und ohne Cloud/);
  const off = integrations.sections(mk());
  assert.match(off, /ohne Konto und ohne Cloud/);
  assert.match(off, /Server &amp; Abgleich/);
});

test('Einstellungen: the accent colour no longer claims to colour the muscle figure', () => {
  assert.doesNotMatch(settings.render({ area: 'settings' }, mk()), /Muskelfigur/);
});

test('Recovery: the planned bed time comes “aus deiner Wochenroutine”, in German', () => {
  const html = recovery.render({ area: 'recovery', view: 'today' }, mk());
  assert.match(html, /aus deiner Wochenroutine/);
  assert.doesNotMatch(html, /Week Routine/);
});

test('Arbeit & Lernen: no departments yet says so', () => {
  const ctx = mk();
  school.onNavigate && school.onNavigate(null, ctx);
  assert.match(school.render({ area: 'school', view: 'overview' }, ctx), /<h2>Abteilungen<\/h2>[\s\S]*Noch keine Abteilung eingetragen/);
});

test('English: texts that stayed German in the check', () => {
  assert.equal(tr('Quartals-Check fällig · 0/8'), 'Quarterly check due · 0/8');
  assert.equal(tr('ab 20:30 · 0/7'), 'from 20:30 · 0/7');
  assert.equal(tr('Übung 1 von 9'), 'Exercise 1 of 9');
  assert.equal(tr('Diese Woche (Mo 30.11.–Di 1.12.)'), 'This week (Mon 30.11.–Tue 1.12.)');
  assert.equal(tr('Cat-Cow, Thread the Needle, Wall Slides und 6 weitere'), 'Cat-Cow, Thread the Needle, Wall Slides and 6 more');
  assert.equal(tr('5 Notizen durchsucht'), '5 notes searched');
  assert.equal(tr('3 × 6–10 Wdh'), '3 × 6–10 reps');
  assert.equal(tr('November 2026'), 'November 2026');
  assert.equal(tr('Dezember: Einnahmen'), 'December: income');
  assert.equal(tr('Heute dran'), 'Due today');
  assert.equal(tr('Trainingsplan kritisch überprüfen'), 'Review the training plan critically');
});

test('English: no dictionary key holds a digit (numbers are always {n}, a key with a digit never matches)', async () => {
  const { EN } = await import('../js/core/lang-en.js');
  assert.deepEqual(Object.keys(EN).filter(k => /\d/.test(k)), []);
  assert.equal(tr('SpO2'), 'SpO2');
  assert.equal(tr('Ø 7 Tage 54,3'), 'Ø 7 days 54,3');
  assert.equal(tr('3D-Gehirn'), '3D brain');
  assert.equal(tr('5-km-Zeit überprüfen'), 'Check the 5 km time');
});
