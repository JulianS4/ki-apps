// The muscle figure in 3D: one smooth human body, drawn with a small own WebGL renderer (no
// library, works offline). The body is a distance field – rounded limbs, ribcage, pelvis and the
// muscles themselves blended softly into each other – turned into one surface (surface nets) with
// soft shading in the creases. The skin over each muscle group glows in the accent colour by this
// week's sets. Drag turns the figure, a tap names the muscle under the finger. The pure parts
// (shape, surface, regions, picking, colour) are tested; without WebGL the drawn SVG figure stays.
import { MUSCLES } from './muscles.js';
import { accentRgb } from '../../core/theme.js';

// ---- muscle regions: metres, y up from the soles, +z the front, +x the figure's right side ----
// [id, muscle group or null, centre, radii, tilt around z] – used to colour the skin and to pick.
const RIGHT = [
  ['uarm', null, [0.235, 1.27, 0], [0.05, 0.15, 0.05], 0.12],
  ['farm', null, [0.275, 0.98, 0.01], [0.042, 0.14, 0.042], 0.08],
  ['hand', null, [0.296, 0.8, 0.015], [0.03, 0.062, 0.022], 0.05],
  ['thigh', null, [0.085, 0.68, 0], [0.075, 0.22, 0.08], -0.03],
  ['shin', null, [0.09, 0.3, -0.005], [0.05, 0.19, 0.055], 0],
  ['foot', null, [0.09, 0.04, 0.05], [0.04, 0.035, 0.1], 0],
  ['delt', 'shoulders', [0.205, 1.42, 0], [0.07, 0.066, 0.07], 0.2],
  ['pec', 'chest', [0.075, 1.36, 0.066], [0.086, 0.068, 0.038], -0.08],
  ['bic', 'biceps', [0.24, 1.27, 0.026], [0.038, 0.1, 0.03], 0.12],
  ['tri', 'triceps', [0.24, 1.28, -0.026], [0.04, 0.11, 0.03], 0.12],
  ['fore', 'forearms', [0.272, 1.01, 0.008], [0.046, 0.1, 0.046], 0.08],
  ['abs', 'abs', [0.04, 1.125, 0.07], [0.05, 0.12, 0.03], 0],
  ['obl', 'obliques', [0.118, 1.1, 0.04], [0.035, 0.09, 0.045], 0.1],
  ['trap', 'traps', [0.07, 1.475, -0.035], [0.09, 0.055, 0.045], -0.42],
  ['lat', 'lats', [0.11, 1.24, -0.058], [0.075, 0.14, 0.05], -0.15],
  ['lowb', 'lowerback', [0.045, 1.07, -0.07], [0.045, 0.08, 0.032], 0],
  ['glute', 'glutes', [0.075, 0.92, -0.06], [0.08, 0.08, 0.046], 0],
  ['quad', 'quads', [0.085, 0.7, 0.036], [0.068, 0.17, 0.046], -0.03],
  ['ham', 'hamstrings', [0.085, 0.68, -0.036], [0.064, 0.17, 0.046], -0.03],
  ['calf', 'calves', [0.09, 0.36, -0.035], [0.046, 0.1, 0.042], 0],
  ['tib', 'tibialis', [0.1, 0.32, 0.04], [0.025, 0.12, 0.022], 0],
];
const CENTRE = [
  ['head', null, [0, 1.66, 0], [0.095, 0.12, 0.105], 0],
  ['neck', null, [0, 1.52, -0.005], [0.055, 0.07, 0.055], 0],
  ['chestbox', null, [0, 1.3, 0], [0.17, 0.19, 0.1], 0],
  ['waist', null, [0, 1.08, 0], [0.14, 0.13, 0.085], 0],
  ['pelvis', null, [0, 0.93, 0], [0.155, 0.1, 0.095], 0],
];
const part = ([id, m, c, r, a]) => ({ id, m, c, r, a });
export function figureParts() {
  const out = CENTRE.map(part);
  for (const p of RIGHT) {
    out.push(part([p[0] + 'R', p[1], p[2], p[3], p[4]]));
    out.push(part([p[0] + 'L', p[1], [-p[2][0], p[2][1], p[2][2]], p[3], -p[4]]));
  }
  return out;
}

