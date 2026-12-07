import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createStore } from '../js/core/store.js';
import { memBackend } from './helpers.js';
import { parseRoute } from '../js/core/routes.js';
import { NAV } from '../js/areas/cockpit/nav.js';
import * as settings from '../js/areas/settings.js';
import { runMigrations } from '../js/core/migrate.js';

const read = f => fs.readFileSync(new URL('../' + f, import.meta.url), 'utf8');

test('arena removed: old arena links land on the overview', () => {
  for (const h of ['#arena', '#arena/woche', '#arena/verlauf', '#arena/einladung?abc']) assert.deepEqual(parseRoute(h), { area: 'cockpit' }, h);
});

test('arena removed: not in the navigation, not in the settings', () => {
  assert.ok(!NAV.some(n => n[0] === 'arena' || n[2] === 'Arena'));
  const ctx = { store: createStore(memBackend()), now: () => new Date(2026, 11, 7, 19, 0) };
  const html = settings.render({ area: 'settings' }, ctx);
  assert.doesNotMatch(html, /Arena|Firebase|Uygar/);
});

test('arena removed: an old arena access on the device is cleared at start', () => {
  const store = createStore(memBackend());
  store.set('arena.conn', { code: 'C'.repeat(22), player: 'julian' });
  store.set('arena.cache', { x: 1 });
  store.set('app.full', true);
  runMigrations(store);
  for (const k of ['arena.conn', 'arena.cache', 'app.full']) assert.equal(store.get(k), null, k);
});

test('arena removed: no arena or Firebase code is shipped, cache v30', () => {
  const sw = read('sw.js');
  assert.match(sw, /ki-apps-v30/);
  assert.doesNotMatch(sw, /arena|firebase/i);
  assert.equal(fs.existsSync(new URL('../js/areas/arena', import.meta.url)), false);
  assert.doesNotMatch(read('js/app.js'), /arena/i);
});
