import test from 'node:test';
import assert from 'node:assert/strict';
import { createStore } from '../js/core/store.js';
import { memBackend } from './helpers.js';
import { createCloud, validConn } from '../js/core/cloud.js';
import * as settings from '../js/areas/settings.js';

// A stand-in for supabase-js: one user, the kv table, the push function.
function fakeSupabase({ password = 'geheim' } = {}) {
  const rows = [];
  let seq = 0, session = null;
  const client = {
    auth: {
      async getSession() { return { data: { session } }; },
      async signInWithPassword({ email, password: pw }) { if (pw !== password) return { data: {}, error: new Error('Invalid login credentials') }; session = { user: { email } }; return { data: { session }, error: null }; },
      async signOut() { session = null; return {}; },
    },
    from() {
      const q = { since: 0, gt(c, v) { q.since = v; return q; }, select() { return q; }, order() { return q; }, async limit() { return { data: rows.filter(r => r.rev > q.since).map(r => ({ ...r })), error: null }; } };
      return q;
    },
    async rpc(name, { rows: list }) {
      return { data: list.map(x => { const i = rows.findIndex(r => r.key === x.key); const rev = ++seq; const row = { key: x.key, value: x.value, deleted: x.deleted, rev, updated_at: new Date(Date.UTC(2026, 10, 27, 12, 0, rev)).toISOString() }; if (i >= 0) rows[i] = row; else rows.push(row); return { key: x.key, rev }; }), error: null };
    },
    rows,
  };
  return { load: async () => ({ createClient: () => client }), client };
}

const URL = 'https://abcdefghij.supabase.co', KEY = 'sb_publishable_abcdefghijklmnop';

test('only a Supabase project address and a public key are accepted', () => {
  assert.ok(validConn({ url: URL, key: KEY }));
  assert.ok(validConn({ url: URL + '/', key: 'eyJhbGciOi.eyJyb2xlIjoiYW5vbiJ9.sig_-1' }));
  assert.ok(!validConn({ url: 'http://abc.supabase.co', key: KEY }));
  assert.ok(!validConn({ url: URL, key: 'geheim' }));
});

test('connect, sign in, and the first sync sends what the device holds', async () => {
  const raw = createStore(memBackend()), fake = fakeSupabase();
  raw.set('cx.tasks', [{ id: 't1', text: 'Steuer' }]);
  raw.set('ui.accent', 'pink');
  const cloud = createCloud({ raw, load: fake.load });
  assert.equal(await cloud.connect('https://x.example.com', KEY), false);
  assert.match(cloud.state().msg, /service_role/);
  await cloud.connect(URL, KEY);
  assert.equal(cloud.state().phase, 'login');
  await cloud.signIn('julian@example.com', 'falsch');
  assert.equal(cloud.state().msg, 'E-Mail oder Passwort stimmt nicht.');
  await cloud.signIn('julian@example.com', 'geheim');
  const s = cloud.state();
  assert.deepEqual([s.phase, s.email, s.pending], ['on', 'julian@example.com', 0]);
  assert.ok(s.last);
  assert.deepEqual(fake.client.rows.map(r => r.key), ['cx.tasks']);
  assert.equal(raw.get('lifeos-cloud-auth'), null, 'the session is not kept among the backed-up keys');
});

test('forgetting the server keeps the data and drops the sync state', async () => {
  const raw = createStore(memBackend()), fake = fakeSupabase();
  raw.set('cx.tasks', [{ id: 't1' }]);
  const cloud = createCloud({ raw, load: fake.load });
  await cloud.connect(URL, KEY);
  await cloud.signIn('j@example.com', 'geheim');
  await cloud.forget();
  assert.equal(cloud.state().phase, 'off');
  assert.deepEqual(raw.get('cx.tasks'), [{ id: 't1' }]);
  assert.ok(!raw.keys().some(k => k.startsWith('sync.') || k === 'cloud.conn'));
});

test('Einstellungen: server section for each step – set up, sign in, connected', () => {
  const mk = state => ({ store: createStore(memBackend()), now: () => new Date(2026, 10, 27, 12, 0), cloud: { state: () => state } });
  let html = settings.render({ area: 'settings' }, mk({ phase: 'off', msg: '' }));
  assert.match(html, /<h2>Server &amp; Abgleich<\/h2>/);
  assert.match(html, /id="cl-url"[\s\S]*id="cl-key"[\s\S]*data-a="clconnect"/);
  assert.match(html, /nie den service_role-Schlüssel/);
  html = settings.render({ area: 'settings' }, mk({ phase: 'login', msg: 'E-Mail oder Passwort stimmt nicht.' }));
  assert.match(html, /id="cl-mail"[^>]*autocomplete="username"[\s\S]*id="cl-pw" type="password"[^>]*autocomplete="current-password"[\s\S]*data-a="cllogin"/);
  assert.match(html, /E-Mail oder Passwort stimmt nicht\./);
  html = settings.render({ area: 'settings' }, mk({ phase: 'on', email: 'j@example.com', last: '2026-11-27T11:14:00.000Z', pending: 2, msg: '' }));
  assert.match(html, /Angemeldet als <b>j@example\.com<\/b>/);
  assert.match(html, /Zuletzt abgeglichen [^<]*\d\d:\d\d[^<]*· 2 Änderungen warten/);
  assert.match(html, /data-a="clsync"[\s\S]*data-a="clout"[\s\S]*data-a="clforget"/);
  assert.doesNotMatch(settings.render({ area: 'settings' }, { store: createStore(memBackend()), now: () => new Date() }), /Server &amp; Abgleich[\s\S]*undefined/);
});
