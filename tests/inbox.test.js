import test from 'node:test';
import assert from 'node:assert/strict';
import { createStore } from '../js/core/store.js';
import { memBackend } from './helpers.js';
import { applyInbox } from '../js/areas/cockpit/inbox.js';

const snap = (hash, at, extra = {}) => ({
  at, hash,
  accounts: [{ id: 'acc1', name: 'Giro', kontotyp: 'Girokonto' }],
  balances: [{ id: 'b1', konto: 'acc1', stichtag: '2026-11-01', wert: 100 }],
  transactions: [], projects: [{ id: 'p1', bereich: 'Projekt X', status: 'Aktiv' }], log: [], pillars: [], ...extra,
});
const mk = () => ({ store: createStore(memBackend()), now: () => new Date(2026, 10, 29, 13) });

test('a new Notion snapshot from the server is applied by itself, once', async () => {
  const ctx = mk();
  ctx.store.set('cx.tasks', [{ id: 't', text: 'eigene Aufgabe', done: false, src: 'manuell' }]);
  ctx.store.set('cx.inbox.notion', snap('h1', '2026-11-29T12:00:00.000Z'));
  const r = await applyInbox(ctx);
  assert.ok(r && r.notion > 0);
  assert.equal(ctx.store.get('cx.accounts')[0].name, 'Giro');
  assert.equal(ctx.store.get('cx.accounts')[0].bal, 10000);
  assert.equal(ctx.store.get('cx.projects').find(p => p.name === 'Projekt X').src, 'notion');
  assert.equal(ctx.store.get('cx.tasks')[0].text, 'eigene Aufgabe', 'the app’s own entries stay');
  assert.equal(ctx.store.get('cx.inbox.done'), 'h1');
  const imports = ctx.store.get('cx.imports').length;
  ctx.store.set('cx.inbox.notion', snap('h1', '2026-11-29T12:15:00.000Z'));
  assert.equal(await applyInbox(ctx), null, 'same rows, nothing to do');
  assert.equal(ctx.store.get('cx.imports').length, imports);
  assert.equal(ctx.store.get('cx.sources').notion.at, '2026-11-29T12:15:00.000Z', 'but the stand is fresh');
});

test('a changed snapshot replaces what Notion brought before', async () => {
  const ctx = mk();
  ctx.store.set('cx.inbox.notion', snap('h1', '2026-11-29T12:00:00.000Z'));
  await applyInbox(ctx);
  ctx.store.set('cx.inbox.notion', snap('h2', '2026-11-29T12:30:00.000Z', { projects: [] }));
  await applyInbox(ctx);
  assert.ok(!ctx.store.get('cx.projects').some(p => p.src === 'notion'), 'the Notion project is gone, the app’s own stay');
  assert.equal(ctx.store.get('cx.inbox.done'), 'h2');
});

test('nothing happens without a snapshot, with a broken one, or while the examples are shown', async () => {
  const ctx = mk();
  assert.equal(await applyInbox(ctx), null);
  ctx.store.set('cx.inbox.notion', { at: 'x' });
  assert.equal(await applyInbox(ctx), null);
  ctx.store.set('cx.inbox.notion', snap('h1', '2026-11-29T12:00:00.000Z'));
  ctx.store.set('cx.demo', true);
  assert.equal(await applyInbox(ctx), null);
  assert.equal(ctx.store.get('cx.accounts'), null);
});
