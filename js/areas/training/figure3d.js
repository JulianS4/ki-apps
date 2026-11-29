// The muscle figure in 3D: a body built from ellipsoids, like a mannequin, drawn with a small
// own WebGL renderer (no library, works offline). Muscle groups are their own ellipsoids on
// the surface and glow in the accent colour by this week's sets. Drag turns the figure, a tap
// names the muscle under the finger. The pure parts (body, mesh, picking, colour) are tested;
// without WebGL the drawn SVG figure stays in place.
import { MUSCLES } from './muscles.js';
import { accentRgb } from '../../core/theme.js';

// ---- the body: metres, y up from the soles, +z is the front, +x the figure's right side ----
// [id, muscle group or null, centre, radii, tilt around z]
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
  ['abs1', 'abs', [0.035, 1.205, 0.07], [0.034, 0.033, 0.022], 0],
  ['abs2', 'abs', [0.035, 1.125, 0.07], [0.034, 0.033, 0.022], 0],
  ['abs3', 'abs', [0.033, 1.045, 0.068], [0.032, 0.035, 0.022], 0],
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

// ---- unit sphere mesh: positions double as normals ----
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

// ---- camera and picking ----
export const CAM = { dist: 3.2, fov: Math.PI / 6, mid: 0.9 };
// Figure rotation R = Rx(pitch)·Ry(yaw) as rows.
function rot(yaw, pitch) {
  const cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
  return [[cy, 0, sy], [sp * sy, cp, -sp * cy], [-cp * sy, sp, cp * cy]];
}
const mulT = (R, v) => [R[0][0] * v[0] + R[1][0] * v[1] + R[2][0] * v[2], R[0][1] * v[0] + R[1][1] * v[1] + R[2][1] * v[2], R[0][2] * v[0] + R[1][2] * v[1] + R[2][2] * v[2]];

function hitPart(p, o, d) {
  const ca = Math.cos(-p.a), sa = Math.sin(-p.a);
  const lo = (v, off) => { const x = v[0] - (off ? p.c[0] : 0), y = v[1] - (off ? p.c[1] : 0), z = v[2] - (off ? p.c[2] : 0); return [(ca * x - sa * y) / p.r[0], (sa * x + ca * y) / p.r[1], z / p.r[2]]; };
  const O = lo(o, true), D = lo(d, false);
  const A = D[0] ** 2 + D[1] ** 2 + D[2] ** 2, B = 2 * (O[0] * D[0] + O[1] * D[1] + O[2] * D[2]), C = O[0] ** 2 + O[1] ** 2 + O[2] ** 2 - 1;
  const disc = B * B - 4 * A * C;
  if (disc < 0) return null;
  const t = (-B - Math.sqrt(disc)) / (2 * A);
  return t > 0 ? t : null;
}

