// Life OS API – one Supabase Edge Function for other tools (Claude, iOS-Kurzbefehle, Skripte).
//
//   REST  GET  /v1                 areas and what this key may do
//         GET  /v1/heute           today at a glance
//         GET  /v1/<bereich>       the stored data of one area
//         GET  /v1/suche?q=…       notes, tasks and projects
//         POST /v1/aufgaben        { text, faellig? }          add a task
//         POST /v1/notizen         { titel, inhalt?, tags? }   add a note
//   MCP   POST /mcp  or  /mcp/<key>   for Claude (Streamable HTTP, JSON answers)
//
// Keys are made in the app (Einstellungen → API-Schlüssel); only their SHA-256 hash is stored.
// The function reads the kv table with the service role, always filtered by the key's owner.
// Deploy with "Verify JWT" off: the function checks its own keys. One file, no local imports,
// so it can be pasted into the Supabase dashboard as it is. Plain JavaScript (valid TypeScript).

const AREAS = [
  ['aufgaben', 'Aufgaben & Projekte', ['cx.tasks', 'cx.projects', 'cx.ptasks', 'cx.log']],
  ['kalender', 'Kalender & Routinen', ['cx.exams', 'cx.subs', 'rout.days', 'rout.steps', 'rout.pack']],
  ['ziele', 'Ziele & Rückblicke', ['cx.pillars']],
  ['finanzen', 'Finanzen & Investments', ['cx.accounts', 'cx.tx', 'cx.cats', 'cx.subs', 'cx.budgets', 'cx.fingoal']],
  ['arbeit', 'Arbeit & Lernen', ['cx.depts', 'cx.exams', 'cx.stasks']],
  ['ernaehrung', 'Ernährung', ['food.days', 'food.dishes', 'food.supps', 'food.shop', 'food.need', 'food.settings']],
  ['gesundheit', 'Gesundheit', ['body.weight', 'body.log', 'body.quarter']],
  ['training', 'Training', ['train.plan', 'train.sess']],
  ['recovery', 'Recovery', ['rec.morning', 'rec.weekly', 'rec.complaints', 'rec.flags', 'rec.cycle', 'rec.mobility', 'rec.blocks']],
  ['notizen', 'Wissen (Notizen)', ['cx.notes']],
  ['agenten', 'KI-Agents', ['cx.agents']],
];
const WRITE = { aufgaben: 'Aufgaben anlegen', notizen: 'Notizen anlegen' };
const AREA = Object.fromEntries(AREAS.map(([id, name, keys]) => [id, { id, name, keys }]));

const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'GET, POST, OPTIONS',
  'access-control-allow-headers': 'authorization, content-type, mcp-protocol-version, mcp-session-id',
};
const reply = (status, body, extra = {}) => new Response(body === null ? null : JSON.stringify(body, null, 2), {
  status, headers: { ...CORS, ...(body === null ? {} : { 'content-type': 'application/json; charset=utf-8' }), ...extra },
});
const fail = (status, fehler) => reply(status, { fehler });

export async function sha256(text) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
}
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const isDay = v => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v + 'T12:00:00Z')) && new Date(v + 'T12:00:00Z').toISOString().slice(0, 10) === v;
const addDays = (d, n) => new Date(Date.parse(d + 'T12:00:00Z') + n * 864e5).toISOString().slice(0, 10);
const berlinDay = now => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Berlin', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
const WEEKDAY = ['so', 'mo', 'di', 'mi', 'do', 'fr', 'sa'];
const arr = v => (Array.isArray(v) ? v : []);
const obj = v => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});
const num = v => (typeof v === 'number' && Number.isFinite(v) ? v : 0);

// ---- rights: "<bereich>:lesen", "*:lesen", "aufgaben:schreiben", "notizen:schreiben" ----
const canRead = (scopes, area) => scopes.includes(area + ':lesen') || scopes.includes('*:lesen');
const canWrite = (scopes, area) => scopes.includes(area + ':schreiben');

class ApiError extends Error { constructor(status, msg) { super(msg); this.status = status; } }

