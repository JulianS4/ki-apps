#!/usr/bin/env node
// Life OS · Obsidian-Abgleich vom PC: liest den Vault und schickt ihn an Life OS, wenn sich etwas
// geändert hat. Die App übernimmt die Notizen beim nächsten Abgleich von selbst.
//
//   node tools/vault-sync/sync.mjs --setup     einrichten (Adresse, Schlüssel, Vault, Zeitplan)
//   node tools/vault-sync/sync.mjs             einmal abgleichen (so ruft ihn der Zeitplan auf)
//   node tools/vault-sync/sync.mjs --remove    Zeitplan entfernen
//
// Die Einstellungen (mit dem Schlüssel, der nur „Obsidian-Vault hochladen“ darf) liegen nur auf
// diesem PC: %APPDATA%\LifeOS\vault-sync.json. Protokoll daneben in vault-sync.log.
import { readFileSync, writeFileSync, mkdirSync, existsSync, appendFileSync } from 'node:fs';
import { join, basename } from 'node:path';
import { homedir } from 'node:os';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { readVault } from '../life-os-import/build.mjs';

const DIR = join(process.env.APPDATA || join(homedir(), '.config'), 'LifeOS');
const CONF = join(DIR, 'vault-sync.json'), LOG = join(DIR, 'vault-sync.log');
const TASK = 'Life OS Vault-Abgleich';

export function normalUrl(u) {
  const base = String(u || '').trim().replace(/\/rest\/v1\/?$/, '').replace(/\/functions\/v1.*$/, '').replace(/\/+$/, '');
  if (!/^https:\/\/[a-z0-9-]+\.supabase\.co$/.test(base)) throw new Error('Projekt-Adresse wie https://….supabase.co angeben (mit https).');
  return base + '/functions/v1/lifeos/v1/vault';
}
export const vaultHash = notes => createHash('sha256').update(JSON.stringify(notes)).digest('hex');

// One run. Returns { sent, hash, notes }; throws with the server's message when it refuses.
export async function syncOnce(cfg, { fetch: f = fetch } = {}) {
  const { notes } = readVault(cfg.vault, cfg.exclude || []);
  const list = notes.map(n => ({ path: n.path, text: n.text })).sort((a, b) => (a.path < b.path ? -1 : 1));
  const hash = vaultHash(list);
  if (hash === cfg.lastHash) return { sent: false, hash, notes: list.length };
  const r = await f(normalUrl(cfg.url), { method: 'POST', headers: { authorization: 'Bearer ' + cfg.key, 'content-type': 'application/json' }, body: JSON.stringify({ name: cfg.name || basename(cfg.vault), hash, notes: list }) });
  let body = {};
  try { body = await r.json(); } catch { /* no JSON */ }
  if (!r.ok) throw new Error(`${r.status}: ${body.fehler || 'Server antwortet nicht'}`);
  return { sent: true, hash, notes: list.length };
}

// ---- command line ----
const log = line => {
  mkdirSync(DIR, { recursive: true });
  const stamp = new Date().toLocaleString('de-DE');
  appendFileSync(LOG, `${stamp}  ${line}\n`);
  try { const all = readFileSync(LOG, 'utf8').split('\n'); if (all.length > 400) writeFileSync(LOG, all.slice(-300).join('\n')); } catch { /* ignore */ }
};
const readConf = () => JSON.parse(readFileSync(CONF, 'utf8'));
const saveConf = c => { mkdirSync(DIR, { recursive: true }); writeFileSync(CONF, JSON.stringify(c, null, 2)); };

async function ask(rl, q, def = '') {
  const a = (await rl.question(def ? `${q} [${def}]: ` : `${q}: `)).trim();
  return a || def;
}

async function setup() {
  const { createInterface } = await import('node:readline/promises');
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const old = existsSync(CONF) ? readConf() : {};
  console.log('Life OS · Obsidian-Abgleich einrichten\n');
  console.log('Den Schlüssel erzeugst du in Life OS unter Einstellungen → API-Schlüssel, nur mit „Obsidian-Vault hochladen“.\n');
  const url = await ask(rl, 'Projekt-Adresse (https://….supabase.co)', old.url);
  normalUrl(url);
  const key = await ask(rl, 'API-Schlüssel (lo_…)', old.key ? '(bisheriger)' : '');
  const guess = join(homedir(), 'Documents', 'Second Brain');
  const vault = await ask(rl, 'Ordner des Vaults', old.vault || (existsSync(guess) ? guess : ''));
  if (!existsSync(vault)) throw new Error(`Ordner nicht gefunden: ${vault}`);
  const exclude = (await ask(rl, 'Ordner, die privat bleiben (mit Komma trennen)', (old.exclude || ['14 Menschen']).join(', '))).split(',').map(s => s.trim()).filter(Boolean);
  const cfg = { url, key: key === '(bisheriger)' ? old.key : key, vault, name: basename(vault), exclude };
  if (!/^lo_[A-Za-z0-9]+$/.test(cfg.key || '')) throw new Error('Der Schlüssel beginnt mit lo_.');
  console.log('\nTeste …');
  const r = await syncOnce(cfg);
  saveConf({ ...cfg, lastHash: r.hash });
  console.log(`Geschickt: ${r.notes} Notizen. Die App übernimmt sie beim nächsten Abgleich.\n`);
  const plan = (await ask(rl, 'Alle 15 Minuten automatisch abgleichen? (j/n)', 'j')).toLowerCase().startsWith('j');
  rl.close();
  if (plan) schedule();
}

function schedule() {
  if (process.platform !== 'win32') { console.log('Zeitplan: nur unter Windows eingerichtet – sonst per cron alle 15 Minuten aufrufen.'); return; }
  const script = fileURLToPath(import.meta.url);
  // conhost --headless: no window pops up every 15 minutes
  const run = `conhost.exe --headless "${process.execPath}" "${script}"`;
  execFileSync('schtasks', ['/Create', '/F', '/SC', 'MINUTE', '/MO', '15', '/TN', TASK, '/TR', run], { stdio: 'inherit' });
  console.log(`Zeitplan „${TASK}“ eingerichtet. Entfernen: node "${script}" --remove`);
}

async function main() {
  const arg = process.argv[2];
  if (arg === '--setup') return setup();
  if (arg === '--remove') { execFileSync('schtasks', ['/Delete', '/F', '/TN', TASK], { stdio: 'inherit' }); return; }
  if (!existsSync(CONF)) { console.error('Noch nicht eingerichtet: node tools/vault-sync/sync.mjs --setup'); process.exit(1); }
  const cfg = readConf();
  try {
    const r = await syncOnce(cfg);
    if (r.sent) { saveConf({ ...cfg, lastHash: r.hash }); log(`geschickt: ${r.notes} Notizen`); }
  } catch (e) { log(`Fehler: ${e.message}`); process.exitCode = 1; }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main().catch(e => { console.error(e.message); process.exit(1); });
