// API keys for other tools (Claude, Kurzbefehle, Skripte). A key is made here, shown once and
// stored on the server only as its SHA-256 hash (see supabase/migrations/002_api.sql and the
// server function supabase/functions/lifeos/index.ts, which hashes the same way).

// The areas a key can read; the same ids as the server function.
export const KEY_AREAS = [['aufgaben', 'Aufgaben & Projekte'], ['kalender', 'Kalender & Routinen'], ['ziele', 'Ziele & Rückblicke'], ['finanzen', 'Finanzen'],
  ['arbeit', 'Arbeit & Lernen'], ['ernaehrung', 'Ernährung'], ['gesundheit', 'Gesundheit'], ['training', 'Training'], ['recovery', 'Recovery'], ['notizen', 'Wissen'], ['agenten', 'KI-Agents']];
export const KEY_WRITES = [['aufgaben:schreiben', 'Aufgaben anlegen'], ['notizen:schreiben', 'Notizen anlegen'], ['training:schreiben', 'Trainingsplan ändern'], ['ernaehrung:schreiben', 'Ernährungsplan ändern'], ['sync', 'Abgleich starten (für den Zeitplan)'], ['vault:schreiben', 'Obsidian-Vault hochladen (für den PC)']];

const ABC = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
export function makeKey() {
  const out = [];
  // rejection sampling keeps every character equally likely
  while (out.length < 40) {
    const buf = crypto.getRandomValues(new Uint8Array(64));
    for (const b of buf) if (b < 248 && out.length < 40) out.push(ABC[b % 62]);
  }
  return 'lo_' + out.join('');
}

export async function sha256hex(text) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
}
export const keyRecord = async (name, scopes, key) => ({ name, prefix: key.slice(0, 7), hash: await sha256hex(key), scopes });

const NAMES = Object.fromEntries(KEY_AREAS);
export function describeScopes(scopes = []) {
  const read = scopes.includes('*:lesen') ? 'liest alles' : scopes.filter(s => s.endsWith(':lesen')).map(s => NAMES[s.split(':')[0]]).filter(Boolean).join(', ');
  const write = KEY_WRITES.filter(([s]) => scopes.includes(s)).map(([, l]) => l);
  const parts = [read && !read.startsWith('liest') ? 'liest ' + read : read, write.length ? 'darf ' + write.join(', ') : ''].filter(Boolean);
  return parts.join(' · ') || 'keine Rechte';
}

export function apiUrls(projectUrl, key) {
  const base = String(projectUrl || '').trim().replace(/\/+$/, '') + '/functions/v1/lifeos';
  return { rest: base + '/v1', mcp: base + '/mcp/' + key };
}