// ---- reading ----
async function readArea(db, uid, area) {
  const rows = await db.read(uid, AREA[area].keys);
  const daten = {};
  for (const k of AREA[area].keys) { const r = rows.find(x => x.key === k); if (r) daten[k] = r.value; }
  return daten;
}

async function today(db, uid, scopes, now) {
  const d = berlinDay(now), week = addDays(d, 7), out = { datum: d, wochentag: WEEKDAY[new Date(d + 'T12:00:00Z').getUTCDay()] };
  const want = [...new Set(AREAS.filter(([id]) => canRead(scopes, id)).flatMap(([, , keys]) => keys))];
  const rows = await db.read(uid, want), get = k => { const r = rows.find(x => x.key === k); return r ? r.value : undefined; };
  if (canRead(scopes, 'aufgaben') || canRead(scopes, 'arbeit')) {
    const open = [
      ...(canRead(scopes, 'aufgaben') ? [...arr(get('cx.tasks')), ...arr(get('cx.ptasks'))] : []),
      ...(canRead(scopes, 'arbeit') ? arr(get('cx.stasks')).map(t => ({ ...t, text: t.subj ? `${t.subj}: ${t.text}` : t.text })) : []),
    ].filter(t => t && !t.done && t.text);
    const pick = t => ({ text: t.text, faellig: t.due || null });
    out.aufgaben = {
      ueberfaellig: open.filter(t => isDay(t.due) && t.due < d).map(pick),
      heute: open.filter(t => t.due === d).map(pick),
      naechste_7_tage: open.filter(t => isDay(t.due) && t.due > d && t.due <= week).map(pick),
      ohne_datum: open.filter(t => !isDay(t.due)).length,
    };
  }
  const termine = [];
  if (canRead(scopes, 'arbeit') || canRead(scopes, 'kalender')) for (const e of arr(get('cx.exams'))) if (isDay(e.d) && e.d >= d && e.d <= addDays(d, 14)) termine.push({ datum: e.d, titel: `Klassenarbeit ${e.subj || ''}`.trim(), uhrzeit: e.time || null });
  if (canRead(scopes, 'finanzen') || canRead(scopes, 'kalender')) for (const s of arr(get('cx.subs'))) if (isDay(s.next) && s.next >= d && s.next <= week && s.status !== 'gekuendigt') termine.push({ datum: s.next, titel: `Abo ${s.name || ''}`.trim(), betrag_cent: s.amt ?? null });
  if (termine.length || canRead(scopes, 'kalender')) out.termine = termine.sort((a, b) => (a.datum < b.datum ? -1 : 1));
  if (canRead(scopes, 'training')) {
    const plan = obj(get('train.plan')), day = arr(plan.days).find(x => x && x.id === out.wochentag);
    const sess = Object.values(obj(get('train.sess'))).filter(s => s && s.date === d);
    out.training = { plan: day ? day.name || day.id : null, heute_eingetragen: sess.length > 0 };
  }
  if (canRead(scopes, 'ernaehrung')) {
    const e = obj(obj(get('food.days'))[d]);
    out.ernaehrung = { protein_g: arr(e.meals).reduce((s, m) => s + num(m && m.g), 0), wasser_ml: num(e.water) };
  }
  if (canRead(scopes, 'recovery')) {
    const m = obj(obj(get('rec.morning'))[d]), parts = ['schlaf', 'energie', 'muskeln'].map(k => m[k]);
    out.recovery = { morgen_check: parts.every(v => typeof v === 'number') ? parts.reduce((a, b) => a + b, 0) : null, von: 15 };
  }
  return out;
}

