// What the server fetched by itself: the Notion snapshot (cx.inbox.notion, written by the server
// function's /sync) is turned into a Life-OS-Import with the same code as the generator and
// applied like a file from the Import page – only its Notion part, so the app's own entries and
// the Obsidian notes stay. The fingerprint of the applied rows is kept in cx.inbox.done, which
// syncs too, so the device that applies first spares the others the work.
import { fromNotion } from '../../core/notionmap.js';
import { planImport, applyImport } from './lifeimport.js';
import * as db from './db.js';

const KINDS = ['accounts', 'balances', 'transactions', 'projects', 'log', 'pillars'];
const valid = s => s && typeof s === 'object' && typeof s.at === 'string' && typeof s.hash === 'string' && KINDS.every(k => Array.isArray(s[k]));

// Returns the import result when something was applied, otherwise null.
export async function applyInbox(ctx) {
  if (db.isDemo(ctx)) return null;
  const snap = ctx.store.get('cx.inbox.notion');
  if (!valid(snap)) return null;
  if (ctx.store.get('cx.inbox.done') === snap.hash) {
    // Notion unchanged: only the stand moves on
    const src = db.getRaw(ctx, 'sources', {}) || {};
    if (src.notion && src.notion.at !== snap.at) db.setRaw(ctx, 'sources', { ...src, notion: { ...src.notion, at: snap.at } });
    return null;
  }
  const { notion, skipped } = fromNotion(snap);
  const file = { app: 'life-os-import', v: 1, created: snap.at, sources: { notion: { name: 'Notion', at: snap.at } }, notion, skipped };
  const r = await applyImport(ctx, planImport(ctx, file, 'Notion (automatisch)'), null);
  ctx.store.set('cx.inbox.done', snap.hash);
  return r;
}
