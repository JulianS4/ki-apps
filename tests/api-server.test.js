import test from 'node:test';
import assert from 'node:assert/strict';
import { createHandler, sha256 } from '../supabase/functions/lifeos/index.ts';

// The database as the server function sees it: keys, the kv rows, the server write.
async function memDb() {
  const keys = [], kv = new Map(), log = [];
  let rev = 100;
  const db = {
    keys, kv, log, limited: false, conflicts: 0,
    async auth(hash, method, path) {
      const k = keys.find(x => x.hash === hash && !x.revoked);
      if (!k) return { ok: false };
      log.push({ key: k.id, method, path });
      return { ok: true, user_id: k.user, key_id: k.id, scopes: k.scopes, limited: db.limited };
    },
    async read(uid, list) { return [...kv.values()].filter(r => r.user === uid && list.includes(r.key) && !r.deleted).map(r => ({ key: r.key, value: structuredClone(r.value), rev: r.rev })); },
    async put(uid, key, value, base) {
      if (db.conflicts > 0) { db.conflicts--; const cur = kv.get(uid + key); kv.set(uid + key, { ...cur, rev: ++rev }); return null; }
      const cur = kv.get(uid + key);
      if (cur && cur.rev !== base) return null;
      kv.set(uid + key, { user: uid, key, value: structuredClone(value), rev: ++rev });
      return rev;
    },
  };
  db.row = (user, key, value) => kv.set(user + key, { user, key, value, rev: ++rev });
  db.addKey = async (plain, user, scopes, revoked = false) => keys.push({ id: 'k' + keys.length, hash: await sha256(plain), user, scopes, revoked });
  return db;
}

const BASE = 'https://abc.supabase.co/functions/v1/lifeos';
const NOW = () => new Date('2026-11-29T09:30:00Z'); // 10:30 in Berlin
async function setup(scopes = ['*:lesen']) {
  const db = await memDb(), h = createHandler({ db, now: NOW });
  await db.addKey('lo_good', 'u1', scopes);
  await db.addKey('lo_old', 'u1', ['*:lesen'], true);
  await db.addKey('lo_other', 'u2', ['*:lesen', 'aufgaben:schreiben']);
  db.row('u1', 'train.sess', { s1: { day: 'so', date: '2026-11-29' } });
  db.row('u1', 'cx.accounts', [{ id: 'a', name: 'Giro', bal: 1000 }]);
  db.row('u1', 'cx.tasks', [{ id: 't1', text: 'Steuer machen', due: '2026-11-28', done: false }, { id: 't2', text: 'Fertig', done: true }]);
  db.row('u1', 'cx.notes', [{ id: 'n1', title: 'Kreatin', body: 'Täglich 5 g, auch an Ruhetagen. Timing egal.', tags: ['training'] }]);
  db.row('u1', 'cx.exams', [{ id: 'e1', subj: 'Mathe', d: '2026-12-03' }]);
  db.row('u1', 'food.days', { '2026-11-29': { water: 1500, meals: [{ id: 'm', g: 40 }, { id: 'm2', g: 25 }] } });
  db.row('u2', 'cx.tasks', [{ id: 'x', text: 'fremd' }]);
  const call = (path, { key = 'lo_good', method = 'GET', body, headers = {} } = {}) => h(new Request(BASE + path, {
    method, headers: { ...(key ? { authorization: 'Bearer ' + key } : {}), ...(body ? { 'content-type': 'application/json' } : {}), ...headers }, body: body ? JSON.stringify(body) : undefined,
  }));
  return { db, call };
}
const json = async r => ({ status: r.status, body: await r.json() });

test('without a valid key nothing is read', async () => {
  const { call } = await setup();
  assert.equal((await call('/v1/training', { key: null })).status, 401);
  assert.equal((await call('/v1/training', { key: 'lo_nope' })).status, 401);
  assert.equal((await call('/v1/training', { key: 'lo_old' })).status, 401, 'revoked');
  const r = await json(await call('/v1/training', { key: null }));
  assert.match(r.body.fehler, /API-Schlüssel/);
});