const excerpt = (text, q) => {
  const s = String(text || ''), i = s.toLowerCase().indexOf(q);
  if (i < 0) return s.slice(0, 160);
  const a = Math.max(0, i - 60), b = Math.min(s.length, i + q.length + 100);
  return (a ? '…' : '') + s.slice(a, b).replace(/\s+/g, ' ').trim() + (b < s.length ? '…' : '');
};
async function search(db, uid, scopes, raw) {
  const q = String(raw || '').trim().toLowerCase();
  if (q.length < 2) throw new ApiError(400, 'Suchbegriff mit mindestens 2 Zeichen angeben: ?q=…');
  const keys = [...(canRead(scopes, 'notizen') ? ['cx.notes'] : []), ...(canRead(scopes, 'aufgaben') ? ['cx.tasks', 'cx.ptasks', 'cx.projects'] : [])];
  if (!keys.length) throw new ApiError(403, 'Dieser Schlüssel darf weder Notizen noch Aufgaben lesen.');
  const rows = await db.read(uid, keys), get = k => arr((rows.find(r => r.key === k) || {}).value);
  const has = (...v) => v.some(x => String(x || '').toLowerCase().includes(q));
  const hits = [];
  for (const n of get('cx.notes')) if (n && has(n.title, n.body, arr(n.tags).join(' '))) hits.push({ art: 'notiz', id: n.id, titel: n.title, auszug: excerpt(n.body, q), tags: arr(n.tags), rang: has(n.title) ? 0 : 1 });
  for (const t of [...get('cx.tasks'), ...get('cx.ptasks')]) if (t && has(t.text)) hits.push({ art: 'aufgabe', id: t.id, titel: t.text, erledigt: !!t.done, faellig: t.due || null, rang: 2 });
  for (const p of get('cx.projects')) if (p && has(p.name, p.goal, p.notes)) hits.push({ art: 'projekt', id: p.id, titel: p.name, auszug: excerpt(p.goal || p.notes, q), rang: 3 });
  hits.sort((a, b) => a.rang - b.rang);
  return { suche: q, treffer: hits.slice(0, 20).map(({ rang, ...h }) => h) };
}

// ---- writing: read, change, write on the revision read; another device in between → again ----
async function append(db, uid, key, item) {
  for (let i = 0; i < 4; i++) {
    const [row] = await db.read(uid, [key]);
    const list = row && Array.isArray(row.value) ? row.value : [];
    const rev = await db.put(uid, key, [...list, item], row ? row.rev : 0);
    if (rev !== null && rev !== undefined) return item;
  }
  throw new ApiError(409, 'Gerade wird viel abgeglichen – bitte gleich nochmal versuchen.');
}
function addTask(db, uid, scopes, b, now) {
  if (!canWrite(scopes, 'aufgaben')) throw new ApiError(403, 'Dieser Schlüssel hat kein Recht, Aufgaben anzulegen.');
  const text = typeof b.text === 'string' ? b.text.trim() : '';
  if (!text || text.length > 300) throw new ApiError(400, 'text fehlt (1–300 Zeichen).');
  if (b.faellig != null && b.faellig !== '' && !isDay(b.faellig)) throw new ApiError(400, 'faellig als Datum JJJJ-MM-TT angeben, z. B. 2026-12-01.');
  const item = { id: newId(), text, ...(b.faellig ? { due: b.faellig } : {}), done: false, src: 'api', upd: berlinDay(now) };
  return append(db, uid, 'cx.tasks', item);
}
function addNote(db, uid, scopes, b, now) {
  if (!canWrite(scopes, 'notizen')) throw new ApiError(403, 'Dieser Schlüssel hat kein Recht, Notizen anzulegen.');
  const title = typeof b.titel === 'string' ? b.titel.trim() : '';
  if (!title || title.length > 200) throw new ApiError(400, 'titel fehlt (1–200 Zeichen).');
  const body = typeof b.inhalt === 'string' ? b.inhalt.slice(0, 100000) : '';
  const tags = arr(b.tags).filter(t => typeof t === 'string' && t.trim()).map(t => t.trim().slice(0, 40)).slice(0, 20);
  const d = berlinDay(now);
  return append(db, uid, 'cx.notes', { id: newId(), title, topic: 'ohne', tags, body, src: 'api', created: d, upd: d });
}

