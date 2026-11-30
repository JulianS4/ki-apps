import test from 'node:test';
import assert from 'node:assert/strict';
import { MUSCLES, weekLoad, muscleFigure } from '../js/areas/training/muscles.js';
import { figureParts, ellipsoidMesh, pickAt, tint, loadsOf, CAM } from '../js/areas/training/figure3d.js';
import { DEF } from '../js/areas/training/plan-default.js';

test('the 3D body: every muscle group is there, both sides mirrored', () => {
  const parts = figureParts();
  for (const [k] of MUSCLES) assert.ok(parts.some(p => p.m === k), k);
  for (const p of parts.filter(q => q.c[0] > 0.001)) {
    const twin = parts.find(q => q.id !== p.id && q.m === p.m && Math.abs(q.c[0] + p.c[0]) < 1e-9 && q.c[1] === p.c[1] && q.c[2] === p.c[2]);
    assert.ok(twin, `${p.id} has a mirrored twin`);
    assert.equal(twin.a, -p.a);
  }
  assert.ok(parts.some(p => p.m === null && p.id === 'head'));
});

test('the ellipsoid mesh: closed, unit radius, normals pointing out', () => {
  const m = ellipsoidMesh(12);
  assert.equal(m.pos.length, m.nrm.length);
  assert.equal(m.idx.length % 3, 0);
  for (let i = 0; i < m.pos.length; i += 3) {
    const r = Math.hypot(m.pos[i], m.pos[i + 1], m.pos[i + 2]);
    assert.ok(Math.abs(r - 1) < 1e-6);
    assert.ok(Math.abs(m.pos[i] - m.nrm[i]) < 1e-6);
  }
  assert.ok(Math.max(...m.idx) < m.pos.length / 3);
});

test('tapping picks the muscle under the finger: chest from the front, the back from behind', () => {
  const parts = figureParts(), chest = parts.find(p => p.m === 'chest' && p.c[0] > 0);
  const view = { yaw: 0, pitch: 0, w: 300, h: 600 };
  // project the chest centre roughly: tap slightly right of the middle at chest height
  const hit = pickAt(parts, view, 150 + 18, 600 * 0.5 - (chest.c[1] - 0.9) * 600 / (2 * CAM.dist * Math.tan(CAM.fov / 2)));
  assert.equal(hit && hit.m, 'chest');
  const back = pickAt(parts, { ...view, yaw: Math.PI }, 150 + 38, 600 * 0.5 - (1.24 - 0.9) * 600 / (2 * CAM.dist * Math.tan(CAM.fov / 2)));
  assert.ok(back && ['lats', 'traps', 'lowerback'].includes(back.m), back && back.m);
  assert.equal(pickAt(parts, view, 5, 5), null, 'beside the body: nothing');
});

test('colour: untrained groups stay dark, trained ones move towards the accent', () => {
  const ac = [200, 255, 0];
  const off = tint(0, ac), half = tint(0.5, ac), full = tint(1, ac);
  assert.ok(off.every(c => c < 0.25));
  assert.ok(full[1] > half[1] && half[1] > off[1]);
  assert.ok(Math.abs(full[0] - 200 / 255) < 0.05);
});

test('the page carries the loads for the 3D figure and keeps the drawn figure as fallback', () => {
  const w = weekLoad(DEF, { 's_2026-11-23_mo': { day: 'mo', date: '2026-11-23', sets: { pistol: [{ ok: true }] } } }, '2026-11-23');
  const html = muscleFigure(w);
  assert.match(html, /class="mfig" data-w="[^"]+"/);
  const raw = html.match(/data-w="([^"]+)"/)[1].replace(/&quot;/g, '"');
  const l = loadsOf(JSON.parse(raw));
  assert.equal(l.quads.done, 1);
  assert.ok(l.quads.load > 0);
  assert.match(html, /class="mface front"/);
});

import { bodySdf, bodyMesh, regionAt } from '../js/areas/training/figure3d.js';

test('the body is one smooth surface: inside and outside, human height, symmetric', () => {
  assert.ok(bodySdf([0, 1.2, 0]) < 0, 'inside the chest');
  assert.ok(bodySdf([0.5, 1.0, 0]) > 0, 'beside the body');
  assert.ok(bodySdf([0, 1.66, 0]) < 0, 'inside the head');
  assert.ok(bodySdf([0.09, 0.4, 0]) < 0, 'inside the shin');
  assert.ok(bodySdf([0, 0.45, 0]) > 0, 'between the legs');
  const m = bodyMesh();
  const n = m.pos.length / 3;
  assert.ok(n > 5000 && n < 250000, `${n} points`);
  assert.equal(m.nrm.length, m.pos.length);
  assert.equal(m.reg.length, n);
  assert.ok(Math.max(...m.idx) < n);
  let lo = Infinity, hi = -Infinity, xl = Infinity, xr = -Infinity;
  for (let i = 0; i < m.pos.length; i += 3) { lo = Math.min(lo, m.pos[i + 1]); hi = Math.max(hi, m.pos[i + 1]); xl = Math.min(xl, m.pos[i]); xr = Math.max(xr, m.pos[i]); }
  assert.ok(lo < 0.06 && hi > 1.72 && hi < 1.86, `height ${lo}..${hi}`);
  assert.ok(Math.abs(xl + xr) < 0.02, 'mirrored');
});

test('muscle regions sit where they belong on the skin', () => {
  assert.equal(regionAt([0.07, 1.36, 0.11]), 'chest');
  assert.equal(regionAt([0.035, 1.12, 0.09]), 'abs');
  assert.equal(regionAt([0.09, 0.7, 0.085]), 'quads');
  assert.equal(regionAt([0.09, 0.68, -0.085]), 'hamstrings');
  assert.equal(regionAt([-0.21, 1.43, 0.0]), 'shoulders', 'left side too');
  assert.equal(regionAt([0, 1.68, 0.1]), null, 'the face is no muscle');
});

import { CELLS, cellAt } from '../js/areas/training/figure3d.js';

test('muscle plates like the anatomy chart: several plates per group, a groove between them', () => {
  const groups = new Set(CELLS.map(c => c[0]).filter(Boolean));
  for (const [k] of MUSCLES) assert.ok(groups.has(k), `${k} has a plate`);
  assert.ok(CELLS.filter(c => c[0] === 'abs').length >= 4, 'abs as a grid');
  assert.ok(CELLS.filter(c => c[0] === 'quads').length >= 3, 'three quad strands');
  assert.ok(CELLS.filter(c => c[0] === 'hamstrings').length >= 3, 'three hamstring strands');
  assert.ok(CELLS.filter(c => c[0] === 'shoulders').length >= 3, 'front, side, rear delt');
  const mid = cellAt([0.07, 1.36, 0.105]);
  assert.equal(mid.m, 'chest');
  assert.equal(mid.groove, false);
  assert.equal(cellAt([0.001, 1.36, 0.105]).groove, true, 'line down the middle of the chest');
  // between two abs plates
  const a = cellAt([0.035, 1.24, 0.09]), b = cellAt([0.035, 1.205, 0.09]);
  assert.equal(a.m, 'abs');
  assert.ok(a.groove || b.groove || a.cell !== b.cell, 'separate plates');
  assert.equal(cellAt([0, 1.68, 0.1]).m, null, 'face: no muscle');
  assert.equal(cellAt([0.3, 0.8, 0.03]).m, null, 'hand: no muscle');
});