test('an area returns its data, only the owner’s, and only with the right', async () => {
  const { call } = await setup(['training:lesen', 'aufgaben:lesen']);
  const r = await json(await call('/v1/training'));
  assert.equal(r.status, 200);
  assert.equal(r.body.bereich, 'training');
  assert.deepEqual(Object.keys(r.body.daten), ['train.sess']);
  assert.equal((await call('/v1/finanzen')).status, 403);
  assert.equal((await call('/v1/quatsch')).status, 404);
  const t = await json(await call('/v1/aufgaben'));
  assert.ok(!JSON.stringify(t.body).includes('fremd'));
  const list = await json(await call('/v1'));
  assert.deepEqual(list.body.bereiche.filter(b => b.lesen).map(b => b.id), ['aufgaben', 'training']);
});

test('search finds notes and tasks with a short excerpt', async () => {
  const { call } = await setup();
  const r = await json(await call('/v1/suche?q=kreatin'));
  assert.equal(r.status, 200);
  assert.equal(r.body.treffer[0].art, 'notiz');
  assert.equal(r.body.treffer[0].titel, 'Kreatin');
  assert.match(r.body.treffer[0].auszug, /5 g/);
  assert.equal((await json(await call('/v1/suche?q=steuer'))).body.treffer[0].art, 'aufgabe');
  assert.equal((await call('/v1/suche')).status, 400);
});

test('today: open and overdue tasks, exams ahead, protein and water so far', async () => {
  const { call } = await setup();
  const r = await json(await call('/v1/heute'));
  assert.equal(r.body.datum, '2026-11-29');
  assert.deepEqual(r.body.aufgaben.ueberfaellig.map(t => t.text), ['Steuer machen']);
  assert.deepEqual(r.body.termine.map(t => t.titel), ['Klassenarbeit Mathe']);
  assert.deepEqual(r.body.ernaehrung, { protein_g: 65, wasser_ml: 1500 });
});

test('adding a task needs the write right, checks the input and keeps what is there', async () => {
  const s = await setup(['*:lesen']);
  assert.equal((await s.call('/v1/aufgaben', { method: 'POST', body: { text: 'X' } })).status, 403);
  const { db, call } = await setup(['*:lesen', 'aufgaben:schreiben']);
  assert.equal((await call('/v1/aufgaben', { method: 'POST', body: { text: '' } })).status, 400);
  assert.equal((await call('/v1/aufgaben', { method: 'POST', body: { text: 'Arzt anrufen', faellig: '30.11.' } })).status, 400);
  db.conflicts = 2; // two devices synced in between: the server reads again and still adds
  const r = await json(await call('/v1/aufgaben', { method: 'POST', body: { text: 'Arzt anrufen', faellig: '2026-11-30' } }));
  assert.equal(r.status, 201);
  const tasks = db.kv.get('u1cx.tasks').value;
  assert.equal(tasks.length, 3);
  assert.deepEqual({ ...tasks[2], id: 'x', upd: 'x' }, { id: 'x', text: 'Arzt anrufen', due: '2026-11-30', done: false, src: 'api', upd: 'x' });
  assert.match(tasks[2].id, /^[\w-]{6,64}$/);
});

test('adding a note', async () => {
  const { db, call } = await setup(['notizen:schreiben']);
  const r = await call('/v1/notizen', { method: 'POST', body: { titel: 'Idee', inhalt: 'Morgens zuerst Licht', tags: ['ideen'] } });
  assert.equal(r.status, 201);
  const n = db.kv.get('u1cx.notes').value.at(-1);
  assert.equal(n.title, 'Idee');
  assert.equal(n.topic, 'ohne');
  assert.deepEqual(n.tags, ['ideen']);
  assert.equal(n.src, 'api');
});

