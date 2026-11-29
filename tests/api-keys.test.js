import test from 'node:test';
import assert from 'node:assert/strict';
import { makeKey, keyRecord, describeScopes, KEY_AREAS, apiUrls } from '../js/core/apikeys.js';
import { sha256 } from '../supabase/functions/lifeos/index.ts';
import { createCloud } from '../js/core/cloud.js';
import { createStore } from '../js/core/store.js';
import { memBackend } from './helpers.js';
import * as settings from '../js/areas/settings.js';

test('a key: lo_ and 40 random characters, never twice the same', () => {
  const a = makeKey(), b = makeKey();
  assert.match(a, /^lo_[A-Za-z0-9]{40}$/);
  assert.notEqual(a, b);
});

test('only the hash and a short prefix are stored', async () => {
  const k = makeKey(), r = await keyRecord('Claude', ['*:lesen'], k);
  assert.deepEqual(Object.keys(r).sort(), ['hash', 'name', 'prefix', 'scopes']);
  assert.equal(r.hash, await sha256(k), 'the same hash the server computes');
  assert.equal(r.prefix, k.slice(0, 7));
  assert.ok(!JSON.stringify(r).includes(k.slice(7)));
});

test('rights in words; the areas match the server', () => {
  assert.equal(describeScopes(['*:lesen', 'aufgaben:schreiben']), 'liest alles · darf Aufgaben anlegen');
  assert.equal(describeScopes(['training:lesen', 'ernaehrung:lesen']), 'liest Training, Ernährung');
  assert.equal(describeScopes([]), 'keine Rechte');
  assert.ok(KEY_AREAS.some(([id]) => id === 'notizen'));
});

test('the addresses for tools: REST base and the Claude link', () => {
  const u = apiUrls('https://abcdefghij.supabase.co/', 'lo_x');
  assert.equal(u.rest, 'https://abcdefghij.supabase.co/functions/v1/lifeos/v1');
  assert.equal(u.mcp, 'https://abcdefghij.supabase.co/functions/v1/lifeos/mcp/lo_x');
});

// supabase-js stand-in with the api_keys table
function fake() {
  const rows = [];
  let session = { user: { email: 'j@example.com' } };
  const table = name => {
    const q = { f: null, payload: null, op: 'select',
      select() { return q; }, order() { return q; }, gt() { return q; }, limit: async () => ({ data: [], error: null }),
      insert(p) { q.op = 'insert'; q.payload = p; return q; }, update(p) { q.op = 'update'; q.payload = p; return q; }, eq(c, v) { q.f = [c, v]; return q; },
      async single() { const r = { id: 'id' + rows.length, created_at: '2026-11-29T10:00:00Z', last_used_at: null, revoked_at: null, ...q.payload }; rows.push(r); return { data: r, error: null }; },
      then(res, rej) {
        let out;
        if (q.op === 'update') { for (const r of rows) if (r[q.f[0]] === q.f[1]) Object.assign(r, q.payload); out = { data: null, error: null }; }
        else out = { data: name === 'api_keys' ? rows.map(r => ({ ...r })) : [], error: null };
        return Promise.resolve(out).then(res, rej);
      } };
    return q;
  };
  const client = {
    auth: { async getSession() { return { data: { session } }; }, async signInWithPassword() { return { data: { session }, error: null }; }, async signOut() { session = null; return {}; } },
    from: table, async rpc() { return { data: [], error: null }; }, rows,
  };
  return { load: async () => ({ createClient: () => client }), client };
}

test('making, listing and revoking keys through the server; the key is shown once', async () => {
  const raw = createStore(memBackend()), f = fake();
  raw.set('cloud.conn', { url: 'https://abcdefghij.supabase.co', key: 'sb_publishable_abcdefghijklmnop' });
  const cloud = createCloud({ raw, load: f.load });
  await cloud.boot();
  await cloud.keys.load();
  assert.deepEqual(cloud.state().keys.list, []);
  const plain = await cloud.keys.create('Claude', ['*:lesen', 'aufgaben:schreiben']);
  assert.match(plain, /^lo_/);
  assert.equal(f.client.rows[0].hash, await sha256(plain));
  assert.ok(!JSON.stringify(f.client.rows).includes(plain));
  assert.equal(cloud.state().keys.fresh.key, plain);
  assert.equal(raw.keys().some(k => JSON.stringify(raw.get(k)).includes(plain)), false, 'the key is not kept on the device');
  cloud.keys.hideFresh();
  assert.equal(cloud.state().keys.fresh, null);
  await cloud.keys.revoke(f.client.rows[0].id);
  assert.ok(f.client.rows[0].revoked_at);
  assert.equal(await cloud.keys.create('', ['*:lesen']), null);
  assert.match(cloud.state().keys.msg, /Namen/);
  assert.equal(await cloud.keys.create('Leer', []), null);
  assert.match(cloud.state().keys.msg, /Recht/);
});

test('Einstellungen: API keys only when signed in; list, the fresh key with its links, revoke', () => {
  const mk = keys => ({ store: createStore(memBackend()), now: () => new Date(2026, 10, 29, 12), cloud: { state: () => ({ phase: 'on', email: 'j@example.com', msg: '', conn: { url: 'https://abcdefghij.supabase.co' }, keys }), keys: { load() {} } } });
  const off = settings.render({ area: 'settings' }, { store: createStore(memBackend()), now: () => new Date(), cloud: { state: () => ({ phase: 'login', msg: '' }) } });
  assert.doesNotMatch(off, /API-Schlüssel/);
  const html = settings.render({ area: 'settings' }, mk({ list: [{ id: 'k1', name: 'Claude', prefix: 'lo_AbCd', scopes: ['*:lesen'], created_at: '2026-11-29T10:00:00Z', last_used_at: null, revoked_at: null }, { id: 'k2', name: 'Alt', prefix: 'lo_Zz12', scopes: [], created_at: '2026-11-01T10:00:00Z', revoked_at: '2026-11-02T10:00:00Z' }], fresh: { key: 'lo_SECRET', name: 'Claude' }, msg: '' }));
  assert.match(html, /<h2>API-Schlüssel<\/h2>/);
  assert.match(html, /Claude[\s\S]*lo_AbCd…[\s\S]*liest alles[\s\S]*noch nie benutzt[\s\S]*data-a="akrevoke" data-id="k1"/);
  assert.match(html, /Alt[\s\S]*gesperrt/);
  assert.doesNotMatch(html, /data-a="akrevoke" data-id="k2"/);
  assert.match(html, /Nur jetzt sichtbar[\s\S]*value="lo_SECRET"/);
  assert.match(html, /functions\/v1\/lifeos\/mcp\/lo_SECRET/);
  assert.match(html, /id="ak-name"[\s\S]*value="\*:lesen"[^>]*checked[\s\S]*value="aufgaben:schreiben"[\s\S]*data-a="akmake"/);
});

test('a project URL copied with /rest/v1/ at the end is accepted', async () => {
  const raw = createStore(memBackend()), f = fake();
  const cloud = createCloud({ raw, load: f.load });
  assert.equal(await cloud.connect('https://abcdefghij.supabase.co/rest/v1/', 'sb_publishable_abcdefghijklmnop'), true);
  assert.equal(raw.get('cloud.conn').url, 'https://abcdefghij.supabase.co');
});