// ---- unit sphere mesh (kept for simple shapes) ----
export function ellipsoidMesh(seg = 18) {
  const pos = [], idx = [], rings = seg, cols = seg * 2;
  for (let i = 0; i <= rings; i++) {
    const th = (i / rings) * Math.PI;
    for (let j = 0; j <= cols; j++) {
      const ph = (j / cols) * 2 * Math.PI;
      pos.push(Math.sin(th) * Math.cos(ph), Math.cos(th), Math.sin(th) * Math.sin(ph));
    }
  }
  for (let i = 0; i < rings; i++) for (let j = 0; j < cols; j++) {
    const a = i * (cols + 1) + j, b = a + cols + 1;
    idx.push(a, b, a + 1, b, b + 1, a + 1);
  }
  const p = new Float32Array(pos);
  return { pos: p, nrm: p.slice(), idx: new Uint16Array(idx) };
}

// ---- the body as a distance field (negative inside); the right half, mirrored ----
const len3 = (x, y, z) => Math.sqrt(x * x + y * y + z * z);
function ell(px, py, pz, c, r) {
  const x = (px - c[0]) / r[0], y = (py - c[1]) / r[1], z = (pz - c[2]) / r[2];
  const k0 = len3(x, y, z), k1 = len3(x / r[0], y / r[1], z / r[2]);
  return k1 < 1e-9 ? -Math.min(r[0], r[1], r[2]) : (k0 * (k0 - 1)) / k1;
}
// a limb: from a (radius ra) to b (radius rb)
function limb(px, py, pz, a, b, ra, rb) {
  const bx = b[0] - a[0], by = b[1] - a[1], bz = b[2] - a[2], qx = px - a[0], qy = py - a[1], qz = pz - a[2];
  const h = Math.max(0, Math.min(1, (qx * bx + qy * by + qz * bz) / (bx * bx + by * by + bz * bz)));
  return len3(qx - bx * h, qy - by * h, qz - bz * h) - (ra + (rb - ra) * h);
}
const smin = (a, b, k) => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * k * 0.25; };

// [kind, blend, ...shape] – blend is how softly it melts into what came before
const BODY = [
  // trunk
  ['e', 0, [0, 1.31, -0.005], [0.158, 0.2, 0.1]],
  ['e', 0.05, [0, 1.395, -0.01], [0.19, 0.095, 0.092]],
  ['e', 0.07, [0, 1.1, -0.002], [0.142, 0.14, 0.086]],
  ['e', 0.07, [0, 0.95, -0.008], [0.146, 0.1, 0.094]],
  // neck, trapezius slope, head and jaw
  ['l', 0.04, [0, 1.47, -0.012], [0, 1.585, 0.002], 0.056, 0.05],
  ['l', 0.05, [0.02, 1.49, -0.03], [0.17, 1.44, -0.022], 0.045, 0.035],
  ['e', 0.03, [0, 1.675, 0.008], [0.08, 0.105, 0.095]],
  ['e', 0.03, [0, 1.61, 0.03], [0.062, 0.05, 0.062]],
  // shoulder, arm, forearm, hand
  ['e', 0.035, [0.198, 1.415, -0.004], [0.064, 0.07, 0.066]],
  ['l', 0.03, [0.212, 1.39, -0.002], [0.248, 1.13, 0.0], 0.047, 0.037],
  ['l', 0.025, [0.25, 1.125, 0.0], [0.282, 0.875, 0.028], 0.039, 0.027],
  ['e', 0.02, [0.29, 0.81, 0.033], [0.027, 0.06, 0.017]],
  // hip, thigh, knee, shin, calf, foot
  ['e', 0.05, [0.074, 0.91, -0.05], [0.078, 0.08, 0.056]],
  ['l', 0.05, [0.088, 0.9, 0.0], [0.096, 0.52, 0.006], 0.084, 0.05],
  ['l', 0.03, [0.096, 0.5, 0.008], [0.096, 0.1, -0.012], 0.048, 0.032],
  ['e', 0.03, [0.094, 0.37, -0.028], [0.046, 0.1, 0.044]],
  ['l', 0.025, [0.096, 0.065, -0.025], [0.102, 0.03, 0.1], 0.036, 0.026],
  // muscle definition
  ['e', 0.035, [0.078, 1.365, 0.062], [0.1, 0.055, 0.034]],
  ['e', 0.022, [0.032, 1.205, 0.066], [0.031, 0.03, 0.017]],
  ['e', 0.022, [0.032, 1.13, 0.067], [0.031, 0.03, 0.017]],
  ['e', 0.022, [0.031, 1.055, 0.064], [0.03, 0.032, 0.016]],
  ['e', 0.035, [0.098, 1.255, -0.052], [0.056, 0.12, 0.04]],
  ['e', 0.02, [0.236, 1.27, 0.022], [0.034, 0.075, 0.03]],
  ['e', 0.02, [0.236, 1.29, -0.022], [0.035, 0.085, 0.031]],
  ['e', 0.025, [0.09, 0.72, 0.034], [0.064, 0.15, 0.052]],
  ['e', 0.025, [0.088, 0.69, -0.03], [0.062, 0.15, 0.05]],
];
export function bodySdf(p) { return field(Math.abs(p[0]), p[1], p[2]); }
function field(x, y, z) {
  let d = Infinity;
  for (const s of BODY) {
    const v = s[0] === 'e' ? ell(x, y, z, s[2], s[3]) : limb(x, y, z, s[2], s[3], s[4], s[5]);
    d = s[1] ? smin(d, v, s[1]) : Math.min(d, v);
  }
  return d;
}