// The part under screen point (x, y) of a w×h view, nearest first; null beside the body.
export function pickAt(parts, { yaw, pitch, w, h }, x, y) {
  const t = Math.tan(CAM.fov / 2), nx = ((2 * x) / w - 1) * t * (w / h), ny = (1 - (2 * y) / h) * t;
  const R = rot(yaw, pitch), o = mulT(R, [0, 0, CAM.dist]), d = mulT(R, [nx, ny, -1]);
  o[1] += CAM.mid;
  let best = null, bt = Infinity;
  for (const p of parts) { const hit = hitPart(p, o, d); if (hit !== null && hit < bt) { bt = hit; best = p; } }
  return best;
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
const VS = `attribute vec3 p;uniform mat4 mv;uniform mat4 pr;uniform mat3 nm;varying vec3 n;varying vec3 v;
void main(){vec4 q=mv*vec4(p,1.);v=q.xyz;n=normalize(nm*p);gl_Position=pr*q;}`;
const FS = `precision mediump float;varying vec3 n;varying vec3 v;uniform vec3 col;uniform vec3 rim;uniform float glow;
void main(){vec3 N=normalize(n),V=normalize(-v);float d=max(dot(N,normalize(vec3(.4,.7,.8))),0.);float f=pow(1.-max(dot(N,V),0.),2.4);
vec3 c=col*(.2+.8*d)+rim*f*(.45+glow)+col*glow*.18;gl_FragColor=vec4(c,1.);}`;

function perspective(fov, asp, n, f) {
  const t = 1 / Math.tan(fov / 2);
  return new Float32Array([t / asp, 0, 0, 0, 0, t, 0, 0, 0, 0, (f + n) / (n - f), -1, 0, 0, (2 * f * n) / (n - f), 0]);
}
// model-view (column-major) and normal matrix for one part under the figure rotation R
function matrices(p, R) {
  const ca = Math.cos(p.a), sa = Math.sin(p.a);
  const L = [[ca * p.r[0], -sa * p.r[1], 0], [sa * p.r[0], ca * p.r[1], 0], [0, 0, p.r[2]]];
  const Ln = [[ca / p.r[0], -sa / p.r[1], 0], [sa / p.r[0], ca / p.r[1], 0], [0, 0, 1 / p.r[2]]];
  const mm = (A, B) => A.map(r => [0, 1, 2].map(j => r[0] * B[0][j] + r[1] * B[1][j] + r[2] * B[2][j]));
  const M = mm(R, L), N = mm(R, Ln), c = [p.c[0], p.c[1] - CAM.mid, p.c[2]];
  const tc = [0, 1, 2].map(i => R[i][0] * c[0] + R[i][1] * c[1] + R[i][2] * c[2]);
  return {
    mv: new Float32Array([M[0][0], M[1][0], M[2][0], 0, M[0][1], M[1][1], M[2][1], 0, M[0][2], M[1][2], M[2][2], 0, tc[0], tc[1], tc[2] - CAM.dist, 1]),
    nm: new Float32Array([N[0][0], N[1][0], N[2][0], N[0][1], N[1][1], N[2][1], N[0][2], N[1][2], N[2][2]]),
  };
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
  const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); return s; };
  const prog = gl.createProgram();
  gl.attachShader(prog, sh(gl.VERTEX_SHADER, VS));
  gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FS));
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return false;
  fig.dataset.gl = '1';
  const mesh = ellipsoidMesh(18), parts = figureParts();
  const buf = (target, data) => { const b = gl.createBuffer(); gl.bindBuffer(target, b); gl.bufferData(target, data, gl.STATIC_DRAW); return b; };
  buf(gl.ARRAY_BUFFER, mesh.pos);
  buf(gl.ELEMENT_ARRAY_BUFFER, mesh.idx);
  gl.useProgram(prog);
  const ap = gl.getAttribLocation(prog, 'p');
  gl.enableVertexAttribArray(ap);
  gl.vertexAttribPointer(ap, 3, gl.FLOAT, false, 0, 0);
  const U = n => gl.getUniformLocation(prog, n), uMv = U('mv'), uPr = U('pr'), uNm = U('nm'), uCol = U('col'), uRim = U('rim'), uGlow = U('glow');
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
  let yaw = -0.35, pitch = 0.06, vel = 0, target = null, sel = null, raf = 0;
  const colours = () => {
    const ac = accentRgb().split(',').map(Number);
    return { ac, body: [0.075, 0.085, 0.075], rimBody: ac.map(c => (c / 255) * 0.55) };
  };
  const C = colours();
  function draw() {
    raf = 0;
    if (!cv.isConnected) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1), w = cv.clientWidth || 220, h = cv.clientHeight || 440;
    if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); }
    gl.viewport(0, 0, cv.width, cv.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.uniformMatrix4fv(uPr, false, perspective(CAM.fov, w / h, 0.5, 10));
    const R = rot(yaw, pitch);
    for (const p of parts) {
      const m = matrices(p, R), g = p.m ? loads[p.m] : null, on = g && g.load > 0, picked = sel && p.m === sel;
      gl.uniformMatrix4fv(uMv, false, m.mv);
      gl.uniformMatrix3fv(uNm, false, m.nm);
      const col = p.m ? tint(g.load, C.ac) : C.body;
      gl.uniform3fv(uCol, picked ? col.map(c => Math.min(1, c * 1.35 + 0.08)) : col);
      gl.uniform3fv(uRim, p.m ? (on ? C.ac.map(c => c / 255) : [0.22, 0.25, 0.22]) : C.rimBody);
      gl.uniform1f(uGlow, picked ? 0.9 : on ? 0.25 + 0.45 * g.load : 0);
      gl.drawElements(gl.TRIANGLES, mesh.idx.length, gl.UNSIGNED_SHORT, 0);
    }
    // keep moving while turning freely or settling on a side
    if (target !== null) {
      const d = Math.atan2(Math.sin(target - yaw), Math.cos(target - yaw));
      if (Math.abs(d) < 0.002 || still) { yaw = target; target = null; } else yaw += d * 0.14;
      kick();
    } else if (Math.abs(vel) > 0.0005 && !still) { yaw += vel; vel *= 0.93; kick(); }
  }
  const kick = () => { if (!raf) raf = requestAnimationFrame(draw); };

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
      const r = cv.getBoundingClientRect(), hit = pickAt(parts, { yaw, pitch, w: r.width, h: r.height }, e.clientX - r.left, e.clientY - r.top);
      sel = hit && hit.m ? (sel === hit.m ? null : hit.m) : null;
      const g = sel && loads[sel];
      info.textContent = g ? `${nameOf(sel)}: ${g.done} von ${g.plan} Sätzen diese Woche` : 'Ziehen zum Drehen · Antippen zeigt den Muskel';
      vel = 0;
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
