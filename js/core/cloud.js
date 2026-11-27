// The connection to the Life OS server (Supabase): project address and public key entered in
// Einstellungen and kept on this device only, sign-in with e-mail and password, and the sync
// runs. The Supabase library is loaded only once a server is set up.
import { createSync } from './sync.js';

const SDK = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/+esm';
const AUTH_KEY = 'lifeos-cloud-auth'; // outside the "ki." keys, so a backup never carries the session

export const validConn = ({ url, key } = {}) => /^https:\/\/[a-z0-9-]+\.supabase\.co\/?$/.test(String(url || '').trim())
  && /^(eyJ[\w-]+\.[\w-]+\.[\w-]+|sb_publishable_[\w-]{10,})$/.test(String(key || '').trim());

// The server's kv table as the sync sees it.
export function supaRemote(sb) {
  return {
    page: 500,
    async pull(since) {
      const { data, error } = await sb.from('kv').select('key,value,deleted,rev,updated_at').gt('rev', since).order('rev').limit(500);
      if (error) throw new Error(error.message);
      return data || [];
    },
    async push(rows) {
      const { data, error } = await sb.rpc('kv_push', { rows });
      if (error) throw new Error(error.message);
      return data || [];
    },
  };
}

const say = e => {
  const m = String((e && e.message) || e || '');
  if (/invalid login credentials/i.test(m)) return 'E-Mail oder Passwort stimmt nicht.';
  if (/failed to fetch|network|load failed/i.test(m)) return 'Server nicht erreichbar – bist du online?';
  if (/relation .*kv.* does not exist|kv_push/i.test(m)) return 'Die Datenbank ist noch nicht eingerichtet – SQL aus supabase/migrations/001_kv.sql im Supabase-SQL-Editor ausführen.';
  return m || 'Unbekannter Fehler';
};

export function createCloud({ raw, onChange = () => {}, reloadAll = () => {}, load = () => import(SDK) }) {
  const st = { phase: 'off', email: '', busy: false, msg: '' };
  let sb = null, sync = null;
  const changed = () => onChange();

  async function client() {
    if (sb) return sb;
    const c = raw.get('cloud.conn');
    const { createClient } = await load();
    sb = createClient(c.url.trim().replace(/\/$/, ''), c.key.trim(), { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false, storageKey: AUTH_KEY } });
    sync = createSync({ store: raw, remote: supaRemote(sb) });
    return sb;
  }

  async function syncNow() {
    if (st.phase !== 'on' || !sync) return;
    st.busy = true; changed();
    try {
      const r = await sync.run();
      st.msg = '';
      if (r.changed.length) reloadAll();
    } catch (e) { st.msg = 'Abgleich fehlgeschlagen: ' + say(e); }
    st.busy = false; changed();
  }

  async function signedIn(session) {
    st.phase = 'on'; st.email = session.user.email || ''; st.msg = '';
    if (raw.get('sync.rev') == null) sync.start();
    await syncNow();
  }

  async function boot() {
    if (!raw.get('cloud.conn')) { st.phase = 'off'; changed(); return; }
    try {
      const { data } = await (await client()).auth.getSession();
      if (data && data.session) await signedIn(data.session);
      else { st.phase = 'login'; changed(); }
    } catch (e) { st.phase = 'error'; st.msg = say(e); changed(); }
  }

  return {
    state: () => ({ ...st, last: raw.get('sync.last'), pending: sync ? sync.pending().length : 0, conn: raw.get('cloud.conn') }),
    boot,
    syncNow,
    async connect(url, key) {
      if (!validConn({ url, key })) { st.msg = 'Bitte die Projekt-URL (https://….supabase.co) und den öffentlichen anon- bzw. publishable-Schlüssel eintragen – nie den service_role-Schlüssel.'; changed(); return false; }
      raw.set('cloud.conn', { url: url.trim(), key: key.trim() });
      sb = null; sync = null;
      await boot();
      return true;
    },
    async signIn(email, password) {
      if (!email || !password) { st.msg = 'E-Mail und Passwort eingeben.'; changed(); return; }
      st.busy = true; st.msg = ''; changed();
      try {
        const { data, error } = await (await client()).auth.signInWithPassword({ email: email.trim(), password });
        if (error) throw error;
        st.busy = false;
        await signedIn(data.session);
      } catch (e) { st.busy = false; st.msg = say(e); changed(); }
    },
    async signOut() {
      try { if (sb) await sb.auth.signOut(); } catch (e) { /* offline: the local session goes anyway */ }
      st.phase = raw.get('cloud.conn') ? 'login' : 'off'; st.email = ''; st.msg = ''; changed();
    },
    // Remove the server from this device; the data stays here.
    async forget() {
      try { if (sb) await sb.auth.signOut(); } catch (e) { /* ignore */ }
      if (sync) sync.reset();
      for (const k of raw.keys()) if (k.startsWith('sync.')) raw.remove(k);
      raw.remove('cloud.conn');
      sb = null; sync = null;
      st.phase = 'off'; st.email = ''; st.msg = ''; changed();
    },
  };
}