// ---- muscle plates, like an anatomy chart: each plate is an ellipsoid region on the skin, the
// nearest one wins, and where two meet (or a plate ends) a dark groove runs. Right side, mirrored.
// [group or null (a plate that never lights up), centre, radii, tilt around z, line down the middle]
export const CELLS = [
  // chest, shoulders (front, side, rear)
  ['chest', [0.078, 1.37, 0.075], [0.09, 0.07, 0.065], -0.12, 1],
  ['shoulders', [0.19, 1.425, 0.045], [0.05, 0.075, 0.05], 0.35, 0],
  ['shoulders', [0.228, 1.4, 0.0], [0.045, 0.085, 0.055], 0.15, 0],
  ['shoulders', [0.195, 1.425, -0.05], [0.05, 0.075, 0.05], 0.3, 0],
  // abs: three pairs and a long lower plate, obliques
  ['abs', [0.034, 1.272, 0.08], [0.036, 0.042, 0.05], 0, 1],
  ['abs', [0.034, 1.205, 0.08], [0.037, 0.042, 0.05], 0, 1],
  ['abs', [0.034, 1.135, 0.08], [0.037, 0.042, 0.05], 0, 1],
  ['abs', [0.032, 1.045, 0.075], [0.035, 0.07, 0.05], 0, 1],
  ['obliques', [0.115, 1.13, 0.05], [0.042, 0.13, 0.06], 0.12, 0],
  // arms: biceps, triceps (long and lateral head), forearm front and back
  ['biceps', [0.238, 1.27, 0.03], [0.04, 0.095, 0.045], 0.12, 0],
  ['triceps', [0.232, 1.29, -0.035], [0.035, 0.1, 0.045], 0.12, 0],
  ['triceps', [0.262, 1.27, -0.01], [0.03, 0.09, 0.045], 0.12, 0],
  ['forearms', [0.275, 1.03, 0.025], [0.04, 0.11, 0.045], 0.08, 0],
  ['forearms', [0.272, 1.0, -0.028], [0.038, 0.1, 0.04], 0.08, 0],
  // back: traps upper and middle, shoulder blade, lats, lower back
  ['traps', [0.06, 1.475, -0.04], [0.11, 0.06, 0.06], -0.38, 1],
  ['traps', [0.035, 1.32, -0.085], [0.05, 0.14, 0.05], 0, 1],
  ['lats', [0.125, 1.355, -0.08], [0.05, 0.05, 0.05], 0.4, 0],
  ['lats', [0.118, 1.215, -0.07], [0.06, 0.12, 0.06], -0.15, 1],
  ['lowerback', [0.038, 1.06, -0.08], [0.038, 0.075, 0.05], 0, 1],
  // hips, legs
  ['glutes', [0.078, 0.925, -0.08], [0.085, 0.085, 0.07], 0, 1],
  ['quads', [0.098, 0.73, 0.075], [0.036, 0.16, 0.05], 0, 0],
  ['quads', [0.142, 0.69, 0.03], [0.035, 0.16, 0.06], -0.05, 0],
  ['quads', [0.058, 0.66, 0.045], [0.035, 0.15, 0.05], 0, 0],
  ['hamstrings', [0.062, 0.69, -0.072], [0.03, 0.16, 0.06], 0, 0],
  ['hamstrings', [0.1, 0.69, -0.08], [0.028, 0.16, 0.06], 0, 0],
  ['hamstrings', [0.138, 0.69, -0.045], [0.028, 0.16, 0.06], 0, 0],
  ['calves', [0.078, 0.37, -0.058], [0.03, 0.1, 0.05], 0, 0],
  ['calves', [0.116, 0.37, -0.055], [0.03, 0.1, 0.05], 0, 0],
  ['tibialis', [0.104, 0.33, 0.045], [0.022, 0.13, 0.035], 0, 0],
];
// signed distance (metres, approx.) from point q to a plate's ellipsoid: negative inside
// plates grow beyond their listed size so neighbours meet; the nearest one wins
export const GROW = [1.45, 1.3, 2.2];
const grown = r => [r[0] * GROW[0], r[1] * GROW[1], r[2] * GROW[2]];
function cellDist(x, y, z, c) {
  const [, ce, r0, a] = c, r = grown(r0), ca = Math.cos(-a), sa = Math.sin(-a), dx = x - ce[0], dy = y - ce[1];
  const u = (ca * dx - sa * dy) / r[0], v = (sa * dx + ca * dy) / r[1], w = (z - ce[2]) / r[2];
  return (Math.sqrt(u * u + v * v + w * w) - 1) * Math.min(r[0], r[1], r[2]);
}
export const GROOVE = 0.0035, MIDLINE = 0.0035;
// The plate at point p: { m: group or null, cell: index or -1, groove: on a line between plates }.
export function cellAt(p) {
  const x = Math.abs(p[0]);
  let b1 = Infinity, b2 = Infinity, i1 = -1;
  CELLS.forEach((c, i) => { const d = cellDist(x, p[1], p[2], c); if (d < b1) { b2 = b1; b1 = d; i1 = i; } else if (d < b2) b2 = d; });
  if (b1 > 0) return { m: null, cell: -1, groove: false };
  const groove = b2 - b1 < GROOVE || b1 > -GROOVE * 0.6 || (CELLS[i1][4] && x < MIDLINE);
  return { m: CELLS[i1][0], cell: i1, groove };
}
export const regionAt = p => cellAt(p).m;

