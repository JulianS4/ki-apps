// The muscle figure: an anatomy chart, front and back side by side. A dark silhouette, the muscles
// as light plates with gaps between them; the more of this week's planned sets for a group are
// done, the lighter its plates, up to white. A tap names the muscle and its sets.
import { addDays } from '../../core/dates.js';
import { esc } from '../../core/html.js';

export const MUSCLES = [['chest', 'Brust'], ['frontdelt', 'Vordere Schulter'], ['sidedelt', 'Seitliche Schulter'], ['reardelt', 'Hintere Schulter'], ['biceps', 'Bizeps'],
  ['triceps', 'Trizeps'], ['forearms', 'Unterarme'], ['abs', 'Bauch'], ['obliques', 'Seitliche Bauchmuskeln'], ['traps', 'Trapez'], ['upperback', 'Oberer Rücken'],
  ['rhomboids', 'Rhomboiden'], ['lats', 'Latissimus'], ['lowerback', 'Unterer Rücken'], ['glutes', 'Gesäß'], ['abductors', 'Abduktoren'], ['adductors', 'Adduktoren'],
  ['quads', 'Quadrizeps'], ['hamstrings', 'Beinbeuger'], ['calves', 'Waden'], ['tibialis', 'Schienbein']];
// Exercise categories of the plan → the muscle groups they train.
export const CAT_MUSCLES = {
  push: ['chest', 'triceps', 'frontdelt'],
  pull: ['lats', 'biceps', 'upperback', 'rhomboids', 'reardelt', 'forearms'],
  sch: ['frontdelt', 'sidedelt', 'reardelt', 'traps'],
  quad: ['quads', 'glutes', 'adductors'],
  hk: ['hamstrings', 'glutes', 'lowerback'],
  ws: ['calves', 'tibialis'],
  core: ['abs', 'obliques'],
  ath: ['quads', 'hamstrings', 'calves', 'abductors', 'adductors'],
  prep: [],
};
const NAME = Object.fromEntries(MUSCLES);

// Done sets against planned sets per group, for the week starting on `mon` (YYYY-MM-DD).
export function weekLoad(plan, sess, mon) {
  const sun = addDays(mon, 6), exs = new Map();
  const groups = Object.fromEntries(MUSCLES.map(([k]) => [k, { done: 0, plan: 0, load: 0 }]));
  const total = { done: 0, plan: 0 };
  for (const day of (plan && plan.days) || []) for (const b of day.blocks || []) for (const ex of b.ex || []) {
    if (!exs.has(ex.id)) exs.set(ex.id, ex);
    const n = +ex.sets || 0;
    total.plan += n;
    for (const m of CAT_MUSCLES[ex.cat] || []) groups[m].plan += n;
  }
  for (const s of Object.values(sess || {})) {
    if (!s || !s.date || s.date < mon || s.date > sun || !s.sets) continue;
    for (const [id, arr] of Object.entries(s.sets)) {
      const ex = exs.get(id);
      if (!ex || !Array.isArray(arr)) continue;
      const n = arr.slice(0, +ex.sets || arr.length).filter(x => x && x.ok).length;
      total.done += n;
      for (const m of CAT_MUSCLES[ex.cat] || []) groups[m].done += n;
    }
  }
  for (const g of Object.values(groups)) g.load = g.plan ? Math.min(1, g.done / g.plan) : g.done ? 1 : 0;
  return { groups, total };
}

