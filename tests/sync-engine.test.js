import test from 'node:test';
import assert from 'node:assert/strict';
import { createStore } from '../js/core/store.js';
import { memBackend } from './helpers.js';
import { createSync, track, syncable } from '../js/core/sync.js';

const clone = v => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
// The server's kv table with its compare-and-set push, as in supabase/migrations/001_kv.sql.
function memRemote() {
  const rows = new Map();
  let seq = 0;
  return {
    page: 1000, rows,
    async pull(since) { return [...rows.values()].filter(r => r.rev > since).sort((a, b) => a.rev - b.rev).map(clone); },
    async push(list) {
      return list.map(x => {
        const cur = rows.get(x.key);
        if (cur && cur.rev !== (x.base || 0)) return { key: x.key, conflict: true };
        const rev = ++seq;
        rows.set(x.key, { key: x.key, value: clone(x.value), deleted: !!x.deleted, rev, updated_at: new Date(Date.UTC(2026, 10, 27, 12, 0, rev)).toISOString() });
        return { key: x.key, rev };
      });
    },
  };
}
let clock = Date.UTC(2026, 10, 27, 11, 0);
const device = remote => {
  const raw = createStore(memBackend()), now = () => (clock += 1000);
  return { raw, store: track(raw, now), sync: createSync({ store: raw, remote, now }) };
};

test('which data travels: the areas, not the device settings, examples or sync state', () => {
  for (const k of ['cx.accounts', 'cx.tasks', 'train.sess', 'train.plan', 'food.days', 'rec.morning', 'rout.steps', 'body.weight', 'body.log', 'body.quarter']) assert.ok(syncable(k), k);
  for (const k of ['ui.accent', 'app.full', 'arena.conn', 'arena.cache', 'cx.demo', 'demo.cx.accounts', 'sync.rev', 'cloud.conn', 'body.photos', 'meta.lastBackup']) assert.ok(!syncable(k), k);
});

test('an entry made on the phone reaches the PC, and a deletion too', async () => {
  const remote = memRemote(), phone = device(remote), pc = device(remote);
  phone.store.set('cx.tasks', [{ id: 't1', text: 'Steuer', done: false }]);
  phone.store.set('ui.accent', 'pink');
  await phone.sync.run();
  assert.deepEqual([...remote.rows.keys()], ['cx.tasks']);
  const r = await pc.sync.run();
  assert.deepEqual(r.changed, ['cx.tasks']);
  assert.deepEqual(pc.store.get('cx.tasks'), [{ id: 't1', text: 'Steuer', done: false }]);
  assert.equal(pc.store.get('ui.accent'), null);
  pc.store.remove('cx.tasks');
  await pc.sync.run();
  await phone.sync.run();
  assert.equal(phone.store.get('cx.tasks'), null);
});

test('both devices change different entries offline: after syncing both have everything', async () => {
  const remote = memRemote(), phone = device(remote), pc = device(remote);
  phone.store.set('cx.tasks', [{ id: 'a', text: 'A', done: false }]);
  await phone.sync.run();
  await pc.sync.run();
  phone.store.set('cx.tasks', [{ id: 'a', text: 'A', done: true }, { id: 'p', text: 'vom Handy' }]);
  pc.store.set('cx.tasks', [{ id: 'a', text: 'A', done: false }, { id: 'c', text: 'vom PC' }]);
  await pc.sync.run();
  await phone.sync.run();
  await pc.sync.run();
  const want = [{ id: 'a', text: 'A', done: true }, { id: 'p', text: 'vom Handy' }, { id: 'c', text: 'vom PC' }];
  assert.deepEqual(phone.store.get('cx.tasks'), want);
  assert.deepEqual(pc.store.get('cx.tasks'), want);
});

test('a push that lost the race is merged with the newer server state, not overwritten', async () => {
  const remote = memRemote(), phone = device(remote), pc = device(remote);
  phone.store.set('food.days', { '2026-11-27': { water: 500 } });
  await phone.sync.run();
  await pc.sync.run();
  pc.store.set('food.days', { '2026-11-27': { water: 500, meals: [{ id: 'm1', g: 40 }] } });
  phone.store.set('food.days', { '2026-11-27': { water: 1000 } });
  // the phone pulled before the PC pushed: its push meets a newer server row
  const pull = remote.pull;
  remote.pull = async since => { const r = await pull(since); remote.pull = pull; await pc.sync.run(); return r; };
  await phone.sync.run();
  await pc.sync.run();
  const want = { '2026-11-27': { water: 1000, meals: [{ id: 'm1', g: 40 }] } };
  assert.deepEqual(phone.store.get('food.days'), want);
  assert.deepEqual(pc.store.get('food.days'), want);
});

test('the first sync of two full devices loses nothing', async () => {
  const remote = memRemote(), phone = device(remote), pc = device(remote);
  phone.raw.set('cx.accounts', [{ id: 'giro', name: 'Giro' }]);
  pc.raw.set('cx.accounts', [{ id: 'depot', name: 'Depot' }]);
  pc.raw.set('train.sess', { 's_2026-11-23_mo': { day: 'mo' } });
  phone.sync.start();
  pc.sync.start();
  await phone.sync.run();
  await pc.sync.run();
  await phone.sync.run();
  assert.deepEqual(phone.store.get('cx.accounts').map(a => a.id).sort(), ['depot', 'giro']);
  assert.deepEqual(pc.store.get('cx.accounts').map(a => a.id).sort(), ['depot', 'giro']);
  assert.ok(phone.store.get('train.sess')['s_2026-11-23_mo']);
});

test('a change made while syncing is not forgotten', async () => {
  const remote = memRemote(), phone = device(remote);
  phone.store.set('cx.tasks', [{ id: 'a' }]);
  const push = remote.push;
  remote.push = async rows => { phone.store.set('cx.tasks', [{ id: 'a' }, { id: 'b' }]); return push(rows); };
  await phone.sync.run();
  remote.push = push;
  assert.ok(phone.sync.pending().includes('cx.tasks'));
  await phone.sync.run();
  assert.deepEqual(remote.rows.get('cx.tasks').value, [{ id: 'a' }, { id: 'b' }]);
  assert.deepEqual(phone.sync.pending(), []);
});

test('a failed sync keeps the changes and says what went wrong', async () => {
  const remote = memRemote(), phone = device(remote);
  phone.store.set('cx.tasks', [{ id: 'a' }]);
  remote.push = async () => { throw new Error('offline'); };
  await assert.rejects(() => phone.sync.run(), /offline/);
  assert.deepEqual(phone.sync.pending(), ['cx.tasks']);
  assert.equal(phone.raw.get('sync.error'), 'offline');
});