// ---- the surface: naive surface nets over the field, with normals and soft occlusion ----
let MESH = null;
export function bodyMesh(step = 0.0115) {
  if (MESH && MESH.step === step) return MESH;
  const o = [-0.4, -0.03, -0.2], nx = Math.ceil(0.8 / step) + 1, ny = Math.ceil(1.86 / step) + 1, nz = Math.ceil(0.42 / step) + 1;
  const F = new Float32Array(nx * ny * nz), at = (i, j, k) => i + nx * (j + ny * k);
  for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) F[at(i, j, k)] = field(Math.abs(o[0] + i * step), o[1] + j * step, o[2] + k * step);
  const vid = new Int32Array((nx - 1) * (ny - 1) * (nz - 1)).fill(-1), cid = (i, j, k) => i + (nx - 1) * (j + (ny - 1) * k);
  const pos = [], idx = [];
  const E = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];
  const v = new Float32Array(8);
  for (let k = 0; k < nz - 1; k++) for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
    let mask = 0;
    for (let c = 0; c < 8; c++) { v[c] = F[at(i + (c & 1), j + ((c >> 1) & 1), k + ((c >> 2) & 1))]; if (v[c] < 0) mask |= 1 << c; }
    if (mask === 0 || mask === 255) continue;
    let sx = 0, sy = 0, sz = 0, n = 0;
    for (const [a, b] of E) {
      if ((v[a] < 0) === (v[b] < 0)) continue;
      const t = v[a] / (v[a] - v[b]);
      sx += (a & 1) + ((b & 1) - (a & 1)) * t; sy += ((a >> 1) & 1) + (((b >> 1) & 1) - ((a >> 1) & 1)) * t; sz += ((a >> 2) & 1) + (((b >> 2) & 1) - ((a >> 2) & 1)) * t; n++;
    }
    vid[cid(i, j, k)] = pos.length / 3;
    pos.push(o[0] + (i + sx / n) * step, o[1] + (j + sy / n) * step, o[2] + (k + sz / n) * step);
  }
  // one quad around every grid edge that crosses the surface
  const quad = (a, b, c, d, flip) => { if (a < 0 || b < 0 || c < 0 || d < 0) return; if (flip) idx.push(a, b, c, a, c, d); else idx.push(a, c, b, a, d, c); };
  for (let k = 1; k < nz - 1; k++) for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) {
    const inside = F[at(i, j, k)] < 0;
    if (inside !== (F[at(i + 1, j, k)] < 0)) quad(vid[cid(i, j - 1, k - 1)], vid[cid(i, j, k - 1)], vid[cid(i, j, k)], vid[cid(i, j - 1, k)], inside);
    if (inside !== (F[at(i, j + 1, k)] < 0)) quad(vid[cid(i - 1, j, k - 1)], vid[cid(i - 1, j, k)], vid[cid(i, j, k)], vid[cid(i, j, k - 1)], !inside);
    if (inside !== (F[at(i, j, k + 1)] < 0)) quad(vid[cid(i - 1, j - 1, k)], vid[cid(i, j - 1, k)], vid[cid(i, j, k)], vid[cid(i - 1, j, k)], inside);
  }
  const N = pos.length / 3, nrm = new Float32Array(pos.length), ao = new Float32Array(N), reg = new Array(N), e = 0.002;
  const f = (a, b, c) => field(Math.abs(a), b, c);
  for (let q = 0; q < N; q++) {
    const x = pos[3 * q], y = pos[3 * q + 1], z = pos[3 * q + 2];
    let gx = f(x + e, y, z) - f(x - e, y, z), gy = f(x, y + e, z) - f(x, y - e, z), gz = f(x, y, z + e) - f(x, y, z - e);
    const l = Math.hypot(gx, gy, gz) || 1;
    gx /= l; gy /= l; gz /= l;
    nrm[3 * q] = gx; nrm[3 * q + 1] = gy; nrm[3 * q + 2] = gz;
    // creases: how close the body comes back along the normal
    let occ = 0;
    for (let s = 1; s <= 4; s++) { const h = 0.012 * s; occ += (h - f(x + gx * h, y + gy * h, z + gz * h)) / (h * (1 << s)); }
    ao[q] = Math.max(0.25, Math.min(1, 1 - occ * 1.6));
    reg[q] = cellAt([x, y, z]).m;
  }
  MESH = { step, pos: new Float32Array(pos), nrm, ao, reg, idx: N > 65535 ? new Uint32Array(idx) : new Uint16Array(idx) };
  return MESH;
}

