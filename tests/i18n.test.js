import test from 'node:test';
import assert from 'node:assert/strict';
import { tr, langOf, LANGS } from '../js/core/i18n.js';
import { EN } from '../js/core/lang-en.js';
import { createStore } from '../js/core/store.js';
import { memBackend } from './helpers.js';
import * as settings from '../js/areas/settings.js';

test('language: German unless English was chosen on this device', () => {
  const s = createStore(memBackend());
  assert.equal(langOf(s), 'de');
  s.set('ui.lang', 'en');
  assert.equal(langOf(s), 'en');
  s.set('ui.lang', 'xx');
  assert.equal(langOf(s), 'de');
  assert.deepEqual(LANGS.map(l => l[0]), ['de', 'en']);
});

test('fixed texts, numbers carried over, surrounding spaces kept', () => {
  assert.equal(tr('Einstellungen'), 'Settings');
  assert.equal(tr('  Speichern '), '  Save ');
  assert.equal(tr('3 von 18 Sätzen'), '3 of 18 sets');
  assert.equal(tr('Wasser heute: 1,5 L von 3,5 L'), 'Water today: 1,5 L of 3,5 L');
});

test('lines made of parts and common patterns', () => {
  assert.equal(tr('Training · Life OS'), 'Training · Life OS');
  assert.equal(tr('Einstellungen · Life OS'), 'Settings · Life OS');
  assert.equal(tr('Brust: 2 von 6 Sätzen'), 'Chest: 2 of 6 sets');
  assert.equal(tr('Avocado entfernen'), 'Remove Avocado');
  assert.equal(tr('Neuer Artikel in Gemüse'), 'New item in Vegetables');
  assert.equal(tr('Di 2. · Essen & Trinken'), 'Tue 2. · Food & drink');
});

test('unknown text – the person’s own content – stays as it is', () => {
  assert.equal(tr('Griechischer Joghurt'), 'Griechischer Joghurt');
  assert.equal(tr('Mein eigener Gedanke'), 'Mein eigener Gedanke');
  assert.equal(tr(''), '');
});

test('the dictionary has the main navigation and no empty translations', () => {
  for (const k of ['Übersicht', 'Aufgaben & Projekte', 'Kalender & Routinen', 'Finanzen & Investments', 'Ernährung', 'Gesundheit', 'Wissen', 'KI-Agents']) assert.ok(EN[k], k);
  for (const [k, v] of Object.entries(EN)) assert.ok(typeof v === 'string' && v.trim(), k);
});

test('Einstellungen: switch between Deutsch and English', () => {
  const store = createStore(memBackend());
  const html = settings.render({ area: 'settings' }, { store, now: () => new Date() });
  assert.match(html, /Sprache[\s\S]*data-a="lang" data-v="de"[^>]*aria-pressed="true"[\s\S]*data-a="lang" data-v="en"[^>]*aria-pressed="false"/);
});

test('long dates and nested lists come out in English', () => {
  assert.equal(tr('Montag, 30. November 2026'), 'Monday, 30 November 2026');
  assert.equal(tr('Muskeln diese Woche: Schultern 2/6, Brust 3/6'), 'Muscles this week: Shoulders 2/6, Chest 3/6');
});
