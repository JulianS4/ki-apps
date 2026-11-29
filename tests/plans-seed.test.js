import test from 'node:test';
import assert from 'node:assert/strict';
import { createStore } from '../js/core/store.js';
import { memBackend } from './helpers.js';
import { seedPlans } from '../js/core/seed.js';
import { createCloud } from '../js/core/cloud.js';
import { DEF } from '../js/areas/training/plan-default.js';
import { describeScopes, KEY_WRITES } from '../js/core/apikeys.js';

test('the start plans are stored only where nobody has one yet', () => {
  const s = createStore(memBackend());
  s.set('food.dishes', [{ id: 'mine', name: 'Eigenes', slot: 'mi', days: 'wt', g: 10 }]);
  assert.deepEqual(seedPlans(s), ['train.plan', 'food.supps', 'food.shop']);
  assert.deepEqual(s.get('train.plan'), DEF);
  assert.equal(s.get('food.dishes')[0].id, 'mine');
  assert.deepEqual(seedPlans(s), []);
});

function fake({ fail = false } = {}) {
  const session = { user: { email: 'j@example.com' } };
  const q = { gt() { return q; }, select() { return q; }, order() { return q; }, async limit() { return fail ? { data: null, error: new Error('offline') } : { data: [], error: null }; } };
  const client = { auth: { async getSession() { return { data: { session } }; } }, from: () => q, async rpc() { return { data: [], error: null }; } };
  return { load: async () => ({ createClient: () => client }) };
}

test('after a successful sync the app is asked to store missing plans; not after a failed one', async () => {
  const raw = createStore(memBackend());
  raw.set('cloud.conn', { url: 'https://abcdefghij.supabase.co', key: 'sb_publishable_abcdefghijklmnop' });
  let n = 0;
  await createCloud({ raw, load: fake().load, afterSync: () => { n++; } }).boot();
  assert.equal(n, 1);
  await createCloud({ raw, load: fake({ fail: true }).load, afterSync: () => { n++; } }).boot();
  assert.equal(n, 1);
});

test('a key can be allowed to change the training and the nutrition plan', () => {
  assert.deepEqual(KEY_WRITES.map(w => w[0]), ['aufgaben:schreiben', 'notizen:schreiben', 'training:schreiben', 'ernaehrung:schreiben', 'sync', 'vault:schreiben']);
  assert.equal(describeScopes(['*:lesen', 'training:schreiben']), 'liest alles · darf Trainingsplan ändern');
});