// ---- MCP: the tools Claude sees ----
const TOOLS = [
  { name: 'lifeos_ueberblick', description: 'Heute in Life OS: offene und überfällige Aufgaben, Termine der nächsten Tage, Training, Protein und Wasser bisher, Morgen-Check.', inputSchema: { type: 'object', properties: {} } },
  { name: 'lifeos_bereich', description: 'Alle gespeicherten Daten eines Bereichs von Life OS als JSON.', inputSchema: { type: 'object', properties: { bereich: { type: 'string', enum: AREAS.map(a => a[0]), description: 'Welcher Bereich' } }, required: ['bereich'] } },
  { name: 'lifeos_suche', description: 'Durchsucht Notizen (Second Brain), Aufgaben und Projekte nach einem Begriff.', inputSchema: { type: 'object', properties: { q: { type: 'string', description: 'Suchbegriff' } }, required: ['q'] } },
  { name: 'lifeos_aufgabe_anlegen', description: 'Legt eine Aufgabe in Life OS an. Sie erscheint nach dem nächsten Abgleich in der App.', inputSchema: { type: 'object', properties: { text: { type: 'string' }, faellig: { type: 'string', description: 'Datum JJJJ-MM-TT, optional' } }, required: ['text'] } },
  { name: 'lifeos_notiz_anlegen', description: 'Legt eine Notiz im Wissen (Second Brain) von Life OS an.', inputSchema: { type: 'object', properties: { titel: { type: 'string' }, inhalt: { type: 'string', description: 'Markdown' }, tags: { type: 'array', items: { type: 'string' } } }, required: ['titel'] } },
];
const VERSIONS = ['2025-06-18', '2025-03-26', '2024-11-05'];
async function runTool(db, who, name, a, now) {
  const args = obj(a);
  if (name === 'lifeos_ueberblick') return today(db, who.user_id, who.scopes, now);
  if (name === 'lifeos_bereich') {
    if (!AREA[args.bereich]) throw new ApiError(404, 'Unbekannter Bereich.');
    if (!canRead(who.scopes, args.bereich)) throw new ApiError(403, `Kein Recht, ${AREA[args.bereich].name} zu lesen.`);
    return { bereich: args.bereich, daten: await readArea(db, who.user_id, args.bereich) };
  }
  if (name === 'lifeos_suche') return search(db, who.user_id, who.scopes, args.q);
  if (name === 'lifeos_aufgabe_anlegen') return { angelegt: await addTask(db, who.user_id, who.scopes, args, now) };
  if (name === 'lifeos_notiz_anlegen') return { angelegt: await addNote(db, who.user_id, who.scopes, args, now) };
  throw new ApiError(404, 'Unbekanntes Werkzeug.');
}
async function mcp(db, who, msg, now) {
  if (!msg || msg.jsonrpc !== '2.0' || typeof msg.method !== 'string') return reply(400, { jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Invalid Request' } });
  if (msg.id === undefined || msg.id === null) return reply(202, null);
  const ok = result => reply(200, { jsonrpc: '2.0', id: msg.id, result });
  const p = obj(msg.params);
  if (msg.method === 'initialize') return ok({ protocolVersion: VERSIONS.includes(p.protocolVersion) ? p.protocolVersion : VERSIONS[0], capabilities: { tools: {} }, serverInfo: { name: 'life-os', version: '1.0.0' }, instructions: 'Life OS ist das persönliche Betriebssystem des Nutzers: Aufgaben, Kalender, Finanzen, Training, Ernährung, Recovery, Gesundheit und Notizen. Antworte auf Deutsch.' });
  if (msg.method === 'ping') return ok({});
  if (msg.method === 'tools/list') return ok({ tools: TOOLS });
  if (msg.method === 'tools/call') {
    try {
      const res = await runTool(db, who, p.name, p.arguments, now);
      return ok({ content: [{ type: 'text', text: JSON.stringify(res, null, 2) }] });
    } catch (e) {
      if (!(e instanceof ApiError)) throw e;
      return ok({ content: [{ type: 'text', text: e.message }], isError: true });
    }
  }
  return reply(200, { jsonrpc: '2.0', id: msg.id, error: { code: -32601, message: 'Method not found' } });
}

// ---- the handler ----
export function createHandler({ db, now = () => new Date() }) {
  return async function handle(req) {
    if (req.method === 'OPTIONS') return reply(204, null);
    const url = new URL(req.url);
    const path = url.pathname.replace(/^.*?\/lifeos(?=\/|$)/, '').replace(/\/+$/, '') || '/';
    const seg = path.split('/').filter(Boolean);
    const isMcp = seg[0] === 'mcp';
    const auth = req.headers.get('authorization') || '';
    const key = /^Bearer\s+(lo_[A-Za-z0-9]+)$/.exec(auth.trim())?.[1] || (isMcp && /^lo_[A-Za-z0-9]+$/.test(seg[1] || '') ? seg[1] : '');
    if (!key) return fail(401, 'API-Schlüssel fehlt: Header "Authorization: Bearer lo_…".');
    try {
      const logPath = isMcp ? '/mcp' : path;
      const who = await db.auth(await sha256(key), req.method, logPath);
      if (!who || !who.ok) return fail(401, 'API-Schlüssel unbekannt oder gesperrt.');
      who.scopes = arr(who.scopes);
      if (who.limited) return fail(429, 'Zu viele Anfragen – höchstens 60 pro Minute.');
      let body = {};
      if (req.method === 'POST') { try { body = await req.json(); } catch { return fail(400, 'Inhalt muss JSON sein.'); } }
      const t = now();
      if (isMcp) return req.method === 'POST' ? await mcp(db, who, body, t) : fail(405, 'MCP spricht hier nur POST.');
      if (seg[0] !== 'v1') return fail(404, 'Unbekannter Pfad. Start: GET /v1');
      const [, area, extra] = seg;
      if (req.method === 'GET' && !area) return reply(200, { bereiche: AREAS.map(([id, name]) => ({ id, name, lesen: canRead(who.scopes, id), ...(WRITE[id] ? { schreiben: canWrite(who.scopes, id) } : {}) })) });
      if (req.method === 'GET' && area === 'heute') return reply(200, await today(db, who.user_id, who.scopes, t));
      if (req.method === 'GET' && area === 'suche') return reply(200, await search(db, who.user_id, who.scopes, url.searchParams.get('q')));
      if (req.method === 'POST' && area === 'aufgaben' && !extra) return reply(201, { angelegt: await addTask(db, who.user_id, who.scopes, obj(body), t) });
      if (req.method === 'POST' && area === 'notizen' && !extra) return reply(201, { angelegt: await addNote(db, who.user_id, who.scopes, obj(body), t) });
      if (req.method === 'GET' && AREA[area] && !extra) {
        if (!canRead(who.scopes, area)) return fail(403, `Dieser Schlüssel darf ${AREA[area].name} nicht lesen.`);
        return reply(200, { bereich: area, name: AREA[area].name, daten: await readArea(db, who.user_id, area) });
      }
      return fail(404, 'Unbekannter Pfad. Übersicht: GET /v1');
    } catch (e) {
      if (e instanceof ApiError) return fail(e.status, e.message);
      console.error(e);
      return fail(500, 'Serverfehler.');
    }
  };
}

// ---- the database through PostgREST, with the service role the function gets from Supabase ----
export function pgDb(base, serviceKey) {
  const h = { apikey: serviceKey, 'content-type': 'application/json', ...(serviceKey.startsWith('ey') ? { authorization: 'Bearer ' + serviceKey } : {}) };
  const rest = async (path, init = {}) => {
    const r = await fetch(base.replace(/\/$/, '') + '/rest/v1/' + path, { ...init, headers: { ...h, ...(init.headers || {}) } });
    if (!r.ok) throw new Error(`PostgREST ${r.status}: ${await r.text()}`);
    return r.json();
  };
  const rpc = (fn, args) => rest('rpc/' + fn, { method: 'POST', body: JSON.stringify(args) });
  return {
    auth: (hash, method, path) => rpc('api_auth', { key_hash: hash, req_method: method, req_path: path }),
    read: (uid, keys) => rest(`kv?select=key,value,rev&deleted=is.false&user_id=eq.${encodeURIComponent(uid)}&key=in.(${keys.map(k => encodeURIComponent(`"${k}"`)).join(',')})`),
    put: (uid, k, val, base) => rpc('kv_api_put', { uid, k, val, base }),
  };
}

if (typeof Deno !== 'undefined') {
  const env = n => Deno.env.get(n) || '';
  Deno.serve(createHandler({ db: pgDb(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY') || env('SUPABASE_SECRET_KEY')) }));
}
