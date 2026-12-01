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
  ['kalender', 'Kalender & Routinen', ['cx.gcal', 'cx.exams', 'cx.subs', 'rout.days', 'rout.steps', 'rout.pack']],
  ['ziele', 'Ziele & Rückblicke', ['cx.pillars']],
  ['finanzen', 'Finanzen & Investments', ['cx.accounts', 'cx.tx', 'cx.cats', 'cx.subs', 'cx.budgets', 'cx.fingoal']],
  ['arbeit', 'Arbeit & Lernen', ['cx.depts', 'cx.exams', 'cx.stasks']],
  ['ernaehrung', 'Ernährung', ['food.days', 'food.dishes', 'food.supps', 'food.shop', 'food.need', 'food.settings']],
  ['gesundheit', 'Gesundheit', ['cx.health', 'body.weight', 'body.log', 'body.quarter']],
  ['training', 'Training', ['train.plan', 'train.sess']],
  ['recovery', 'Recovery', ['rec.morning', 'rec.weekly', 'rec.complaints', 'rec.flags', 'rec.cycle', 'rec.mobility', 'rec.blocks']],
  ['notizen', 'Wissen (Notizen)', ['cx.notes']],
  ['agenten', 'KI-Agents', ['cx.agents']],
];
const WRITE = { aufgaben: 'Aufgaben anlegen', notizen: 'Notizen anlegen', training: 'Trainingsplan ändern', ernaehrung: 'Ernährungsplan ändern' };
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
  if (canRead(scopes, 'kalender')) for (const e of arr(obj(get('cx.gcal')).events)) if (e && e.s && e.s.slice(0, 10) <= week && (e.e || e.s).slice(0, 10) >= d) termine.push({ datum: e.s.slice(0, 10), titel: e.t, uhrzeit: e.ganz ? null : e.s.slice(11, 16), bis: e.ganz ? e.e : e.e.slice(11, 16), ...(e.ort ? { ort: e.ort } : {}) });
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
  if (canRead(scopes, 'gesundheit') || canRead(scopes, 'recovery')) {
    const h = obj(get('cx.health')), days = obj(h.days), v = obj(days[d]), y = obj(days[addDays(d, -1)]);
    if (Object.keys(v).length || Object.keys(y).length) out.fitbit = {
      letzte_nacht: v.sleep ? { schlaf_min: v.sleep.asleep ?? null, bett: v.sleep.bed ?? null, auf: v.sleep.wake ?? null, tief_min: v.sleep.deep ?? null, rem_min: v.sleep.rem ?? null } : null,
      ruhepuls: v.rhr ?? null, hrv_ms: v.hrv ?? null, hauttemperatur_abweichung: v.temp ?? null, schritte_gestern: y.steps ?? null,
      ...(h.status === 'neu-verbinden' ? { hinweis: 'Google-Anmeldung abgelaufen – in Life OS neu verbinden.' } : {}),
    };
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

// ---- plans: replaced as a whole, checked first; names keep their ids so history stays linked ----
const slug = s => String(s).toLowerCase().replace(/[äöüß]/g, c => ({ ä: 'ae', ö: 'oe', ü: 'ue', ß: 'ss' }[c])).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'x';
const key = s => String(s || '').trim().toLowerCase();
const txt = (v, max, what, req = false) => {
  if (v == null || v === '') { if (req) throw new ApiError(400, `${what} fehlt.`); return ''; }
  if (typeof v !== 'string' || v.length > max) throw new ApiError(400, `${what}: Text mit höchstens ${max} Zeichen.`);
  return v.trim();
};
const int = (v, lo, hi, what) => { if (!Number.isInteger(v) || v < lo || v > hi) throw new ApiError(400, `${what}: ganze Zahl von ${lo} bis ${hi}.`); return v; };
function idsFor(items, old, name) {
  const byName = new Map(old.filter(o => o && o.id).map(o => [key(o.name), o.id])), taken = new Set();
  return items.map(it => {
    let id = typeof it.id === 'string' && /^[\w-]{1,64}$/.test(it.id) ? it.id : byName.get(key(it[name])) || slug(it[name]);
    for (let n = 2; taken.has(id); n++) id = `${slug(it[name])}-${n}`;
    taken.add(id);
    return id;
  });
}
const DAYS = ['mo', 'di', 'mi', 'do', 'fr', 'sa', 'so'], TYPES = ['kraft', 'cardio', 'athletik', 'ruhe'], KINDS = ['super', 'circuit', 'single'];
const CATS = ['push', 'pull', 'sch', 'quad', 'hk', 'ws', 'core', 'ath', 'prep'], UNITS = ['reps', 'sec', 'min', 'check'];
export function checkPlan(p, old) {
  if (!p || !Array.isArray(p.days) || p.days.length !== 7) throw new ApiError(400, 'Der Plan braucht genau 7 Tage (mo bis so).');
  const oldEx = arr(old && old.days).flatMap(d => arr(d && d.blocks).flatMap(b => arr(b && b.ex)));
  const allEx = [];
  const days = p.days.map((d, i) => {
    const w = `Tag ${DAYS[i]}`;
    if (!d || (d.id != null && d.id !== DAYS[i])) throw new ApiError(400, `${w}: die Tage stehen in der Reihenfolge ${DAYS.join(', ')}.`);
    if (d.type != null && !TYPES.includes(d.type)) throw new ApiError(400, `${w}: type ist eins von ${TYPES.join(', ')}.`);
    const blocks = arr(d.blocks).map((b, j) => {
      const bw = `${w}, Block ${j + 1}`;
      if (!b || !Array.isArray(b.ex)) throw new ApiError(400, `${bw}: ex (Liste der Übungen) fehlt.`);
      if (b.kind != null && !KINDS.includes(b.kind)) throw new ApiError(400, `${bw}: kind ist eins von ${KINDS.join(', ')}.`);
      const ex = b.ex.map(e => {
        const ew = `${bw}, Übung ${e && e.name ? e.name : '?'}`;
        if (!e || typeof e !== 'object') throw new ApiError(400, `${bw}: Übung ist kein Objekt.`);
        if (!CATS.includes(e.cat)) throw new ApiError(400, `${ew}: Kategorie (cat) ist eins von ${CATS.join(', ')}.`);
        const unit = e.unit == null ? 'reps' : e.unit;
        if (!UNITS.includes(unit)) throw new ApiError(400, `${ew}: unit ist eins von ${UNITS.join(', ')}.`);
        const min = int(e.min ?? 0, 0, 999, `${ew}: min`), max = int(e.max ?? min, min, 999, `${ew}: max (≥ min)`);
        const out = { name: txt(e.name, 80, `${bw}: Name der Übung`, true), cat: e.cat, sets: int(e.sets, 1, 12, `${ew}: Sätze`), min, max, unit,
          load: txt(e.load, 20, `${ew}: load`), per: txt(e.per, 20, `${ew}: per`), eq: txt(e.eq, 80, `${ew}: eq`), note: txt(e.note, 300, `${ew}: note`),
          rest: e.rest == null ? null : int(e.rest, 0, 900, `${ew}: rest (Sekunden)`), id: e.id };
        allEx.push(out);
        return out;
      });
      return { label: txt(b.label, 40, `${bw}: label`) || String.fromCharCode(65 + j), kind: b.kind || 'single', rest: b.rest == null ? 60 : int(b.rest, 0, 900, `${bw}: rest`), ex };
    });
    return { id: DAYS[i], name: txt(d.name, 60, `${w}: name`, true), type: d.type || (blocks.length ? 'kraft' : 'ruhe'), meta: txt(d.meta, 120, `${w}: meta`),
      warm: arr(d.warm).map(x => txt(x, 120, `${w}: warm`)).filter(Boolean), mob: txt(d.mob, 120, `${w}: mob`), blocks };
  });
  // the same exercise on two days keeps one id; a new one gets its id from the name
  const ids = idsFor(allEx, oldEx, 'name'), seen = new Map();
  allEx.forEach((e, i) => { const k = key(e.name); e.id = seen.get(k) || ids[i]; seen.set(k, e.id); });
  return { v: 1, days };
}
const SLOTS = ['fr', 'mi', 'sn', 'ab', 'dr'], WHEN = ['wt', 'we', 'all'], GROUPS = ['morgens', 'mittags', 'abends'];
export function checkDishes(list, old) {
  if (!Array.isArray(list) || !list.length || list.length > 200) throw new ApiError(400, 'gerichte: Liste mit 1 bis 200 Gerichten.');
  const out = list.map((d, i) => {
    const w = `Gericht ${i + 1}${d && d.name ? ` (${d.name})` : ''}`;
    if (!d || !SLOTS.includes(d.slot)) throw new ApiError(400, `${w}: slot ist eins von ${SLOTS.join(', ')} (Frühstück, Mittag, Snack, Abend, Drink).`);
    if (!WHEN.includes(d.days)) throw new ApiError(400, `${w}: days ist eins von ${WHEN.join(', ')} (Mo–Fr, Sa–So, immer).`);
    return { id: d.id, slot: d.slot, days: d.days, name: txt(d.name, 80, `${w}: name`, true), g: int(d.g ?? 0, 0, 200, `${w}: g (Gramm Protein)`), ing: txt(d.ing, 600, `${w}: ing`), ...(d.free ? { free: true } : {}) };
  });
  const ids = idsFor(out, arr(old), 'name');
  return out.map((d, i) => ({ ...d, id: ids[i] }));
}
export function checkSupps(list, old) {
  if (!Array.isArray(list) || list.length > 60) throw new ApiError(400, 'supplements: Liste mit höchstens 60 Einträgen.');
  const out = list.map((x, i) => {
    const w = `Supplement ${i + 1}${x && x.name ? ` (${x.name})` : ''}`;
    if (!x || !GROUPS.includes(x.group)) throw new ApiError(400, `${w}: group ist eins von ${GROUPS.join(', ')}.`);
    return { id: x.id, group: x.group, name: txt(x.name, 120, `${w}: name`, true), ...(x.hint ? { hint: txt(x.hint, 120, `${w}: hint`) } : {}), ...(x.shake ? { shake: int(x.shake, 0, 100, `${w}: shake (Gramm Protein)`) } : {}) };
  });
  const ids = idsFor(out, arr(old), 'name');
  return out.map((x, i) => ({ ...x, id: ids[i] }));
}
async function replace(db, uid, k, make) {
  for (let i = 0; i < 4; i++) {
    const [row] = await db.read(uid, [k]);
    const value = make(row ? row.value : undefined);
    const rev = await db.put(uid, k, value, row ? row.rev : 0);
    if (rev !== null && rev !== undefined) return value;
  }
  throw new ApiError(409, 'Gerade wird viel abgeglichen – bitte gleich nochmal versuchen.');
}
// The Obsidian vault, sent by the script on the PC (tools/vault-sync) when it changed; the app
// applies it like a vault import. Only Markdown, only relative paths inside the vault.
async function putVault(db, uid, scopes, b, now) {
  if (!scopes.includes('vault:schreiben')) throw new ApiError(403, 'Dieser Schlüssel darf den Obsidian-Vault nicht hochladen.');
  if (typeof b.hash !== 'string' || !/^[0-9a-f]{64}$/.test(b.hash)) throw new ApiError(400, 'hash: SHA-256 des Vaults (64 Hex-Zeichen).');
  if (!Array.isArray(b.notes) || b.notes.length > 5000) throw new ApiError(400, 'notes: Liste mit höchstens 5000 Notizen.');
  let size = 0;
  const notes = b.notes.map((n, i) => {
    const path = n && typeof n.path === 'string' ? n.path : '';
    if (!/\.md$/i.test(path) || path.length > 400 || /(^|\/)\.\.(\/|$)|^\/|\\/.test(path)) throw new ApiError(400, `Notiz ${i + 1}: path ist ein relativer Pfad zu einer .md-Datei im Vault.`);
    if (typeof n.text !== 'string' || n.text.length > 500000) throw new ApiError(400, `${path}: text fehlt oder ist zu lang.`);
    size += n.text.length;
    return { path, text: n.text };
  });
  if (size > 8e6) throw new ApiError(413, 'Der Vault ist zu groß für einen Abgleich (über 8 MB Text).');
  const [old] = await db.read(uid, ['cx.inbox.vault']);
  if (old && old.value && old.value.hash === b.hash) return { unveraendert: true, notizen: notes.length };
  await replace(db, uid, 'cx.inbox.vault', () => ({ at: now.toISOString(), name: txt(b.name, 80, 'name') || 'Obsidian', hash: b.hash, notes }));
  return { gespeichert: true, notizen: notes.length };
}
async function setTraining(db, uid, scopes, b) {
  if (!canWrite(scopes, 'training')) throw new ApiError(403, 'Dieser Schlüssel hat kein Recht, den Trainingsplan zu ändern.');
  const plan = await replace(db, uid, 'train.plan', old => checkPlan(b.plan, old));
  return { gespeichert: 'train.plan', tage: plan.days.map(d => `${d.id}: ${d.name} (${d.blocks.reduce((n, x) => n + x.ex.length, 0)} Übungen)`) };
}
async function setFood(db, uid, scopes, b) {
  if (!canWrite(scopes, 'ernaehrung')) throw new ApiError(403, 'Dieser Schlüssel hat kein Recht, den Ernährungsplan zu ändern.');
  if (b.gerichte == null && b.supplements == null) throw new ApiError(400, 'gerichte und/oder supplements angeben.');
  if (b.gerichte != null) checkDishes(b.gerichte, []);
  if (b.supplements != null) checkSupps(b.supplements, []);
  const out = {};
  if (b.gerichte != null) out.gerichte = (await replace(db, uid, 'food.dishes', old => checkDishes(b.gerichte, old))).length;
  if (b.supplements != null) out.supplements = (await replace(db, uid, 'food.supps', old => checkSupps(b.supplements, old))).length;
  return { gespeichert: out };
}

// ---- MCP: the tools Claude sees ----
const TOOLS = [
  { name: 'lifeos_ueberblick', description: 'Heute in Life OS: offene und überfällige Aufgaben, Termine der nächsten Tage, Training, Protein und Wasser bisher, Morgen-Check.', inputSchema: { type: 'object', properties: {} } },
  { name: 'lifeos_bereich', description: 'Alle gespeicherten Daten eines Bereichs von Life OS als JSON.', inputSchema: { type: 'object', properties: { bereich: { type: 'string', enum: AREAS.map(a => a[0]), description: 'Welcher Bereich' } }, required: ['bereich'] } },
  { name: 'lifeos_suche', description: 'Durchsucht Notizen (Second Brain), Aufgaben und Projekte nach einem Begriff.', inputSchema: { type: 'object', properties: { q: { type: 'string', description: 'Suchbegriff' } }, required: ['q'] } },
  { name: 'lifeos_aufgabe_anlegen', description: 'Legt eine Aufgabe in Life OS an. Sie erscheint nach dem nächsten Abgleich in der App.', inputSchema: { type: 'object', properties: { text: { type: 'string' }, faellig: { type: 'string', description: 'Datum JJJJ-MM-TT, optional' } }, required: ['text'] } },
  { name: 'lifeos_notiz_anlegen', description: 'Legt eine Notiz im Wissen (Second Brain) von Life OS an.', inputSchema: { type: 'object', properties: { titel: { type: 'string' }, inhalt: { type: 'string', description: 'Markdown' }, tags: { type: 'array', items: { type: 'string' } } }, required: ['titel'] } },
  { name: 'lifeos_trainingsplan_setzen', description: 'Ersetzt den ganzen Trainingsplan. Vorher mit lifeos_bereich "training" den aktuellen Plan (train.plan) lesen, ändern und vollständig zurückgeben. 7 Tage mo–so; Übung: name, cat (push pull sch quad hk ws core ath prep), sets, min, max, unit (reps sec min check), optional load, per, eq, note, rest. Gleich benannte Übungen behalten ihre Historie.', inputSchema: { type: 'object', properties: { plan: { type: 'object', description: '{ days: [7 Tage { id, name, type (kraft cardio athletik ruhe), meta, warm: [], mob, blocks: [{ label, kind (super circuit single), rest, ex: [Übungen] }] }] }' } }, required: ['plan'] } },
  { name: 'lifeos_ernaehrungsplan_setzen', description: 'Ersetzt die Gerichte und/oder die Supplements des Ernährungsplans. Vorher mit lifeos_bereich "ernaehrung" lesen (food.dishes, food.supps). Gericht: name, slot (fr mi sn ab dr), days (wt we all), g (Gramm Protein), ing (Zutaten). Supplement: name, group (morgens mittags abends), optional hint, shake (Gramm Protein).', inputSchema: { type: 'object', properties: { gerichte: { type: 'array', items: { type: 'object' } }, supplements: { type: 'array', items: { type: 'object' } } } } },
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
  if (name === 'lifeos_trainingsplan_setzen') return setTraining(db, who.user_id, who.scopes, args);
  if (name === 'lifeos_ernaehrungsplan_setzen') return setFood(db, who.user_id, who.scopes, args);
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

// ---- automatic sources: the Notion databases (and Google Kalender, below) ----
// The data sources are found by their title and checked by a few of their columns, so no
// Notion ids live in the code. The rows become the snapshot the import generator reads;
// the app turns it into its collections with the same code (js/core/notionmap.js).
const NOTION = 'https://api.notion.com/v1', NOTION_VERSION = '2025-09-03';
const SOURCES = [
  ['accounts', 'Konten & Vermögen', ['Kontotyp']],
  ['balances', 'Vermögensverlauf', ['Stichtag', 'Wert', 'Konto']],
  ['transactions', 'Transactions', ['Betrag', 'Typ', 'Status']],
  ['projects', 'Bereiche', ['Nächster Meilenstein', 'Status']],
  ['log', 'Business Log', ['Eintrag', 'Stunden']],
  ['pillars', 'Säulen-Check-in', ['Körper', 'Fokus']],
];
const plain = rt => arr(rt).map(t => (t && t.plain_text) || '').join('');
const hex = id => String(id || '').replace(/-/g, '');
export function propValue(p) {
  if (!p || typeof p !== 'object') return null;
  switch (p.type) {
    case 'title': return plain(p.title).trim() || null;
    case 'rich_text': return plain(p.rich_text).trim() || null;
    case 'number': return typeof p.number === 'number' ? p.number : null;
    case 'select': return p.select ? p.select.name : null;
    case 'status': return p.status ? p.status.name : null;
    case 'date': return p.date ? p.date.start : null;
    case 'checkbox': return !!p.checkbox;
    case 'relation': return arr(p.relation).map(r => hex(r.id));
    default: return null;
  }
}
const first = v => (Array.isArray(v) ? v[0] || null : null);
const ROW = {
  accounts: v => ({ name: v('Name'), kontotyp: v('Kontotyp') }),
  balances: v => ({ stichtag: v('Stichtag'), wert: v('Wert'), konto: first(v('Konto')) }),
  transactions: v => ({ beschreibung: v('Beschreibung'), betrag: v('Betrag'), datum: v('Datum'), kategorie: v('Kategorie'), status: v('Status'), typ: v('Typ'), notizen: v('Notizen'), konto: first(v('Konto')) }),
  projects: v => ({ bereich: v('Bereich'), status: v('Status'), meilenstein: v('Nächster Meilenstein'), ziel: v('Ziel') }),
  log: v => ({ eintrag: v('Eintrag'), datum: v('Datum'), bereich: first(v('Bereich')), stunden: v('Stunden'), einnahmen: v('Einnahmen'), ausgaben: v('Ausgaben') }),
  pillars: v => ({ woche: v('Kalender Woche'), datum: v('Datum'), koerper: v('Körper'), karriere: v('Karriere'), business: v('Business'), fokus: v('Fokus'), netzwerk: v('Netzwerk'), notiz: v('Notiz') }),
};
// One row: its page id without dashes plus the filled fields; a row with nothing filled is left out.
function flatRow(kind, page) {
  // column names matched without regard to umlaut encoding or case
  const nk = s => String(s).normalize('NFC').trim().toLowerCase(), props = Object.fromEntries(Object.entries(obj(page.properties)).map(([k, v]) => [nk(k), v]));
  const raw = ROW[kind](name => propValue(props[nk(name)])), out = { id: hex(page.id) };
  for (const [k, v] of Object.entries(raw)) if (v !== null && v !== undefined && v !== '' && !(Array.isArray(v) && !v.length)) out[k] = v;
  return Object.keys(out).length > 1 ? out : null;
}
async function notionSnapshot(token, f, now) {
  const call = async (path, body) => {
    const r = await f(NOTION + path, { method: body ? 'POST' : 'GET', headers: { authorization: 'Bearer ' + token, 'notion-version': NOTION_VERSION, 'content-type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) });
    if (r.status === 401) throw new ApiError(502, 'Notion lehnt den Schlüssel ab – NOTION_TOKEN in Supabase prüfen.');
    if (!r.ok) throw new ApiError(502, `Notion antwortet nicht (${r.status}).`);
    return r.json();
  };
  const all = async (path, body) => {
    const out = [];
    for (let cursor, i = 0; i < 100; i++) {
      const r = await call(path, { ...body, page_size: 100, ...(cursor ? { start_cursor: cursor } : {}) });
      out.push(...arr(r.results));
      if (!r.has_more || !r.next_cursor) return out;
      cursor = r.next_cursor;
    }
    return out;
  };
  const found = await all('/search', { filter: { property: 'object', value: 'data_source' } });
  // titles compared without case, spaces and umlaut encoding; columns asked for when the search leaves them out
  const norm = s => String(s || '').normalize('NFC').replace(/\s+/g, ' ').trim().toLowerCase();
  const name = d => plain(d.title) || d.name || '';
  const cols = async d => { if (!d.properties) { try { d.properties = obj((await call(`/data_sources/${d.id}`)).properties); } catch { d.properties = {}; } } return d.properties; };
  const snap = { at: now.toISOString() };
  for (const [kind, title, need] of SOURCES) {
    let ds = null;
    for (const d of found.filter(x => norm(name(x)) === norm(title))) {
      const have = Object.keys(await cols(d)).map(norm);
      if (need.every(c => have.includes(norm(c)))) { ds = d; break; }
    }
    if (!ds) {
      const seen = [...new Set(found.map(name).filter(Boolean))].slice(0, 25).join(', ');
      throw new ApiError(424, `Notion-Datenbank „${title}“ nicht gefunden – in Notion bei der Datenbank ••• → Verbindungen → deine Life-OS-Integration hinzufügen. Sichtbar sind: ${seen || 'keine Datenbanken'}.`);
    }
    snap[kind] = (await all(`/data_sources/${ds.id}/query`, {})).map(pg => flatRow(kind, pg)).filter(Boolean);
  }
  // a fingerprint of the rows: the app applies a snapshot only when Notion really changed
  snap.hash = await sha256(JSON.stringify(SOURCES.map(([k]) => snap[k])));
  return snap;
}

// ---- Google Kalender through its secret iCal address: events from a week back to two months ahead ----
const TZ = 'Europe/Berlin';
const pad = n => String(n).padStart(2, '0');
function tzOffset(ms, tz) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' })
    .formatToParts(new Date(ms)).map(x => [x.type, x.value]));
  return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour % 24, +p.minute, +p.second) - Math.floor(ms / 1000) * 1000;
}
function wallToUtc(w, tz) {
  const guess = Date.UTC(w.y, w.m - 1, w.d, w.h, w.mi, w.s);
  let ms = guess - tzOffset(guess, tz);
  ms = guess - tzOffset(ms, tz);
  return ms;
}
const berlin = ms => { const o = tzOffset(ms, TZ), d = new Date(ms + o); return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}T${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`; };
const isoDay = w => `${w.y}-${pad(w.m)}-${pad(w.d)}`;
const dayMs = w => Date.UTC(w.y, w.m - 1, w.d);
const fromDayMs = ms => { const d = new Date(ms); return { y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, d: d.getUTCDate(), h: 0, mi: 0, s: 0 }; };
const unesc = v => v.replace(/\\n/gi, '\n').replace(/\\([,;\\])/g, '$1');
// a date or date-time property → { w: wall parts, date: bool, tz }
function when(prop) {
  if (!prop) return null;
  const m = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})(Z)?)?$/.exec(prop.value.trim());
  if (!m) return null;
  const w = { y: +m[1], m: +m[2], d: +m[3], h: +(m[4] || 0), mi: +(m[5] || 0), s: +(m[6] || 0) };
  if (!m[4] || prop.params.VALUE === 'DATE') return { w, date: true };
  return { w, date: false, tz: m[7] ? 'UTC' : prop.params.TZID || TZ };
}
const utcOf = t => (t.date ? dayMs(t.w) : t.tz === 'UTC' ? Date.UTC(t.w.y, t.w.m - 1, t.w.d, t.w.h, t.w.mi, t.w.s) : wallToUtc(t.w, t.tz));
function readProps(lines) {
  const props = {};
  for (const line of lines) {
    let q = false, i = 0;
    for (; i < line.length; i++) { if (line[i] === '"') q = !q; else if (line[i] === ':' && !q) break; }
    const [name, ...ps] = line.slice(0, i).split(';'), params = {};
    for (const x of ps) { const [k, v = ''] = x.split('='); params[k.toUpperCase()] = v.replace(/^"|"$/g, ''); }
    (props[name.toUpperCase()] = props[name.toUpperCase()] || []).push({ params, value: line.slice(i + 1) });
  }
  return props;
}
const WD = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];
function durationMs(v) {
  const m = /^([+-])?P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(v || '');
  if (!m) return 0;
  return (m[1] === '-' ? -1 : 1) * (((+m[2] || 0) * 7 + (+m[3] || 0)) * 864e5 + (+m[4] || 0) * 36e5 + (+m[5] || 0) * 6e4 + (+m[6] || 0) * 1e3);
}
// The start wall times of a repeating event, in the event's own time zone, up to `endMs` (UTC).
function expand(start, rule, endMs, tz) {
  const r = Object.fromEntries(rule.split(';').map(x => x.split('=')).map(([k, v]) => [k.toUpperCase(), v]));
  const freq = r.FREQ, step = Math.max(1, +r.INTERVAL || 1), count = r.COUNT ? +r.COUNT : Infinity;
  const until = r.UNTIL ? when({ value: r.UNTIL, params: {} }) : null;
  const untilMs = until ? (until.date ? dayMs(until.w) + 864e5 - 1 : utcOf({ ...until, tz: until.tz || tz })) : Infinity;
  const byday = (r.BYDAY || '').split(',').filter(Boolean).map(x => { const m = /^([+-]?\d+)?([A-Z]{2})$/.exec(x); return m ? { n: m[1] ? +m[1] : 0, wd: WD.indexOf(m[2]) } : null; }).filter(Boolean);
  const bymd = (r.BYMONTHDAY || '').split(',').filter(Boolean).map(Number);
  const out = [], s0 = dayMs(start.w), toMs = w => (start.date ? dayMs(w) : utcOf({ w, date: false, tz }));
  const take = ms => { const w = { ...fromDayMs(ms), h: start.w.h, mi: start.w.mi, s: start.w.s }; return w; };
  let n = 0;
  const push = w => { if (dayMs(w) < s0) return true; const u = toMs(w); if (u > untilMs || n >= count || u > endMs) return false; n++; out.push(w); return true; };
  for (let i = 0, guard = 0; guard < 3000; i += step, guard++) {
    let cands = [];
    if (freq === 'DAILY') cands = [take(s0 + i * 864e5)];
    else if (freq === 'WEEKLY') {
      const mon = s0 - ((new Date(s0).getUTCDay() + 6) % 7) * 864e5 + i * 7 * 864e5;
      const wds = byday.length ? byday.map(b => b.wd) : [new Date(s0).getUTCDay()];
      cands = [...new Set(wds)].map(wd => mon + ((wd + 6) % 7) * 864e5).sort((a, b) => a - b).map(take);
    } else if (freq === 'MONTHLY' || freq === 'YEARLY') {
      const y = start.w.y + (freq === 'YEARLY' ? i : Math.floor((start.w.m - 1 + i) / 12)), mo = freq === 'YEARLY' ? start.w.m : ((start.w.m - 1 + i) % 12) + 1;
      const last = new Date(Date.UTC(y, mo, 0)).getUTCDate();
      let days = [];
      if (byday.length && freq === 'MONTHLY') {
        for (const b of byday) {
          const all = [];
          for (let d = 1; d <= last; d++) if (new Date(Date.UTC(y, mo - 1, d)).getUTCDay() === b.wd) all.push(d);
          if (!b.n) days.push(...all); else { const d = b.n > 0 ? all[b.n - 1] : all[all.length + b.n]; if (d) days.push(d); }
        }
      } else if (bymd.length) days = bymd.map(d => (d < 0 ? last + 1 + d : d)).filter(d => d >= 1 && d <= last);
      else if (start.w.d <= last) days = [start.w.d];
      cands = [...new Set(days)].sort((a, b) => a - b).map(d => take(Date.UTC(y, mo - 1, d)));
    } else return [start.w];
    for (const w of cands) if (!push(w)) return out;
  }
  return out;
}
// iCal text → events overlapping the days from..to (Berlin), sorted:
// { id, t: title, s: start, e: end, ganz?: true for all-day, ort? } – times as YYYY-MM-DDTHH:MM in Berlin.
export function parseIcs(text, from, to) {
  const lines = String(text || '').replace(/\r?\n[ \t]/g, '').split(/\r?\n/);
  const blocks = [];
  for (let i = 0, cur = null; i < lines.length; i++) {
    if (lines[i] === 'BEGIN:VEVENT') cur = [];
    else if (lines[i] === 'END:VEVENT' && cur) { blocks.push(readProps(cur)); cur = null; } else if (cur) cur.push(lines[i]);
  }
  const fromMs = Date.UTC(+from.slice(0, 4), +from.slice(5, 7) - 1, +from.slice(8, 10)) - 2 * 864e5, endMs = Date.UTC(+to.slice(0, 4), +to.slice(5, 7) - 1, +to.slice(8, 10)) + 2 * 864e5;
  const val = (p, k) => (p[k] && p[k][0] ? p[k][0] : null);
  const moved = new Map(), out = [];
  for (const p of blocks) { const rid = when(val(p, 'RECURRENCE-ID')); if (rid) moved.set(`${(val(p, 'UID') || {}).value}|${utcOf(rid)}`, true); }
  for (const p of blocks) {
    if (/^CANCELLED$/i.test((val(p, 'STATUS') || {}).value || '')) continue;
    const st = when(val(p, 'DTSTART'));
    if (!st) continue;
    const uid = (val(p, 'UID') || {}).value || 'x', title = unesc((val(p, 'SUMMARY') || {}).value || '(ohne Titel)').trim(), ort = unesc((val(p, 'LOCATION') || {}).value || '').trim();
    const tz = st.tz && st.tz !== 'UTC' ? st.tz : TZ;
    const en = when(val(p, 'DTEND'));
    const dur = en ? utcOf(en) - utcOf(st) : val(p, 'DURATION') ? durationMs(val(p, 'DURATION').value) : st.date ? 864e5 : 0;
    const rule = val(p, 'RRULE'), isOverride = !!val(p, 'RECURRENCE-ID');
    const ex = new Set((p.EXDATE || []).flatMap(x => x.value.split(',').map(v => when({ value: v, params: x.params }))).filter(Boolean).map(utcOf));
    const starts = rule && !isOverride ? expand(st, rule.value, endMs, tz) : [st.w];
    for (const w of starts) {
      const u = st.date ? dayMs(w) : st.tz === 'UTC' && !rule ? utcOf(st) : utcOf({ w, date: false, tz: st.tz || TZ });
      if (ex.has(u) || (!isOverride && rule && moved.has(`${uid}|${u}`))) continue;
      if (u + Math.max(dur, 1) <= fromMs || u > endMs) continue;
      let s, e;
      if (st.date) { s = isoDay(w); e = isoDay(fromDayMs(dayMs(w) + Math.max(864e5, dur) - 864e5)); } else { s = berlin(u); e = berlin(u + dur); }
      if (e.slice(0, 10) < from || s.slice(0, 10) > to) continue;
      out.push({ id: `${uid}@${s}`, t: title, s, e, ...(st.date ? { ganz: true } : {}), ...(ort ? { ort } : {}) });
      if (out.length > 3000) break;
    }
  }
  return out.sort((a, b) => (a.s < b.s ? -1 : a.s > b.s ? 1 : a.t.localeCompare(b.t)));
}
async function calendarEvents(url, f, now) {
  if (!/^https:\/\//.test(url)) throw new ApiError(400, 'GCAL_ICS_URL muss mit https:// beginnen.');
  const r = await f(url, { headers: { accept: 'text/calendar' } });
  if (!r.ok) throw new ApiError(502, `Google Kalender antwortet nicht (${r.status}) – ist die geheime iCal-Adresse noch gültig?`);
  const text = await r.text();
  if (!/BEGIN:VCALENDAR/.test(text)) throw new ApiError(502, 'Unter GCAL_ICS_URL liegt kein Kalender (iCal).');
  const today = berlinDay(now);
  return parseIcs(text, addDays(today, -7), addDays(today, 60));
}

// ---- Fitbit through the Google Health API ----
// Sign-in once from Einstellungen: /google/start (with the app's Supabase session) gives the
// Google consent link; Google sends the person back to /google/callback, where the refresh token
// is stored in the server-only table google_tokens – never in the synced data. /sync then reads
// the last 14 days into cx.health. Read-only scopes only.
const GH = 'https://health.googleapis.com/v4/users/me';
const G_SCOPES = ['sleep', 'health_metrics_and_measurements', 'activity_and_fitness'].map(x => `https://www.googleapis.com/auth/googlehealth.${x}.readonly`);
const b64u = s => btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64u = s => atob(s.replace(/-/g, '+').replace(/_/g, '/'));
async function hmac(secret, text) {
  const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return [...new Uint8Array(await crypto.subtle.sign('HMAC', k, new TextEncoder().encode(text)))].map(b => b.toString(16).padStart(2, '0')).join('');
}
async function makeState(uid, now, secret) { const payload = `${uid}.${Math.floor(now.getTime() / 1000)}`; return `${b64u(payload)}.${await hmac(secret, payload)}`; }
async function readState(state, now, secret) {
  try {
    const [p, sig] = String(state || '').split('.'), payload = unb64u(p), [uid, ts] = payload.split('.');
    if (!uid || !sig || sig !== await hmac(secret, payload)) return null;
    return now.getTime() / 1000 - Number(ts) < 900 ? uid : null;
  } catch { return null; }
}
const redirectUri = env => `${String(env.SUPABASE_URL || '').replace(/\/$/, '')}/functions/v1/lifeos/google/callback`;
const form = o => new URLSearchParams(o).toString();

async function google(req, url, seg, { db, env, f, now }) {
  const secret = env.GOOGLE_CLIENT_SECRET || '';
  if (seg[1] === 'start' && req.method === 'POST') {
    const jwt = (/^Bearer\s+(.+)$/.exec((req.headers.get('authorization') || '').trim()) || [])[1];
    const uid = jwt ? await db.userFromJwt(jwt) : null;
    if (!uid) return fail(401, 'In Life OS anmelden, dann verbinden.');
    if (!env.GOOGLE_CLIENT_ID || !secret) return fail(500, 'GOOGLE_CLIENT_ID und GOOGLE_CLIENT_SECRET sind in Supabase nicht gesetzt.');
    const q = { client_id: env.GOOGLE_CLIENT_ID, redirect_uri: redirectUri(env), response_type: 'code', access_type: 'offline', prompt: 'consent', include_granted_scopes: 'true', scope: G_SCOPES.join(' '), state: await makeState(uid, now, secret) };
    return reply(200, { url: 'https://accounts.google.com/o/oauth2/v2/auth?' + form(q) });
  }
  if (seg[1] === 'callback' && req.method === 'GET') {
    const back = r => new Response(null, { status: 302, headers: { location: `${env.APP_URL || 'https://julians4.github.io/ki-apps/'}?google=${r}#einstellungen` } });
    const uid = await readState(url.searchParams.get('state'), now, secret);
    if (!uid) return back('state');
    if (url.searchParams.get('error')) return back('abgelehnt');
    const t = await f('https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: form({ code: url.searchParams.get('code') || '', client_id: env.GOOGLE_CLIENT_ID, client_secret: secret, redirect_uri: redirectUri(env), grant_type: 'authorization_code' }) });
    const tok = t.ok ? await t.json() : null;
    if (!tok || !tok.refresh_token) return back('fehler');
    const id = await f(GH + '/identity', { headers: { authorization: 'Bearer ' + tok.access_token, accept: 'application/json' } });
    if (!id.ok && /ACCOUNT_NOT_LINKED/.test(await id.text())) return back('nicht-verknuepft');
    await db.putGoogleToken(uid, tok.refresh_token, tok.scope || '');
    return back('ok');
  }
  return fail(404, 'Unbekannter Pfad.');
}

// ---- reading the health data ----
const camel = t => t.replace(/-([a-z])/g, (_, c) => c.toUpperCase());
const numOf = v => (typeof v === 'number' ? v : typeof v === 'string' && /^-?\d+(\.\d+)?$/.test(v) ? Number(v) : null);
const ymd = d => (d && d.year ? `${d.year}-${pad(d.month)}-${pad(d.day)}` : null);
const localOf = (iso, off) => { const ms = Date.parse(iso) + (parseInt(off, 10) || 0) * 1000; const d = new Date(ms); return { date: d.toISOString().slice(0, 10), hm: `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}` }; };
// the value of a daily data point: the field whose name fits best, else the first number
function dailyValue(o, prefer) {
  const flat = [];
  const walk = (x, depth) => { for (const [k, v] of Object.entries(x || {})) { if (k === 'date') continue; const n = numOf(v); if (n !== null) flat.push([k, n]); else if (v && typeof v === 'object' && depth < 2) walk(v, depth + 1); } };
  walk(o, 0);
  const hit = flat.find(([k]) => prefer.test(k)) || flat[0];
  return hit ? hit[1] : null;
}
const DAILY = [['rhr', 'daily-resting-heart-rate', /beats|bpm|heartrate/i], ['hrv', 'daily-heart-rate-variability', /rmssd|millisecond|variab/i], ['spo2', 'daily-oxygen-saturation', /average|percent/i], ['temp', 'daily-sleep-temperature-derivations', /relative|deviation|delta|variation/i]];
export function healthDays(old, add, today) {
  const cut = addDays(today, -120), out = {};
  for (const [d, v] of Object.entries(obj(old))) if (d >= cut) out[d] = v;
  for (const [d, v] of Object.entries(add)) if (d >= cut) out[d] = { ...(out[d] || {}), ...v };
  return out;
}
async function fitbitSync(db, uid, env, f, now) {
  const tok = await db.googleToken(uid);
  if (!tok) return { ok: false, fehler: 'Fitbit ist nicht verbunden – in Life OS unter Einstellungen „Mit Google verbinden“.' };
  const [prev] = await db.read(uid, ['cx.health']), old = obj(prev && prev.value);
  const t = await f('https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: form({ client_id: env.GOOGLE_CLIENT_ID, client_secret: env.GOOGLE_CLIENT_SECRET, refresh_token: tok.refresh_token, grant_type: 'refresh_token' }) });
  if (!t.ok) {
    if (old.status !== 'neu-verbinden') await replace(db, uid, 'cx.health', () => ({ ...old, status: 'neu-verbinden' }));
    return { ok: false, fehler: 'Die Google-Anmeldung ist abgelaufen – in Life OS unter Einstellungen „Mit Google neu verbinden“.' };
  }
  const access = await t.json();
  if (access.refresh_token && access.refresh_token !== tok.refresh_token) await db.putGoogleToken(uid, access.refresh_token, access.scope || tok.scopes || '');
  const H = { authorization: 'Bearer ' + access.access_token, accept: 'application/json' };
  const today = berlinDay(now), from = addDays(today, -13), days = {}, felder = {}, fehlt = [];
  const day = d => (days[d] = days[d] || {});
  const get = async (type, path, init) => {
    try {
      const r = await f(`${GH}/dataTypes/${type}/dataPoints${path}`, { ...init, headers: { ...H, ...(init && init.body ? { 'content-type': 'application/json' } : {}) } });
      if (!r.ok) { fehlt.push(`${type} (${r.status})`); return []; }
      const j = await r.json(), list = arr(j.dataPoints || j.rollupDataPoints);
      if (list[0]) felder[type] = Object.keys(obj(list[0][camel(type)] || list[0])).slice(0, 12);
      return list;
    } catch { fehlt.push(type); return []; }
  };
  for (const [k, type, prefer] of DAILY) for (const p of await get(type, '?pageSize=31')) {
    const o = obj(p[camel(type)]), d = ymd(o.date) || (o.interval && o.interval.startTime ? localOf(o.interval.startTime, o.interval.startUtcOffset).date : null), v = dailyValue(o, prefer);
    if (d && d >= from && v !== null) day(d)[k] = Math.round(v * 10) / 10;
  }
  const since = encodeURIComponent(`"${from}"`);
  for (const p of await get('sleep', `:reconcile?pageSize=25&filter=${encodeURIComponent('sleep.interval.civil_end_time >= ')}${since}`)) {
    const sl = obj(p.sleep), iv = obj(sl.interval);
    if (!iv.startTime || !iv.endTime || (sl.metadata && sl.metadata.mainSleep === false)) continue;
    const st = localOf(iv.startTime, iv.startUtcOffset), en = localOf(iv.endTime, iv.endUtcOffset), sum = obj(sl.summary);
    const stage = n => { const x = arr(sum.stagesSummary).find(q => q && q.type === n); return x ? numOf(x.minutes) : null; };
    const v = { bed: st.hm, wake: en.hm, asleep: numOf(sum.minutesAsleep), awake: numOf(sum.minutesAwake), deep: stage('DEEP'), rem: stage('REM'), light: stage('LIGHT') };
    for (const [k, x] of Object.entries(v)) if (x === null) delete v[k];
    if (en.date >= from) day(en.date).sleep = v;
  }
  const range = { range: { start: { date: { year: +from.slice(0, 4), month: +from.slice(5, 7), day: +from.slice(8, 10) }, time: { hours: 0 } }, end: { date: { year: +addDays(today, 1).slice(0, 4), month: +addDays(today, 1).slice(5, 7), day: +addDays(today, 1).slice(8, 10) }, time: { hours: 0 } } }, windowSizeDays: 1 };
  for (const [k, type] of [['steps', 'steps'], ['azm', 'active-zone-minutes']]) for (const p of await get(type, ':dailyRollUp', { method: 'POST', body: JSON.stringify(range) })) {
    const d = ymd(obj(p.civilStartTime).date), v = dailyValue(obj(p[camel(type)]), /sum|count|total/i);
    if (d && v !== null) day(d)[k] = Math.round(v);
  }
  const workouts = [];
  for (const p of await get('exercise', `:reconcile?pageSize=25&filter=${encodeURIComponent('exercise.interval.civil_end_time >= ')}${since}`)) {
    const e = obj(p.exercise), iv = obj(e.interval), m = obj(e.metricsSummary);
    if (!iv.startTime) continue;
    const st = localOf(iv.startTime, iv.startUtcOffset), dur = parseInt(e.activeDuration, 10) || (Date.parse(iv.endTime) - Date.parse(iv.startTime)) / 1000;
    const w = { id: String(p.name || p.dataPointId || iv.startTime).split('/').pop(), type: e.exerciseType || 'WORKOUT', date: st.date, start: st.hm, min: Math.round(dur / 60) };
    const km = numOf(m.distanceMillimeters), hr = numOf(m.averageHeartRateBeatsPerMinute), kcal = numOf(m.caloriesKcal);
    if (km) w.km = Math.round(km / 1e4) / 100;
    if (hr) w.hr = Math.round(hr);
    if (kcal) w.kcal = Math.round(kcal);
    workouts.push(w);
  }
  const keep = new Map(arr(old.workouts).filter(w => w && w.date >= addDays(today, -120)).map(w => [w.id, w]));
  for (const w of workouts) keep.set(w.id, w);
  const next = { status: 'ok', days: healthDays(old.days, days, today), workouts: [...keep.values()].sort((a, b) => (a.date < b.date ? 1 : -1)).slice(0, 120) };
  if (JSON.stringify({ ...old, at: undefined }) !== JSON.stringify({ ...next, at: undefined }) || !old.at) await replace(db, uid, 'cx.health', () => ({ at: now.toISOString(), ...next }));
  return { ok: true, tage: Object.keys(days).length, trainings: workouts.length, ...(fehlt.length ? { fehlt } : {}), felder };
}

async function runSync(db, who, env, f, now) {
  if (!who.scopes.includes('sync')) throw new ApiError(403, 'Dieser Schlüssel darf den Abgleich nicht starten (Recht „sync“).');
  const out = {};
  if (env.NOTION_TOKEN) {
    try {
      const snap = await notionSnapshot(env.NOTION_TOKEN, f, now);
      await replace(db, who.user_id, 'cx.inbox.notion', () => snap);
      out.notion = { ok: true, zeilen: Object.fromEntries(SOURCES.map(([k]) => [k, snap[k].length])) };
    } catch (e) { out.notion = { ok: false, fehler: e instanceof ApiError ? e.message : 'Notion: unerwarteter Fehler.' }; if (!(e instanceof ApiError)) console.error(e); }
  } else out.notion = { ok: false, fehler: 'NOTION_TOKEN ist in Supabase nicht gesetzt.' };
  if (env.GCAL_ICS_URL) {
    try {
      const events = await calendarEvents(env.GCAL_ICS_URL, f, now);
      const [old] = await db.read(who.user_id, ['cx.gcal']);
      if (!old || JSON.stringify(old.value && old.value.events) !== JSON.stringify(events)) await replace(db, who.user_id, 'cx.gcal', () => ({ at: now.toISOString(), events }));
      out.kalender = { ok: true, termine: events.length };
    } catch (e) { out.kalender = { ok: false, fehler: e instanceof ApiError ? e.message : 'Kalender: unerwarteter Fehler.' }; if (!(e instanceof ApiError)) console.error(e); }
  } else out.kalender = { ok: false, fehler: 'GCAL_ICS_URL ist in Supabase nicht gesetzt.' };
  if (env.GOOGLE_CLIENT_ID) {
    try { out.fitbit = await fitbitSync(db, who.user_id, env, f, now); } catch (e) { console.error(e); out.fitbit = { ok: false, fehler: 'Fitbit: unerwarteter Fehler.' }; }
  } else out.fitbit = { ok: false, fehler: 'GOOGLE_CLIENT_ID ist in Supabase nicht gesetzt.' };
  return out;
}

// ---- the handler ----
export function createHandler({ db, now = () => new Date(), env = {}, fetch: f = (...a) => fetch(...a) }) {
  return async function handle(req) {
    if (req.method === 'OPTIONS') return reply(204, null);
    const url = new URL(req.url);
    const path = url.pathname.replace(/^.*?\/lifeos(?=\/|$)/, '').replace(/\/+$/, '') || '/';
    const seg = path.split('/').filter(Boolean);
    const isMcp = seg[0] === 'mcp';
    if (seg[0] === 'google') { try { return await google(req, url, seg, { db, env, f, now: now() }); } catch (e) { console.error(e); return fail(500, 'Serverfehler.'); } }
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
      if (seg[0] === 'sync' && req.method === 'POST') return reply(200, await runSync(db, who, env, f, t));
      if (seg[0] !== 'v1') return fail(404, 'Unbekannter Pfad. Start: GET /v1');
      const [, area, extra] = seg;
      if (req.method === 'GET' && !area) return reply(200, { bereiche: AREAS.map(([id, name]) => ({ id, name, lesen: canRead(who.scopes, id), ...(WRITE[id] ? { schreiben: canWrite(who.scopes, id) } : {}) })) });
      if (req.method === 'GET' && area === 'heute') return reply(200, await today(db, who.user_id, who.scopes, t));
      if (req.method === 'GET' && area === 'suche') return reply(200, await search(db, who.user_id, who.scopes, url.searchParams.get('q')));
      if (req.method === 'POST' && area === 'aufgaben' && !extra) return reply(201, { angelegt: await addTask(db, who.user_id, who.scopes, obj(body), t) });
      if (req.method === 'POST' && area === 'notizen' && !extra) return reply(201, { angelegt: await addNote(db, who.user_id, who.scopes, obj(body), t) });
      if (req.method === 'POST' && area === 'vault' && !extra) return reply(200, await putVault(db, who.user_id, who.scopes, obj(body), t));
      if (req.method === 'POST' && area === 'training' && extra === 'plan') return reply(200, await setTraining(db, who.user_id, who.scopes, obj(body)));
      if (req.method === 'POST' && area === 'ernaehrung' && extra === 'plan') return reply(200, await setFood(db, who.user_id, who.scopes, obj(body)));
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
    const text = await r.text();
    return text ? JSON.parse(text) : null;
  };
  const rpc = (fn, args) => rest('rpc/' + fn, { method: 'POST', body: JSON.stringify(args) });
  return {
    auth: (hash, method, path) => rpc('api_auth', { key_hash: hash, req_method: method, req_path: path }),
    read: (uid, keys) => rest(`kv?select=key,value,rev&deleted=is.false&user_id=eq.${encodeURIComponent(uid)}&key=in.(${keys.map(k => encodeURIComponent(`"${k}"`)).join(',')})`),
    put: (uid, k, val, base) => rpc('kv_api_put', { uid, k, val, base }),
    // the app's signed-in person, from their Supabase session
    async userFromJwt(jwt) {
      const r = await fetch(base.replace(/\/$/, '') + '/auth/v1/user', { headers: { apikey: serviceKey, authorization: 'Bearer ' + jwt } });
      return r.ok ? (await r.json()).id || null : null;
    },
    googleToken: async uid => (await rest(`google_tokens?select=refresh_token,scopes&user_id=eq.${encodeURIComponent(uid)}`) || [])[0] || null,
    putGoogleToken: (uid, rt, scopes) => rest('google_tokens?on_conflict=user_id', { method: 'POST', headers: { prefer: 'resolution=merge-duplicates,return=minimal' }, body: JSON.stringify({ user_id: uid, refresh_token: rt, scopes, updated_at: new Date().toISOString() }) }),
  };
}

if (typeof Deno !== 'undefined') {
  const env = n => Deno.env.get(n) || '';
  Deno.serve(createHandler({ db: pgDb(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY') || env('SUPABASE_SECRET_KEY')), env: { NOTION_TOKEN: env('NOTION_TOKEN'), GCAL_ICS_URL: env('GCAL_ICS_URL'), GOOGLE_CLIENT_ID: env('GOOGLE_CLIENT_ID'), GOOGLE_CLIENT_SECRET: env('GOOGLE_CLIENT_SECRET'), SUPABASE_URL: env('SUPABASE_URL'), APP_URL: env('APP_URL') } }));
}
