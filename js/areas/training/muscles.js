// The muscle figure: an anatomy chart, front and back side by side. A dark silhouette, the muscles
// as light plates with gaps between them; the more of this week's planned sets for a group are
// done, the lighter its plates, up to white. A tap names the muscle and its sets.
import { addDays } from '../../core/dates.js';
import { esc } from '../../core/html.js';
import { SIL_FRONT, SIL_BACK, FRONT, BACK } from './anatomy.js';

export { FRONT, BACK };

export const MUSCLES = [['chest', 'Brust'], ['frontdelt', 'Vordere Schulter'], ['sidedelt', 'Seitliche Schulter'], ['reardelt', 'Hintere Schulter'], ['biceps', 'Bizeps'],
  ['triceps', 'Trizeps'], ['forearms', 'Unterarme'], ['abs', 'Bauch'], ['obliques', 'Seitliche Bauchmuskeln'], ['traps', 'Trapez'], ['upperback', 'Oberer Rücken'],
  ['lats', 'Latissimus'], ['lowerback', 'Unterer Rücken'], ['glutes', 'Gesäß'], ['abductors', 'Abduktoren'], ['adductors', 'Adduktoren'],
  ['quads', 'Quadrizeps'], ['hamstrings', 'Beinbeuger'], ['calves', 'Waden'], ['tibialis', 'Schienbein']];
// Exercise categories of the plan → the muscle groups they train.
export const CAT_MUSCLES = {
  push: ['chest', 'triceps', 'frontdelt'],
  pull: ['lats', 'biceps', 'upperback', 'reardelt', 'forearms'],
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

// ---- the drawing: traced from the anatomy chart (js/areas/training/anatomy.js), shins added ----
const VIEW = { front: ['152 4 418 964', SIL_FRONT, FRONT], back: ['634 4 418 964', SIL_BACK, BACK] };

// Four steps: not trained (just lighter than the silhouette), trained at least once,
// half of this week's planned sets, all of them (white).
export const STEPS = ['#48484e', '#78787e', '#b4b4b9', '#ffffff'];
export const fillFor = load => STEPS[!(load > 0) ? 0 : load >= 1 ? 3 : load >= 0.5 ? 2 : 1];

function face(w, side) {
  const [box, sil, parts] = VIEW[side];
  const plates = parts.map(([k, d]) => { const g = w.groups[k]; return `<path class="mg" data-m="${k}" fill="${fillFor(g.load)}" d="${d}"><title>${esc(NAME[k])}: ${g.done} von ${g.plan} Sätzen</title></path>`; }).join('');
  return `<svg class="mface ${side}" viewBox="${box}" aria-hidden="true"><path class="sil" d="${sil}"/>${plates}</svg>`;
}

export function muscleFigure(w, { mini = false } = {}) {
  const trained = MUSCLES.filter(([k]) => w.groups[k].plan).map(([k, l]) => `${l} ${w.groups[k].done}/${w.groups[k].plan}`).join(', ');
  const label = `Muskeln diese Woche: ${trained || 'kein Plan'}`;
  if (mini) return `<div class="mfig mini" role="img" aria-label="${esc(label)}">${face(w, 'front')}${face(w, 'back')}</div>`;
  return `<div class="mfig" role="img" aria-label="${esc(label)}"><div class="mpair">${face(w, 'front')}${face(w, 'back')}</div>
  <p class="minfo" aria-live="polite">Antippen zeigt den Muskel</p></div>`;
}

// What the four shades mean.
export const muscleLegend = () => `<ul class="mlegend">${['Nicht trainiert', 'Mindestens 1 Satz', 'Ab 50 % der Sätze', 'Alle Sätze'].map((l, i) => `<li><i style="background:${STEPS[i]}"></i>${l}</li>`).join('')}</ul>`;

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