// ---- the drawing: 200 × 420 per view, the right half (x ≥ 100), mirrored for the left ----
const SIL = 'M100 62 C106 62 110 63 111 66 L112 72 C124 74 138 76 148 80 C158 85 162 96 161 110 C164 124 166 140 165 156 C168 172 172 190 174 208 C176 216 178 224 178 230 C183 236 184 248 178 257 C172 263 161 260 158 251 C156 243 158 236 161 230 C157 214 151 196 147 180 C144 168 142 158 140 148 C138 140 136 132 135 124 C135 144 135 164 133 182 C131 196 133 208 137 220 C141 238 141 256 139 272 C137 286 135 296 133 306 C135 322 137 340 135 356 C133 372 129 386 127 396 C131 404 129 412 121 414 L106 414 C104 406 106 398 108 392 C106 370 106 350 108 330 C106 318 104 308 106 298 C104 280 104 262 104 248 C104 238 102 232 100 230 Z';
const HEAD = 'M100 7 C111 7 118 15 118 28 C121 28 122 33 120 38 C119 41 117 42 116 41 C114 50 108 57 100 60 C92 57 86 50 84 41 C83 42 81 41 80 38 C78 33 79 28 82 28 C82 15 89 7 100 7 Z';
// [group, path]
export const FRONT = [
  ['traps', 'M111 68 C120 72 132 76 145 80 C134 83 122 83 113 79 Z'],
  ['chest', 'M101.5 84 C114 81 131 81 143 87 C147 99 145 111 138 119 C127 125 112 126 101.5 122 Z'],
  ['frontdelt', 'M143 83 C150 85 154 92 155 102 C152 109 147 114 141 117 C144 106 145 94 143 83 Z'],
  ['sidedelt', 'M150 80 C158 84 162 95 161 112 C159 117 156 118 155 113 C157 102 156 90 150 80 Z'],
  ['biceps', 'M141 118 C149 116 156 123 158 134 C160 147 157 157 151 162 C145 157 141 147 140 135 Z'],
  ['triceps', 'M159 118 C163 128 165 143 162 158 C159 154 158 136 159 118 Z'],
  ['forearms', 'M145 167 C152 165 158 171 160 183 C162 198 159 212 154 224 C149 213 145 198 145 182 Z'],
  ['forearms', 'M161 166 C168 176 173 193 172 212 C170 218 167 222 164 224 C165 206 164 186 161 166 Z'],
  ['abs', 'M101.5 128 L116 127 C118 133 118 140 117 146 L101.5 147 Z'],
  ['abs', 'M101.5 150 L117 149 C118 155 118 161 117 167 L101.5 168 Z'],
  ['abs', 'M101.5 171 L117 170 C118 176 118 182 116 188 L101.5 189 Z'],
  ['abs', 'M101.5 192 L115 191 C116 202 113 214 106 224 L101.5 226 Z'],
  ['obliques', 'M121 128 C128 132 133 141 133 157 C133 177 129 197 123 209 L119 207 C121 187 121 151 121 128 Z'],
  ['abductors', 'M131 213 C136 219 138 228 137 239 C133 235 130 225 131 213 Z'],
  ['adductors', 'M102 232 C108 234 111 246 111 260 C109 268 106 272 104 272 C103 260 102 246 102 232 Z'],
  ['quads', 'M113 232 C122 236 127 254 127 275 C127 290 123 299 118 302 C111 293 109 276 109 257 C109 246 110 238 113 232 Z'],
  ['quads', 'M128 226 C136 236 140 255 138 276 C136 292 131 302 126 306 C128 288 130 262 128 226 Z'],
  ['quads', 'M107 270 C114 276 119 290 117 304 C112 309 105 304 105 295 C105 286 105 277 107 270 Z'],
  ['calves', 'M107 316 C112 328 113 346 110 364 C107 352 106 334 107 316 Z'],
  ['tibialis', 'M116 314 C122 324 125 346 122 370 C120 376 117 377 116 372 C114 352 114 332 116 314 Z'],
  ['calves', 'M126 314 C132 326 135 346 131 366 C128 358 126 340 126 314 Z'],
];
export const BACK = [
  ['traps', 'M101.5 64 C114 69 130 75 146 81 C132 88 116 95 101.5 102 Z'],
  ['traps', 'M101.5 106 L106 106 C108 122 106 142 101.5 160 Z'],
  ['rhomboids', 'M109 104 C115 102 121 104 123 109 C123 119 119 127 113 131 C109 125 108 114 109 104 Z'],
  ['upperback', 'M126 95 C137 90 147 94 149 102 C147 114 137 124 127 127 C124 117 124 106 126 95 Z'],
  ['reardelt', 'M148 83 C156 86 161 96 161 109 C157 113 152 111 150 105 C150 97 150 90 148 83 Z'],
  ['sidedelt', 'M155 82 C161 88 163 98 162 110 L161 108 C161 98 159 90 155 82 Z'],
  ['triceps', 'M141 113 C147 113 151 121 151 137 C151 151 147 160 143 164 C139 154 139 136 141 113 Z'],
  ['triceps', 'M153 115 C159 121 163 135 161 153 C159 159 155 161 153 159 C155 145 155 129 153 115 Z'],
  ['forearms', 'M145 167 C154 167 160 176 162 190 C164 205 160 217 155 225 C149 213 145 195 145 167 Z'],
  ['forearms', 'M163 168 C170 178 174 196 172 214 C170 219 167 222 164 222 C166 205 166 186 163 168 Z'],
  ['lats', 'M108 134 C116 130 126 129 133 127 C135 143 134 165 130 183 C122 187 113 187 107 180 C109 165 109 149 108 134 Z'],
  ['lowerback', 'M101.5 164 L108 164 C112 179 112 194 108 210 L101.5 212 Z'],
  ['abductors', 'M127 203 C134 205 138 211 138 220 C132 215 128 210 127 203 Z'],
  ['glutes', 'M101.5 215 C113 209 128 211 136 222 C140 237 136 254 124 258 C113 261 105 257 101.5 253 Z'],
  ['adductors', 'M102 258 C105 262 105 271 104 278 L102 278 Z'],
  ['hamstrings', 'M104 262 C110 262 114 277 114 296 C112 302 107 302 106 296 C104 282 104 272 104 262 Z'],
  ['hamstrings', 'M116 262 C123 262 127 277 127 297 C125 305 121 307 119 301 C117 287 116 274 116 262 Z'],
  ['hamstrings', 'M129 262 C136 267 139 281 138 300 C136 308 132 311 130 307 C130 291 130 275 129 262 Z'],
  ['calves', 'M107 318 C114 318 118 330 118 348 C116 360 112 364 108 360 C106 346 106 332 107 318 Z'],
  ['calves', 'M121 318 C128 320 132 334 130 350 C128 358 124 362 121 358 C121 344 121 330 121 318 Z'],
  ['calves', 'M109 365 C115 369 122 369 128 365 C126 377 122 387 117 389 C113 385 109 377 109 365 Z'],
];

