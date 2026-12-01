// What the server holds for the app to take over by itself:
// - the Notion snapshot (cx.inbox.notion, fetched by the server function's /sync), turned into a
//   Life-OS-Import with the same code as the generator; only its Notion part is applied;
// - the Obsidian vault (cx.inbox.vault, sent by the PC script tools/vault-sync), applied like a
//   vault import; notes deleted in Obsidian go unless they were changed in the app.
// The fingerprint of what was applied is kept in cx.inbox.done / cx.inbox.vaultdone, which sync too,
// so the device that applies first spares the others the work. The app's own entries stay.
import { fromNotion } from '../../core/notionmap.js';
import { planImport, applyImport } from './lifeimport.js';
import { planVault, applyVault } from './vault.js';
import * as db from './db.js';

const KINDS = ['accounts', 'balances', 'transactions', 'projects', 'log', 'pillars'];
const validNotion = s => s && typeof s === 'object' && typeof s.at === 'string' && typeof s.hash === 'string' && KINDS.every(k => Array.isArray(s[k]));
const validVault = s => s && typeof s === 'object' && typeof s.at === 'string' && typeof s.hash === 'string' && Array.isArray(s.notes);

// Only the stand moves on: the source was checked, nothing changed.
function touch(ctx, src, at) {
  const all = db.getRaw(ctx, 'sources', {}) || {};
  if (all[src] && all[src].at !== at) db.setRaw(ctx, 'sources', { ...all, [src]: { ...all[src], at } });
}

async function notion(ctx) {
  const snap = ctx.store.get('cx.inbox.notion');
  if (!validNotion(snap)) return null;
  if (ctx.store.get('cx.inbox.done') === snap.hash) { touch(ctx, 'notion', snap.at); return null; }
  const { notion: n, skipped } = fromNotion(snap);
  const file = { app: 'life-os-import', v: 1, created: snap.at, sources: { notion: { name: 'Notion', at: snap.at } }, notion: n, skipped };
  const r = await applyImport(ctx, planImport(ctx, file, 'Notion (automatisch)'), null);
  ctx.store.set('cx.inbox.done', snap.hash);
  return r;
}

async function vault(ctx) {
  const v = ctx.store.get('cx.inbox.vault');
  if (!validVault(v)) return null;
  if (ctx.store.get('cx.inbox.vaultdone') === v.hash) { touch(ctx, 'obsidian', v.at); return null; }
  const md = v.notes.filter(x => x && typeof x.path === 'string' && typeof x.text === 'string').map(x => ({ path: x.path, text: x.text }));
  const plan = planVault({ name: v.name || 'Obsidian', md, atts: [], skipped: [] }, ctx, 'Obsidian (automatisch)');
  const r = await applyVault(ctx, plan, null, { record: false, prune: true });
  const all = db.getRaw(ctx, 'sources', {}) || {};
  db.setRaw(ctx, 'sources', { ...all, obsidian: { name: `Obsidian · ${v.name || 'Vault'}`, at: v.at, notes: md.length } });
  ctx.store.set('cx.inbox.vaultdone', v.hash);
  return r;
}

// Returns what was applied ({ notion, vault }) or null when there was nothing new.
export async function applyInbox(ctx) {
  if (db.isDemo(ctx)) return null;
  const n = await notion(ctx), o = await vault(ctx);
  return n || o ? { notion: n ? n.notion : 0, vault: o } : null;
}

// What the server brings by itself, with the stand of each (null: not set up). Import and
// Einstellungen use it to say "automatisch" instead of asking for a file.
export function autoSources(ctx) {
  const at = v => (v && typeof v === 'object' && typeof v.at === 'string' ? v.at : null);
  if (db.isDemo(ctx)) return { notion: null, obsidian: null, gcal: null };
  return { notion: at(ctx.store.get('cx.inbox.notion')), obsidian: at(ctx.store.get('cx.inbox.vault')), gcal: at(ctx.store.get('cx.gcal')) };
}