// ---- camera and picking ----
export const CAM = { dist: 3.55, fov: Math.PI / 6, mid: 0.9 };
// Figure rotation R = Rx(pitch)·Ry(yaw) as rows.
function rot(yaw, pitch) {
  const cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
  return [[cy, 0, sy], [sp * sy, cp, -sp * cy], [-cp * sy, sp, cp * cy]];
}
const mulT = (R, v) => [R[0][0] * v[0] + R[1][0] * v[1] + R[2][0] * v[2], R[0][1] * v[0] + R[1][1] * v[1] + R[2][1] * v[2], R[0][2] * v[0] + R[1][2] * v[1] + R[2][2] * v[2]];

// What is under screen point (x, y) of a w×h view: { m: muscle group or null }, or null beside the body.
export function pickAt(parts, { yaw, pitch, w, h }, x, y) {
  const t = Math.tan(CAM.fov / 2), nx = ((2 * x) / w - 1) * t * (w / h), ny = (1 - (2 * y) / h) * t;
  const R = rot(yaw, pitch), o = mulT(R, [0, 0, CAM.dist]), d0 = mulT(R, [nx, ny, -1]), l = Math.hypot(...d0), d = d0.map(c => c / l);
  o[1] += CAM.mid;
  for (let s = 0, dist = CAM.dist - 0.6; s < 160 && dist < CAM.dist + 0.6; s++) {
    const p = [o[0] + d[0] * dist, o[1] + d[1] * dist, o[2] + d[2] * dist], fv = bodySdf(p);
    if (fv < 0.002) return { m: cellAt(p).m, p };
    dist += Math.max(fv * 0.9, 0.002);
  }
  return null;
}