// grey untrained → white when all planned sets are done
const hex = n => Math.round(n).toString(16).padStart(2, '0');
export const fillFor = load => { const v = 0x8f + (0xff - 0x8f) * Math.max(0, Math.min(1, load)), b = 0x95 + (0xff - 0x95) * Math.max(0, Math.min(1, load)); return `#${hex(v)}${hex(v)}${hex(b)}`; };

function face(w, side) {
  const plates = (side === 'front' ? FRONT : BACK).map(([k, d]) => { const g = w.groups[k]; return `<path class="mg" data-m="${k}" fill="${fillFor(g.load)}" d="${d}"><title>${esc(NAME[k])}: ${g.done} von ${g.plan} Sätzen</title></path>`; }).join('');
  const half = `<path class="sil" d="${SIL}"/>${plates}`;
  return `<svg class="mface ${side}" viewBox="0 0 200 420" aria-hidden="true"><path class="sil" d="${HEAD}"/>${half}<g transform="matrix(-1 0 0 1 200 0)">${half}</g></svg>`;
}

export function muscleFigure(w, { mini = false } = {}) {
  const trained = MUSCLES.filter(([k]) => w.groups[k].plan).map(([k, l]) => `${l} ${w.groups[k].done}/${w.groups[k].plan}`).join(', ');
  const label = `Muskeln diese Woche: ${trained || 'kein Plan'}`;
  if (mini) return `<div class="mfig mini" role="img" aria-label="${esc(label)}">${face(w, 'front')}${face(w, 'back')}</div>`;
  return `<div class="mfig" role="img" aria-label="${esc(label)}"><div class="mpair">${face(w, 'front')}${face(w, 'back')}</div>
  <p class="minfo" aria-live="polite">Antippen zeigt den Muskel</p></div>`;
}

// The groups of the plan, most trained first, as small bars.
const pct = g => Math.round(g.load * 100);
export function muscleList(w) {
  const rows = MUSCLES.filter(([k]) => w.groups[k].plan).sort((a, b) => w.groups[b[0]].load - w.groups[a[0]].load);
  return `<ul class="mlist">${rows.map(([k, l]) => `<li><span>${esc(l)}</span><i style="--l:${w.groups[k].load ? w.groups[k].load.toFixed(2) : '0'}"></i><b>${pct(w.groups[k])} %</b></li>`).join('')}</ul>`;
}

// A tap on a plate names its group and highlights it on both views; another tap clears it.
export function bindFigures(root) {
  if (!root || !root.querySelectorAll) return;
  for (const fig of root.querySelectorAll('.mfig:not(.mini)')) {
    const info = fig.querySelector('.minfo');
    fig.addEventListener('click', e => {
      const p = e.target.closest && e.target.closest('[data-m]');
      const k = p && !p.classList.contains('sel') ? p.dataset.m : null;
      for (const q of fig.querySelectorAll('[data-m]')) q.classList.toggle('sel', q.dataset.m === k);
      if (info) info.textContent = k ? (p.querySelector('title') || {}).textContent || NAME[k] : 'Antippen zeigt den Muskel';
    });
  }
}
