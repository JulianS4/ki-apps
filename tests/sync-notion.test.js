import test from 'node:test';
import assert from 'node:assert/strict';
import { createHandler, sha256 } from '../supabase/functions/lifeos/index.ts';

// Notion's API as far as the sync uses it: search for data sources, query their rows.
const T = (s) => [{ plain_text: s }];
const P = {
  title: s => ({ type: 'title', title: T(s) }), text: s => ({ type: 'rich_text', rich_text: s ? T(s) : [] }), num: n => ({ type: 'number', number: n }),
  sel: s => ({ type: 'select', select: s ? { name: s } : null }), status: s => ({ type: 'status', status: { name: s } }), date: d => ({ type: 'date', date: d ? { start: d } : null }),
  rel: (...ids) => ({ type: 'relation', relation: ids.map(id => ({ id })) }),
};
const SOURCES = {
  'ds-acc': ['Konten & Vermögen', { Name: {}, Kontotyp: {} }, [{ id: 'aaaaaaaa-0000-0000-0000-000000000001', properties: { Name: P.title('Giro'), Kontotyp: P.sel('Girokonto') } }]],
  'ds-bal': ['Vermögensverlauf', { Eintrag: {}, Stichtag: {}, Wert: {}, Konto: {} }, [{ id: 'b1', properties: { Eintrag: P.title('2026-11 Giro'), Stichtag: P.date('2026-11-01'), Wert: P.num(1234.5), Konto: P.rel('aaaaaaaa-0000-0000-0000-000000000001') } }]],
  'ds-tx': ['Transactions', { Beschreibung: {}, Betrag: {}, Typ: {}, Status: {} }, [
    { id: 't1', properties: { Beschreibung: P.title('Einkauf'), Betrag: P.num(20), Datum: P.date('2026-11-20'), Kategorie: P.sel('Essen'), Status: P.sel('Tatsächlich'), Typ: P.sel('Ausgabe'), Notizen: P.text(''), Konto: P.rel('aaaaaaaa-0000-0000-0000-000000000001') } },
    { id: 't-empty', properties: { Beschreibung: P.title(''), Betrag: P.num(null), Datum: P.date(null), Kategorie: P.sel(null), Status: P.sel(null), Typ: P.sel(null), Notizen: P.text(''), Konto: P.rel() } },
  ]],
  'ds-proj-other': ['Bereiche', { Bereich: {}, Farbe: {} }, []],
  'ds-proj': ['Bereiche', { Bereich: {}, Status: {}, 'Nächster Meilenstein': {} }, [{ id: 'p1', properties: { Bereich: P.title('Projekt X'), Status: P.status('Aktiv'), 'Nächster Meilenstein': P.text('Launch'), Ziel: P.num(500) } }]],
  'ds-log': ['Business Log', { Eintrag: {}, Stunden: {} }, [{ id: 'l1', properties: { Eintrag: P.title('Arbeit'), Datum: P.date('2026-11-21'), Bereich: P.rel('p1'), Stunden: P.num(1.5), Einnahmen: P.num(null), Ausgaben: P.num(10) } }]],
  'ds-pil': ['Säulen-Check-in', { 'Kalender Woche': {}, Körper: {}, Fokus: {} }, [{ id: 'k1', properties: { 'Kalender Woche': P.title('KW 48'), Datum: P.date('2026-11-29'), Körper: P.num(7), Karriere: P.num(6), Business: P.num(5), Fokus: P.num(8), Netzwerk: P.num(4), Notiz: P.text('gut') } }]],
};
function notionApi({ missing = [], down = false, bare = false, nfd = false } = {}) {
  const calls = [];
  const fetch = async (url, init = {}) => {
    calls.push({ url: String(url), init });
    if (down) return new Response('{"message":"down"}', { status: 502 });
    assert.equal(init.headers.authorization, 'Bearer secret_test');
    assert.equal(init.headers['notion-version'], '2025-09-03');
    const u = String(url), body = init.body ? JSON.parse(init.body) : {};
    if (u.endsWith('/v1/search')) {
      // bare: like Notion's search, without the columns; nfd: umlauts as letter + combining mark
      const all = Object.entries(SOURCES).filter(([id]) => !missing.includes(id)).map(([id, [title, properties]]) => ({ object: 'data_source', id, title: T(nfd ? title.normalize('NFD') : title), ...(bare ? {} : { properties }) }));
      const page = body.start_cursor ? all.slice(3) : all.slice(0, 3);
      return Response.json({ results: page, has_more: !body.start_cursor, next_cursor: body.start_cursor ? null : 'c2' });
    }
    const one = /\/v1\/data_sources\/([\w-]+)$/.exec(u);
    if (one && init.method === 'GET') return Response.json({ object: 'data_source', id: one[1], title: T(SOURCES[one[1]][0]), properties: SOURCES[one[1]][1] });
    const m = /\/v1\/data_sources\/([\w-]+)\/query$/.exec(u);
    if (m) return Response.json({ results: SOURCES[m[1]][2], has_more: false, next_cursor: null });
    return new Response('{}', { status: 404 });
  };
  return { fetch, calls };
}

