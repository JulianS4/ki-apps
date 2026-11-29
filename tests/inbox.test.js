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

const vault = (hash, notes) => ({ at: '2026-11-29T15:00:00.000Z', name: 'Second Brain', hash, notes });
const NOTES = [
  { path: '05 Wissen/Kreatin.md', text: '# Kreatin\n5 g täglich, auch an Ruhetagen.' },
  { path: '02 Ziele/Ziel 2027.md', text: '---\ntags: [ziel]\n---\n# Ziel 2027\nFit und frei.' },
];

test('the vault from the PC script is applied by itself; Notion and the app’s own notes stay', async () => {
  const ctx = mk();
  ctx.store.set('cx.notes', [{ id: 'own', title: 'Eigene Notiz', body: 'aus der App', topic: 'ohne', tags: [], src: 'manuell' }]);
  ctx.store.set('cx.inbox.notion', snap('h1', '2026-11-29T12:00:00.000Z'));
  await applyInbox(ctx);
  ctx.store.set('cx.inbox.vault', vault('v1', NOTES));
  const r = await applyInbox(ctx);
  assert.ok(r);
  const notes = ctx.store.get('cx.notes');
  assert.deepEqual(notes.map(n => n.title).sort(), ['Eigene Notiz', 'Kreatin', 'Ziel 2027']);
  assert.equal(notes.find(n => n.title === 'Kreatin').src, 'vault');
  assert.equal(ctx.store.get('cx.accounts')[0].name, 'Giro', 'Notion untouched');
  assert.equal(ctx.store.get('cx.inbox.vaultdone'), 'v1');
  assert.equal(ctx.store.get('cx.sources').obsidian.at, '2026-11-29T15:00:00.000Z');
  assert.equal(await applyInbox(ctx), null, 'same vault again: nothing to do');
});

test('a note deleted in Obsidian goes, unless it was changed in the app; edits in Obsidian come in', async () => {
  const ctx = mk();
  ctx.store.set('cx.inbox.vault', vault('v1', NOTES));
  await applyInbox(ctx);
  // changed in the app: the Ziel note
  const notes = ctx.store.get('cx.notes').map(n => (n.title === 'Ziel 2027' ? { ...n, body: n.body + '\nIn der App ergänzt.' } : n));
  ctx.store.set('cx.notes', notes);
  ctx.store.set('cx.inbox.vault', vault('v2', [{ path: '05 Wissen/Kreatin.md', text: '# Kreatin\n3–5 g täglich.' }]));
  await applyInbox(ctx);
  const after = ctx.store.get('cx.notes');
  assert.match(after.find(n => n.title === 'Kreatin').body, /3–5 g/);
  assert.ok(after.some(n => n.title === 'Ziel 2027'), 'changed in the app: kept although gone from the vault');
  ctx.store.set('cx.inbox.vault', vault('v3', []));
  await applyInbox(ctx);
  assert.ok(!ctx.store.get('cx.notes').some(n => n.title === 'Kreatin'), 'untouched and gone from the vault: removed');
});