test('too many calls in a minute: 429; every call is logged; CORS for browsers', async () => {
  const { db, call } = await setup();
  db.limited = true;
  assert.equal((await call('/v1/training')).status, 429);
  assert.ok(db.log.length >= 1);
  const pre = await call('/v1/training', { key: null, method: 'OPTIONS' });
  assert.equal(pre.status, 204);
  assert.match(pre.headers.get('access-control-allow-headers'), /authorization/i);
});

const rpc = (id, method, params) => ({ body: { jsonrpc: '2.0', id, method, params }, method: 'POST' });

test('MCP for Claude: handshake, tools, a search, key in the header or in the link', async () => {
  const { call } = await setup();
  const init = await json(await call('/mcp', rpc(1, 'initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'claude' } })));
  assert.equal(init.body.result.protocolVersion, '2025-06-18');
  assert.equal(init.body.result.serverInfo.name, 'life-os');
  assert.equal((await call('/mcp', { ...rpc(undefined, 'notifications/initialized'), body: { jsonrpc: '2.0', method: 'notifications/initialized' } })).status, 202);
  const tools = await json(await call('/mcp', rpc(2, 'tools/list', {})));
  const names = tools.body.result.tools.map(t => t.name);
  assert.deepEqual(names, ['lifeos_ueberblick', 'lifeos_bereich', 'lifeos_suche', 'lifeos_aufgabe_anlegen', 'lifeos_notiz_anlegen', 'lifeos_trainingsplan_setzen', 'lifeos_ernaehrungsplan_setzen']);
  assert.ok(tools.body.result.tools.every(t => t.inputSchema && t.description));
  const hit = await json(await call('/mcp/lo_good', { ...rpc(3, 'tools/call', { name: 'lifeos_suche', arguments: { q: 'kreatin' } }), key: null }));
  assert.match(hit.body.result.content[0].text, /Kreatin/);
  const denied = await json(await call('/mcp', rpc(4, 'tools/call', { name: 'lifeos_aufgabe_anlegen', arguments: { text: 'x' } })));
  assert.equal(denied.body.result.isError, true);
  assert.match(denied.body.result.content[0].text, /Recht/);
  assert.equal((await call('/mcp', { ...rpc(5, 'tools/list', {}), key: 'lo_nope' })).status, 401);
  const unknown = await json(await call('/mcp', rpc(6, 'gibtsnicht', {})));
  assert.equal(unknown.body.error.code, -32601);
});

test('the function file stays one self-contained file to paste into Supabase', async () => {
  const { readFile } = await import('node:fs/promises');
  const src = await readFile(new URL('../supabase/functions/lifeos/index.ts', import.meta.url), 'utf8');
  assert.doesNotMatch(src, /^import .* from '\.\.?\//m, 'no local imports');
  assert.match(src, /Deno\.serve/);
  assert.doesNotMatch(src, /service_role.*=.*['"]ey/i, 'no key in the code');
});

import { pgDb } from '../supabase/functions/lifeos/index.ts';
test('the database layer talks to PostgREST with the service key, filtered by the owner', async () => {
  const calls = [], real = globalThis.fetch;
  globalThis.fetch = async (url, init) => { calls.push({ url: String(url), init }); return new Response(JSON.stringify(calls.length === 2 ? [{ key: 'cx.tasks', value: [], rev: 3 }] : 7), { status: 200 }); };
  try {
    const db = pgDb('https://abc.supabase.co/', 'sb_secret_xyz');
    await db.auth('h', 'GET', '/v1');
    const rows = await db.read('u-1', ['cx.tasks', 'cx.ptasks']);
    assert.equal(await db.put('u-1', 'cx.tasks', [1], 3), 7);
    assert.equal(calls[0].url, 'https://abc.supabase.co/rest/v1/rpc/api_auth');
    assert.deepEqual(JSON.parse(calls[0].init.body), { key_hash: 'h', req_method: 'GET', req_path: '/v1' });
    assert.equal(calls[0].init.headers.apikey, 'sb_secret_xyz');
    assert.equal(calls[0].init.headers.authorization, undefined, 'a new-style secret key goes only as apikey');
    assert.match(decodeURIComponent(calls[1].url), /kv\?select=key,value,rev&deleted=is\.false&user_id=eq\.u-1&key=in\.\("cx\.tasks","cx\.ptasks"\)$/);
    assert.equal(rows[0].rev, 3);
    assert.deepEqual(JSON.parse(calls[2].init.body), { uid: 'u-1', k: 'cx.tasks', val: [1], base: 3 });
    assert.equal(pgDb('https://abc.supabase.co', 'eyJx.y.z') && true, true);
  } finally { globalThis.fetch = real; }
});

import { DEF } from '../js/areas/training/plan-default.js';
import { DISHES, SUPPS } from '../js/areas/food/data.js';

test('Claude changes the training plan: checked, exercise ids kept by name, history stays linked', async () => {
  const { db, call } = await setup(['*:lesen']);
  db.row('u1', 'train.plan', structuredClone(DEF));
  const plan = structuredClone(DEF);
  for (const d of plan.days) for (const b of d.blocks) for (const e of b.ex) delete e.id;
  plan.days[0].blocks[0].ex[1] = { name: 'Glute Ham Raises', cat: 'hk', sets: 3, min: 5, max: 8, unit: 'reps' };
  assert.equal((await call('/v1/training/plan', { method: 'POST', body: { plan } })).status, 403);
  const s = await setup(['*:lesen', 'training:schreiben']);
  s.db.row('u1', 'train.plan', structuredClone(DEF));
  const r = await json(await s.call('/v1/training/plan', { method: 'POST', body: { plan } }));
  assert.equal(r.status, 200);
  const saved = s.db.kv.get('u1train.plan').value, a = saved.days[0].blocks[0].ex;
  assert.equal(a[0].id, DEF.days[0].blocks[0].ex[0].id, 'same name → same id');
  assert.equal(a[1].id, 'glute-ham-raises');
  assert.equal(a[1].load, '');
  assert.equal(saved.v, 1);
  const bad = structuredClone(DEF);
  bad.days.pop();
  assert.match((await json(await s.call('/v1/training/plan', { method: 'POST', body: { plan: bad } }))).body.fehler, /7 Tage/);
  const bad2 = structuredClone(DEF);
  bad2.days[0].blocks[0].ex[0].sets = 0;
  assert.match((await json(await s.call('/v1/training/plan', { method: 'POST', body: { plan: bad2 } }))).body.fehler, /Sätze/);
  const bad3 = structuredClone(DEF);
  bad3.days[0].blocks[0].ex[0].cat = 'beine';
  assert.match((await json(await s.call('/v1/training/plan', { method: 'POST', body: { plan: bad3 } }))).body.fehler, /Kategorie/);
});

test('Claude changes the nutrition plan: dishes and supplements, ids kept, unknown slots refused', async () => {
  const s = await setup(['ernaehrung:schreiben']);
  s.db.row('u1', 'food.dishes', structuredClone(DISHES));
  s.db.row('u1', 'food.supps', structuredClone(SUPPS));
  const gerichte = DISHES.slice(0, 2).map(({ id, ...d }) => d).concat([{ name: 'Linsen-Bowl', slot: 'mi', days: 'wt', g: 35, ing: 'Linsen + Feta' }]);
  const r = await json(await s.call('/v1/ernaehrung/plan', { method: 'POST', body: { gerichte } }));
  assert.equal(r.status, 200);
  const d = s.db.kv.get('u1food.dishes').value;
  assert.equal(d[0].id, DISHES[0].id);
  assert.equal(d[2].id, 'linsen-bowl');
  assert.deepEqual(s.db.kv.get('u1food.supps').value, SUPPS, 'not given → untouched');
  const sup = await json(await s.call('/v1/ernaehrung/plan', { method: 'POST', body: { supplements: [{ name: SUPPS[0].name, group: 'morgens' }, { name: 'Magnesium', group: 'abends', hint: 'vor dem Schlafen' }] } }));
  assert.equal(sup.status, 200);
  assert.deepEqual(s.db.kv.get('u1food.supps').value.map(x => x.id), [SUPPS[0].id, 'magnesium']);
  assert.equal((await s.call('/v1/ernaehrung/plan', { method: 'POST', body: { gerichte: [{ name: 'X', slot: 'nachts', days: 'wt', g: 1 }] } })).status, 400);
  assert.equal((await s.call('/v1/ernaehrung/plan', { method: 'POST', body: {} })).status, 400);
});

test('today for Claude includes the Google Kalender events of the next days', async () => {
  const { db, call } = await setup();
  db.row('u1', 'cx.gcal', { at: 'x', events: [{ id: 'g1', t: 'Zahnarzt', s: '2026-11-30T09:30', e: '2026-11-30T10:15', ort: 'Praxis' }, { id: 'g2', t: 'Weit weg', s: '2027-01-30T09:00', e: '2027-01-30T10:00' }] });
  const r = await json(await call('/v1/heute'));
  const z = r.body.termine.find(t => t.titel === 'Zahnarzt');
  assert.deepEqual(z, { datum: '2026-11-30', titel: 'Zahnarzt', uhrzeit: '09:30', bis: '10:15', ort: 'Praxis' });
  assert.ok(!r.body.termine.some(t => t.titel === 'Weit weg'));
});

test('the PC script uploads the vault: right needed, checked, stored once per change', async () => {
  const s0 = await setup(['*:lesen']);
  const body = { name: 'Second Brain', hash: 'a'.repeat(64), notes: [{ path: '05 Wissen/Kreatin.md', text: '# Kreatin\n5 g täglich' }] };
  assert.equal((await s0.call('/v1/vault', { method: 'POST', body })).status, 403);
  const { db, call } = await setup(['vault:schreiben']);
  const r = await json(await call('/v1/vault', { method: 'POST', body }));
  assert.equal(r.status, 200);
  assert.equal(r.body.notizen, 1);
  const v = db.kv.get('u1cx.inbox.vault');
  assert.equal(v.value.name, 'Second Brain');
  assert.equal(v.value.hash, body.hash);
  assert.deepEqual(v.value.notes, body.notes);
  const rev = v.rev;
  assert.equal((await json(await call('/v1/vault', { method: 'POST', body }))).body.unveraendert, true);
  assert.equal(db.kv.get('u1cx.inbox.vault').rev, rev, 'same vault: no new write');
  assert.equal((await call('/v1/vault', { method: 'POST', body: { ...body, notes: [{ path: '../x.txt', text: 'x' }] } })).status, 400);
  assert.equal((await call('/v1/vault', { method: 'POST', body: { ...body, hash: 'kurz' } })).status, 400);
});

test('today for Claude includes last night and the recovery values from the Fitbit', async () => {
  const { db, call } = await setup();
  db.row('u1', 'cx.health', { at: 'x', status: 'ok', days: { '2026-11-29': { rhr: 54, hrv: 61.5, temp: -0.3, sleep: { asleep: 412, bed: '22:40', wake: '06:10', deep: 70, rem: 95 } }, '2026-11-28': { steps: 11234 } } });
  const r = await json(await call('/v1/heute'));
  assert.deepEqual(r.body.fitbit, { letzte_nacht: { schlaf_min: 412, bett: '22:40', auf: '06:10', tief_min: 70, rem_min: 95 }, ruhepuls: 54, hrv_ms: 61.5, hauttemperatur_abweichung: -0.3, schritte_gestern: 11234 });
});