// Colour 0..1 for a group's load: dark when untrained, towards the accent with the sets done.
const DIM = [0.13, 0.15, 0.13];
export function tint(load, ac) {
  if (!load) return DIM.slice();
  const k = 0.3 + 0.7 * Math.min(1, load);
  return ac.map((c, i) => DIM[i] + (c / 255 - DIM[i]) * k);
}

// The loads as they travel in the page: { group: [done, plan] } → { group: {done, plan, load} }.
export const packLoads = w => Object.fromEntries(MUSCLES.map(([k]) => [k, [w.groups[k].done, w.groups[k].plan]]));
export function loadsOf(packed) {
  const out = {};
  for (const [k] of MUSCLES) {
    const [done, plan] = (packed && packed[k]) || [0, 0];
    out[k] = { done, plan, load: plan ? Math.min(1, done / plan) : done ? 1 : 0 };
  }
  return out;
}

// ---- drawing ----
const NC = CELLS.length;
const VS = `attribute vec3 p;attribute vec3 n;attribute float a;uniform mat4 mv;uniform mat4 pr;uniform mat3 nm;varying vec3 vn;varying vec3 vp;varying vec3 vo;varying float va;
void main(){vec4 q=mv*vec4(p,1.);vp=q.xyz;vn=nm*n;vo=p;va=a;gl_Position=pr*q;}`;
// Per pixel: the nearest plate wins; a groove where two plates meet, where a plate ends and down
// the middle of plates that cross it. C: centre + tilt, R: radii + state (load 0..1, −1 a plate
// that never lights up, +4 tapped, +8 line down the middle).
const FS = `#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
#define NC ${NC}
uniform vec4 C[NC];uniform vec4 R[NC];uniform vec3 acc;uniform vec3 rim;
varying vec3 vn;varying vec3 vp;varying vec3 vo;varying float va;
void main(){
vec3 q=vec3(abs(vo.x),vo.y,vo.z);
float b1=1e3,b2=1e3,s1=-1.;
for(int i=0;i<NC;i++){vec4 c=C[i];vec4 r=R[i];vec3 d=q-c.xyz;float ca=cos(c.w),sa=sin(c.w);
vec3 u=vec3(ca*d.x+sa*d.y,-sa*d.x+ca*d.y,d.z)/r.xyz;float m=(length(u)-1.)*min(r.x,min(r.y,r.z));
if(m<b1){b2=b1;b1=m;s1=r.w;}else if(m<b2){b2=m;}}
vec3 body=vec3(.205,.205,.23),groove=vec3(.13,.13,.15),col=body;
if(b1<0.){float s=s1;float mid=0.;if(s>7.5){mid=1.;s-=8.;}float sel=0.;if(s>3.5){sel=1.;s-=4.;}
vec3 plate=s<0.?vec3(.38,.38,.41):mix(vec3(.52,.52,.55),vec3(.95,.95,.97),s);
plate=mix(plate,acc,sel*.8);
float g=max(1.-smoothstep(.0016,.0034,b2-b1),smoothstep(-.0034,-.0012,b1));
g=max(g,mid*(1.-smoothstep(.0016,.0034,q.x)));
col=mix(plate,groove,g);}
vec3 N=normalize(vn),V=normalize(-vp),L1=normalize(vec3(.45,.75,.65)),L2=normalize(vec3(-.6,.1,.4));
float d=max(dot(N,L1),0.)*.75+max(dot(N,L2),0.)*.25;
float sp=pow(max(dot(N,normalize(L1+V)),0.),30.)*.12;
float f=pow(1.-max(dot(N,V),0.),2.8);
gl_FragColor=vec4(col*(.38+.72*d)*va+sp*va+rim*f*.3,1.);}`;

