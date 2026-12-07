// The sync between this device and the Life OS server. The app keeps working on its local
// store; every change to an area's data is noted, pushed when online, and what other devices
// changed is pulled and merged entry by entry (js/core/merge.js). The server keeps one row per
// key with a revision; a push only lands on the revision it was based on, so nothing is
// overwritten unseen (see supabase/migrations/001_kv.sql).
import { merge } from './merge.js';

// Area data travels; device settings, examples, connections and the sync state stay here.
const SYNC = /^(cx\.(?!demo$)[\w.]+|train\.\w+|food\.\w+|rec\.\w+|rout\.\w+|focus\.days|body\.(weight|log|quarter))$/;
export const syncable = key => SYNC.test(key);

const meta = (raw, k, d) => { const v = raw.get('sync.' + k, d); return v == null ? d : v; };
function note(raw, key, now) {
  if (!syncable(key)) return;
  const d = meta(raw, 'dirty', {});
  d[key] = now();
  raw.set('sync.dirty', d);
}

// The store the app uses: every write to area data is noted for the next sync.
export function track(raw, now = () => Date.now(), onChange = () => {}) {
  return {
    ...raw,
    set(key, value) { const ok = raw.set(key, value); if (ok && syncable(key)) { note(raw, key, now); onChange(key); } return ok; },
    remove(key) { raw.remove(key); if (syncable(key)) { note(raw, key, now); onChange(key); } },
  };
}

export function createSync({ store: raw, remote, now = () => Date.now() }) {
  let busy = null;
  // undefined = not there (store.get turns an undefined fallback into null)
  const NONE = {}, val = k => { const v = raw.get(k, NONE); return v === NONE ? undefined : v; };
  const base = k => val('sync.b.' + k);
  const setBase = (k, v) => (v === undefined ? raw.remove('sync.b.' + k) : raw.set('sync.b.' + k, v));
  const put = (k, v) => (v === undefined ? raw.remove(k) : raw.set(k, v));

  function apply(row, changed) {
    const k = row.key;
    if (!syncable(k)) return;
    const krev = meta(raw, 'krev', {}), dirty = meta(raw, 'dirty', {});
    if (krev[k] === row.rev) return;
    const rv = row.deleted ? undefined : row.value;
    if (!(k in dirty)) put(k, rv);
    else put(k, merge(base(k), val(k), rv, dirty[k] > Date.parse(row.updated_at) ? 'local' : 'remote'));
    setBase(k, rv);
    krev[k] = row.rev;
    raw.set('sync.krev', krev);
    changed.push(k);
  }

  async function pull() {
    let since = meta(raw, 'rev', 0);
    const changed = [];
    for (;;) {
      const rows = await remote.pull(since);
      for (const row of rows) { apply(row, changed); since = Math.max(since, row.rev); }
      raw.set('sync.rev', since);
      if (rows.length < (remote.page || 1000)) return changed;
    }
  }

  // Returns true when a key met a newer server row and needs another pull first.
  async function push() {
    const stamp = meta(raw, 'dirty', {}), keys = Object.keys(stamp);
    if (!keys.length) return false;
    const krev = meta(raw, 'krev', {});
    const rows = keys.map(k => { const v = val(k); return { key: k, value: v === undefined ? null : v, deleted: v === undefined, base: krev[k] || 0 }; });
    const res = await remote.push(rows);
    const dirty = meta(raw, 'dirty', {});
    let conflict = false;
    for (const r of res || []) {
      if (r.conflict) { conflict = true; continue; }
      const row = rows.find(x => x.key === r.key);
      if (!row) continue;
      krev[r.key] = r.rev;
      setBase(r.key, row.deleted ? undefined : row.value);
      if (dirty[r.key] === stamp[r.key]) delete dirty[r.key];
    }
    raw.set('sync.krev', krev);
    raw.set('sync.dirty', dirty);
    return conflict;
  }

  async function once() {
    try {
      const changed = await pull();
      for (let i = 0; i < 3 && await push(); i++) changed.push(...await pull());
      raw.set('sync.last', new Date(now()).toISOString());
      raw.remove('sync.error');
      return { changed: [...new Set(changed)] };
    } catch (e) {
      raw.set('sync.error', String((e && e.message) || e));
      throw e;
    }
  }

  return {
    run() { if (!busy) busy = once().finally(() => { busy = null; }); return busy; },
    pending: () => Object.keys(meta(raw, 'dirty', {})),
    // First connection of this device: everything it holds goes up, older than any server row.
    start() {
      for (const k of raw.keys()) if (k.startsWith('sync.')) raw.remove(k);
      const dirty = {};
      for (const k of raw.keys()) if (syncable(k)) dirty[k] = 0;
      raw.set('sync.dirty', dirty);
    },
    // Leaving the server: the data stays on the device, the sync state goes.
    reset() { for (const k of raw.keys()) if (k.startsWith('sync.')) raw.remove(k); },
  };
}
