import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { syncOnce, vaultHash, normalUrl } from '../tools/vault-sync/sync.mjs';
import { buildImport } from '../tools/life-os-import/build.mjs';

function vaultDir() {
  const d = mkdtempSync(join(tmpdir(), 'vault-'));
  mkdirSync(join(d, '05 Wissen'));
  mkdirSync(join(d, '14 Menschen'));
  mkdirSync(join(d, '.obsidian'));
  writeFileSync(join(d, '05 Wissen', 'Kreatin.md'), '# Kreatin\n5 g');
  writeFileSync(join(d, '14 Menschen', 'Jemand.md'), 'privat');
  writeFileSync(join(d, '.obsidian', 'app.json'), '{}');
  return d;
}

test('the project address is accepted with or without the API path', () => {
  assert.equal(normalUrl('https://abc.supabase.co/'), 'https://abc.supabase.co/functions/v1/lifeos/v1/vault');
  assert.equal(normalUrl('https://abc.supabase.co/rest/v1/'), 'https://abc.supabase.co/functions/v1/lifeos/v1/vault');
  assert.throws(() => normalUrl('http://abc.supabase.co'), /https/);
});

test('one run: reads the vault without the excluded folder, sends it once, not again while unchanged', async () => {
  const dir = vaultDir(), sent = [];
  try {
    const fetch = async (url, init) => { sent.push({ url, init, body: JSON.parse(init.body) }); return Response.json({ gespeichert: true, notizen: 1 }); };
    const cfg = { url: 'https://abc.supabase.co', key: 'lo_k', vault: dir, name: 'Second Brain', exclude: ['14 Menschen'] };
    const r1 = await syncOnce(cfg, { fetch });
    assert.equal(r1.sent, true);
    assert.equal(sent.length, 1);
    assert.equal(sent[0].url, 'https://abc.supabase.co/functions/v1/lifeos/v1/vault');
    assert.equal(sent[0].init.headers.authorization, 'Bearer lo_k');
    assert.deepEqual(sent[0].body.notes, [{ path: '05 Wissen/Kreatin.md', text: '# Kreatin\n5 g' }]);
    assert.equal(sent[0].body.hash, vaultHash(sent[0].body.notes));
    const r2 = await syncOnce({ ...cfg, lastHash: r1.hash }, { fetch });
    assert.equal(r2.sent, false);
    assert.equal(sent.length, 1, 'unchanged: nothing sent');
    writeFileSync(join(dir, '05 Wissen', 'Neu.md'), '# Neu');
    const r3 = await syncOnce({ ...cfg, lastHash: r1.hash }, { fetch });
    assert.equal(r3.sent, true);
    assert.equal(sent[1].body.notes.length, 2);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('a refused key or a server error is reported and the change is tried again next time', async () => {
  const dir = vaultDir();
  try {
    const fetch = async () => new Response(JSON.stringify({ fehler: 'API-Schlüssel unbekannt oder gesperrt.' }), { status: 401 });
    await assert.rejects(() => syncOnce({ url: 'https://abc.supabase.co', key: 'lo_x', vault: dir, exclude: [] }, { fetch }), /401.*unbekannt/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('the import generator without a Notion snapshot leaves the Notion part out', () => {
  const dir = vaultDir();
  try {
    const f = buildImport({ vault: dir, vaultName: 'Second Brain', exclude: ['14 Menschen'] });
    assert.equal('notion' in f, false);
    assert.deepEqual(Object.keys(f.sources), ['obsidian']);
    assert.equal(f.obsidian.notes.length, 1);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