async function setup(opts) {
  const kv = new Map(), keys = [{ id: 'k', hash: await sha256('lo_sync'), user: 'u1', scopes: ['sync'] }, { id: 'r', hash: await sha256('lo_read'), user: 'u1', scopes: ['*:lesen'] }];
  let rev = 0;
  const db = {
    async auth(hash) { const k = keys.find(x => x.hash === hash); return k ? { ok: true, user_id: k.user, key_id: k.id, scopes: k.scopes, limited: false } : { ok: false }; },
    async read(uid, list) { return [...kv.values()].filter(r => r.user === uid && list.includes(r.key)).map(r => ({ ...r })); },
    async put(uid, key, value, base) { const cur = kv.get(key); if (cur && cur.rev !== base) return null; kv.set(key, { user: uid, key, value, rev: ++rev }); return rev; },
  };
  const api = notionApi(opts);
  const h = createHandler({ db, now: () => new Date('2026-11-29T12:00:00Z'), env: { NOTION_TOKEN: 'secret_test' }, fetch: api.fetch });
  const call = (key = 'lo_sync') => h(new Request('https://x.supabase.co/functions/v1/lifeos/sync', { method: 'POST', headers: { authorization: 'Bearer ' + key, 'content-type': 'application/json' }, body: '{}' }));
  return { kv, call, api };
}

test('the sync reads the six Notion databases by title and stores a snapshot for the app', async () => {
  const { kv, call } = await setup();
  const r = await call();
  const body = await r.json();
  assert.equal(r.status, 200, JSON.stringify(body));
  assert.equal(body.notion.ok, true);
  const s = kv.get('cx.inbox.notion').value;
  assert.equal(s.at, '2026-11-29T12:00:00.000Z');
  assert.match(s.hash, /^[0-9a-f]{64}$/);
  assert.deepEqual(s.accounts, [{ id: 'aaaaaaaa000000000000000000000001', name: 'Giro', kontotyp: 'Girokonto' }]);
  assert.deepEqual(s.balances, [{ id: 'b1', stichtag: '2026-11-01', wert: 1234.5, konto: 'aaaaaaaa000000000000000000000001' }]);
  assert.equal(s.transactions.length, 1, 'an empty row is left out');
  assert.deepEqual(s.transactions[0], { id: 't1', beschreibung: 'Einkauf', betrag: 20, datum: '2026-11-20', kategorie: 'Essen', status: 'Tatsächlich', typ: 'Ausgabe', konto: 'aaaaaaaa000000000000000000000001' });
  assert.deepEqual(s.projects, [{ id: 'p1', bereich: 'Projekt X', status: 'Aktiv', meilenstein: 'Launch', ziel: 500 }], 'the right "Bereiche" by its columns');
  assert.deepEqual(s.log, [{ id: 'l1', eintrag: 'Arbeit', datum: '2026-11-21', bereich: 'p1', stunden: 1.5, ausgaben: 10 }]);
  assert.equal(s.pillars[0].koerper, 7);
  assert.equal(s.pillars[0].woche, 'KW 48');
});

test('a database the integration cannot see: nothing is replaced, the message says what to do', async () => {
  const { kv, call } = await setup({ missing: ['ds-log'] });
  const body = await (await call()).json();
  assert.equal(body.notion.ok, false);
  assert.match(body.notion.fehler, /Business Log[\s\S]*Verbindungen/);
  assert.equal(kv.get('cx.inbox.notion'), undefined);
});

test('Notion down: an error for Notion, the last snapshot stays', async () => {
  const { kv, call } = await setup({ down: true });
  kv.set('cx.inbox.notion', { user: 'u1', key: 'cx.inbox.notion', value: { at: 'alt' }, rev: 1 });
  const body = await (await call()).json();
  assert.equal(body.notion.ok, false);
  assert.equal(kv.get('cx.inbox.notion').value.at, 'alt');
});

test('only a key with the right "sync" may start it', async () => {
  const { call } = await setup();
  assert.equal((await call('lo_read')).status, 403);
});

test('Notion search without columns and with another umlaut encoding: the sources are still found', async () => {
  const { kv, call, api } = await setup({ bare: true, nfd: true });
  const body = await (await call()).json();
  assert.equal(body.notion.ok, true, JSON.stringify(body.notion));
  assert.deepEqual(kv.get('cx.inbox.notion').value.projects.map(p => p.bereich), ['Projekt X'], 'the right "Bereiche" by its columns');
  assert.ok(api.calls.some(c => c.init.method === 'GET'), 'columns asked for one by one');
});

test('a missing database: the message lists what the integration can see', async () => {
  const { call } = await setup({ missing: ['ds-acc'] });
  const body = await (await call()).json();
  assert.match(body.notion.fehler, /nicht gefunden[\s\S]*Sichtbar sind: [^.]*Transactions/);
});