// The plate list as shader input; state from this week's loads and the tapped group.
function plateData(loads, sel) {
  const c = new Float32Array(NC * 4), r = new Float32Array(NC * 4);
  CELLS.forEach(([m, ce, ra, a, mid], i) => {
    c.set([ce[0], ce[1], ce[2], a], i * 4);
    const g = m ? loads[m] : null;
    const gr = grown(ra);
    r.set([gr[0], gr[1], gr[2], (m ? Math.min(1, g ? g.load : 0) : -1) + (m && sel === m ? 4 : 0) + (mid ? 8 : 0)], i * 4);
  });
  return { c, r };
}

function perspective(fov, asp, n, fr) {
  const t = 1 / Math.tan(fov / 2);
  return new Float32Array([t / asp, 0, 0, 0, 0, t, 0, 0, 0, 0, (fr + n) / (n - fr), -1, 0, 0, (2 * fr * n) / (n - fr), 0]);
}

const nameOf = k => (MUSCLES.find(m => m[0] === k) || [k, k])[1];
// Mounts the 3D figure into `fig` (a .mfig with data-w). Returns false when WebGL is missing.
export function mountFigure3d(fig) {
  if (!fig || fig.dataset.gl || typeof document === 'undefined') return false;
  let loads;
  try { loads = loadsOf(JSON.parse(fig.dataset.w || '{}')); } catch { return false; }
  const cv = document.createElement('canvas');
  const gl = cv.getContext('webgl', { antialias: true, premultipliedAlpha: false, alpha: true });
  if (!gl) return false;
  const mesh = bodyMesh();
  if (mesh.idx instanceof Uint32Array && !gl.getExtension('OES_element_index_uint')) return false;
  const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); return s; };
  const prog = gl.createProgram();
  gl.attachShader(prog, sh(gl.VERTEX_SHADER, VS));
  gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FS));
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return false;
  fig.dataset.gl = '1';
  gl.useProgram(prog);
  const attr = (name, data, size) => { const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW); const l = gl.getAttribLocation(prog, name); gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, size, gl.FLOAT, false, 0, 0); return b; };
  attr('p', mesh.pos, 3);
  attr('n', mesh.nrm, 3);
  attr('a', mesh.ao, 1);
  const ac = accentRgb().split(',').map(Number);
  const ib = gl.createBuffer();
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib);
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, mesh.idx, gl.STATIC_DRAW);
  const type = mesh.idx instanceof Uint32Array ? gl.UNSIGNED_INT : gl.UNSIGNED_SHORT;
  const U = n => gl.getUniformLocation(prog, n), uMv = U('mv'), uPr = U('pr'), uNm = U('nm'), uRim = U('rim'), uAcc = U('acc'), uC = U('C'), uR = U('R');
  gl.enable(gl.DEPTH_TEST);

  const stage = fig.querySelector('.mstage'), ctl = fig.querySelector('.mctl');
  cv.className = 'm3';
  cv.setAttribute('role', 'img');
  cv.setAttribute('aria-label', fig.getAttribute('aria-label') || 'Muskelfigur');
  const info = document.createElement('p');
  info.className = 'm3info';
  info.setAttribute('aria-live', 'polite');
  info.textContent = 'Ziehen zum Drehen · Antippen zeigt den Muskel';
  if (stage) stage.replaceWith(cv); else fig.prepend(cv);
  if (ctl) ctl.innerHTML = '<button type="button" class="btn sm" data-v="front">Vorne</button><button type="button" class="btn sm" data-v="back">Hinten</button>';
  fig.insertBefore(info, ctl || null);
  fig.classList.add('is3d');
  fig.removeAttribute('role');

  const still = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  let yaw = -0.35, pitch = 0.04, vel = 0, target = null, sel = null, raf = 0;
  function draw() {
    raf = 0;
    if (!cv.isConnected) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1), w = cv.clientWidth || 220, h = cv.clientHeight || 440;
    if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); }
    gl.viewport(0, 0, cv.width, cv.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.uniformMatrix4fv(uPr, false, perspective(CAM.fov, w / h, 0.5, 10));
    const R = rot(yaw, pitch), c = [0, -CAM.mid, 0], tc = [0, 1, 2].map(i => R[i][0] * c[0] + R[i][1] * c[1] + R[i][2] * c[2]);
    gl.uniformMatrix4fv(uMv, false, new Float32Array([R[0][0], R[1][0], R[2][0], 0, R[0][1], R[1][1], R[2][1], 0, R[0][2], R[1][2], R[2][2], 0, tc[0], tc[1], tc[2] - CAM.dist, 1]));
    gl.uniformMatrix3fv(uNm, false, new Float32Array([R[0][0], R[1][0], R[2][0], R[0][1], R[1][1], R[2][1], R[0][2], R[1][2], R[2][2]]));
    const pd = plateData(loads, sel);
    gl.uniform4fv(uC, pd.c);
    gl.uniform4fv(uR, pd.r);
    gl.uniform3fv(uRim, ac.map(v => (v / 255) * 0.35));
    gl.uniform3fv(uAcc, ac.map(v => v / 255));
    gl.drawElements(gl.TRIANGLES, mesh.idx.length, type, 0);
    // keep moving while turning freely or settling on a side
    if (target !== null) {
      const d = Math.atan2(Math.sin(target - yaw), Math.cos(target - yaw));
      if (Math.abs(d) < 0.002 || still) { yaw = target; target = null; } else yaw += d * 0.14;
      kick();
    } else if (Math.abs(vel) > 0.0005 && !still) { yaw += vel; vel *= 0.93; kick(); }
  }
  const kick = () => { if (!raf) raf = requestAnimationFrame(draw); };
  const recolour = kick;

  let x0 = 0, y0 = 0, lx = 0, ly = 0, t0 = 0, down = false, moved = false;
  cv.addEventListener('pointerdown', e => { down = true; moved = false; x0 = lx = e.clientX; y0 = ly = e.clientY; t0 = Date.now(); vel = 0; target = null; cv.setPointerCapture && cv.setPointerCapture(e.pointerId); });
  cv.addEventListener('pointermove', e => {
    if (!down) return;
    const dx = e.clientX - lx, dy = e.clientY - ly;
    if (Math.abs(e.clientX - x0) + Math.abs(e.clientY - y0) > 6) moved = true;
    yaw += dx * 0.012;
    vel = dx * 0.012;
    if (e.pointerType !== 'touch') pitch = Math.max(-0.5, Math.min(0.5, pitch + dy * 0.006));
    lx = e.clientX; ly = e.clientY;
    kick();
  });
  const end = e => {
    if (!down) return;
    down = false;
    if (!moved && Date.now() - t0 < 400) {
      const r = cv.getBoundingClientRect(), hit = pickAt(null, { yaw, pitch, w: r.width, h: r.height }, e.clientX - r.left, e.clientY - r.top);
      sel = hit && hit.m ? (sel === hit.m ? null : hit.m) : null;
      const g = sel && loads[sel];
      info.textContent = g ? `${nameOf(sel)}: ${g.done} von ${g.plan} Sätzen diese Woche` : 'Ziehen zum Drehen · Antippen zeigt den Muskel';
      vel = 0;
      recolour();
    }
    kick();
  };
  cv.addEventListener('pointerup', end);
  cv.addEventListener('pointercancel', () => { down = false; });
  fig.addEventListener('click', e => {
    const b = e.target.closest && e.target.closest('[data-v]');
    if (!b) return;
    e.stopPropagation();
    vel = 0;
    target = b.dataset.v === 'back' ? Math.PI : 0;
    // turn the short way round
    yaw = Math.atan2(Math.sin(yaw), Math.cos(yaw));
    kick();
  });
  if (typeof ResizeObserver === 'function') new ResizeObserver(kick).observe(cv);
  kick();
  return true;
}
