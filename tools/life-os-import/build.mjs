#!/usr/bin/env node
// Builds a Life-OS-Import file from a Notion snapshot (assembled by Claude through its
// Notion connection) and an Obsidian vault on disk. No data lives in this repository:
// the snapshot, the vault and the output file all stay outside of it.
//
//   node tools/life-os-import/build.mjs --snapshot <notion.json> --vault <dir> --name "Second Brain" \
//        --exclude "14 Menschen" --out <dir>
import { readdirSync, readFileSync, statSync, writeFileSync, mkdirSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { fromNotion, notionToMd } from '../../js/core/notionmap.js';

export { fromNotion, notionToMd };

// ---- Obsidian vault on disk ----
export function readVault(dir, exclude = []) {
  const notes = [], skipped = [], out = new Map();
  const walk = d => {
    for (const name of readdirSync(d).sort((a, b) => a.localeCompare(b))) {
      if (name.startsWith('.')) continue;
      const p = join(d, name), rel = relative(dir, p).split(sep).join('/');
      if (statSync(p).isDirectory()) {
        if (d === dir && exclude.includes(name)) { out.set(name, countMd(p)); continue; }
        walk(p);
      } else if (/\.md$/i.test(name)) notes.push({ path: rel, text: readFileSync(p, 'utf8').replace(/^﻿/, '') });
      else skipped.push({ path: rel, why: 'Anhang – Bilder und PDFs kommen über den Vault-ZIP-Import', n: 1 });
    }
  };
  const countMd = p => readdirSync(p).reduce((n, f) => { const q = join(p, f); return n + (statSync(q).isDirectory() ? countMd(q) : /\.md$/i.test(f) ? 1 : 0); }, 0);
  walk(dir);
  return { notes, skipped: [...[...out].map(([path, n]) => ({ path, why: /menschen|person/i.test(path) ? 'Notizen über Personen – bewusst ausgelassen' : 'bewusst ausgelassen', n })), ...skipped] };
}

// Without a snapshot the file has no Notion part, so an import leaves the Notion entries alone
// (they come from the server by themselves since Paket 3).
export function buildImport({ snapshot, vault, vaultName = 'Vault', exclude = [], now = new Date() }) {
  const { notion, skipped } = snapshot ? fromNotion(snapshot) : { notion: null, skipped: [] };
  const v = vault ? readVault(vault, exclude) : null;
  return {
    app: 'life-os-import', v: 1, created: now.toISOString(),
    sources: { ...(snapshot ? { notion: { name: 'Notion', at: snapshot.at || now.toISOString() } } : {}), ...(v ? { obsidian: { name: `Obsidian · ${vaultName}`, at: now.toISOString() } } : {}) },
    ...(notion ? { notion } : {}), skipped,
    ...(v ? { obsidian: { vault: vaultName, notes: v.notes, skipped: v.skipped } } : {}),
  };
}

// ---- command line ----
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const args = {}, a = process.argv.slice(2);
  for (let i = 0; i < a.length; i += 2) (args[a[i].replace(/^--/, '')] = args[a[i].replace(/^--/, '')] || []).push(a[i + 1]);
  const one = k => (args[k] || [])[0];
  if ((!one('snapshot') && !one('vault')) || !one('out')) { console.error('Aufruf: --out <ordner> [--snapshot <notion.json>] [--vault <ordner> --name <Vault-Name> --exclude <Ordner> …]'); process.exit(1); }
  const now = new Date(), file = buildImport({ snapshot: one('snapshot') ? JSON.parse(readFileSync(one('snapshot'), 'utf8')) : null, vault: one('vault'), vaultName: one('name') || 'Vault', exclude: args.exclude || [], now });
  mkdirSync(one('out'), { recursive: true });
  const day = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`, target = join(one('out'), `life-os-import-${day}.json`);
  writeFileSync(target, JSON.stringify(file));
  const n = file.notion, o = file.obsidian;
  const nLine = n ? `${n.accounts.length} Konten · ${n.tx.length} Buchungen · ${Object.keys(n.budgets).length} Budgetposten · ${n.projects.length} Projekte · ${n.log.length} Log · ${n.pillars.length} Check-ins · ${n.notes.length} Seiten` : 'nicht in der Datei (kommt automatisch vom Server)';
  console.log(`${target}\nNotion: ${nLine}\nObsidian: ${o ? o.notes.length : 0} Notizen · ausgelassen: ${o ? o.skipped.map(s => `${s.path} (${s.n})`).join(', ') : '-'}\nNicht übernommen: ${file.skipped.length}\nGröße: ${(JSON.stringify(file).length / 1024).toFixed(0)} KB`);
}
