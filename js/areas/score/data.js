// What a day brought, read from the areas' own data, as the score's inputs.
// Each input is null when nothing was recorded – see the rules in the design (Paket 6).
import { ds, dayIdx, addDays } from '../../core/dates.js';
import { morningWithFitbit, healthOf } from '../../core/fitbit.js';
import { checkSum, hoursInBed } from '../recovery/logic.js';
import { totals as setTotals } from '../training/logic.js';
import { DEF } from '../training/plan-default.js';
import { foodTotals, latestWeight, proteinTarget } from '../food/logic.js';
import { summaryFor as routinesFor } from '../routines/index.js';
import { habits, habitMap, dayStatus } from '../routines/habits.js';
import { focusDays } from '../focus/logic.js';
import * as db from '../cockpit/db.js';
import { budgetRows, filterTx } from '../cockpit/logic.js';
import { parts, total } from './logic.js';

const isObj = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const obj = (ctx, k) => { const v = ctx.store.get(k); return isObj(v) ? v : {}; };
const noon = d => new Date(d + 'T12:00:00');
const safe = fn => { try { return fn(); } catch (e) { return null; } };

function health(ctx, d, today) {
  const e = morningWithFitbit(ctx.store)[d], check = checkSum(e);
  const fit = healthOf(ctx.store), fd = fit && isObj(fit.days[d]) ? fit.days[d] : null;
  const asleep = fd && fd.sleep && typeof fd.sleep.asleep === 'number' && fd.sleep.asleep > 0 ? fd.sleep.asleep / 60 : null;
  // bed and wake are prefilled with the planned times, so they only count with a finished check
  const sleepH = asleep !== null ? Math.round(asleep * 10) / 10 : check !== null && e.bed && e.wake ? hoursInBed(e.bed, e.wake) : null;
  const steps = fd && typeof fd.steps === 'number' ? fd.steps : null;

  const plan = ctx.store.get('train.plan') || DEF, day = plan && plan.days && plan.days[dayIdx(noon(d))];
  const sess = obj(ctx, 'train.sess');
  let train = null;
  if (day && day.type !== 'ruhe') {
    const t = safe(() => setTotals(day, sess['s_' + d + '_' + day.id]));
    if (t && t.t > 0 && (t.o > 0 || (d < today && Object.keys(sess).length))) train = { done: t.o, total: t.t };
  }

  const fe = obj(ctx, 'food.days')[d], w = latestWeight(obj(ctx, 'body.weight'));
  const meals = fe && Array.isArray(fe.meals) ? fe.meals.length : 0;
  const protein = meals && w ? { got: foodTotals(fe).protein, target: proteinTarget(w.kg) } : null;
  return { check, sleepH, train, protein, steps };
}

function work(ctx, d) {
  const doneThatDay = t => t.done === true && t.upd === d && t.src !== 'notion';
  const n = ['task', 'ptask', 'stask'].reduce((a, k) => a + db.list(ctx, k).filter(doneThatDay).length, 0);
  const focus = focusDays(ctx)[d] || [];
  const fMin = focus.reduce((a, s) => a + s.min, 0);
  const fLearn = focus.filter(s => s.kind === 'lernen' || s.kind === 'projekt').reduce((a, s) => a + s.min, 0);
  const log = db.list(ctx, 'log').filter(l => l.d === d).reduce((a, l) => a + (l.min || 0), 0);
  const any = n > 0 || fMin > 0;
  return { tasks: any ? n : null, focusMin: any ? fMin : null, learnMin: fLearn + log > 0 ? { focus: fLearn, log } : null };
}

function money(ctx, d) {
  const b = db.budgets(ctx);
  if (!Object.keys(b).length) return null;
  const range = { from: d.slice(0, 8) + '01', to: d };
  const rows = budgetRows(b, filterTx(db.list(ctx, 'tx'), { range }), db.list(ctx, 'cat'), range);
  if (!rows.length) return null;
  const dt = noon(d);
  return { spent: rows.reduce((a, r) => a + Math.max(0, r.actual), 0), budget: rows.reduce((a, r) => a + r.plan, 0), dayOfMonth: dt.getDate(), daysInMonth: new Date(dt.getFullYear(), dt.getMonth() + 1, 0).getDate() };
}

function discipline(ctx, d) {
  const r = safe(() => routinesFor(ctx, d));
  const done = r ? r.morgen.done + r.abend.done : 0, all = r ? r.morgen.total + r.abend.total : 0;
  const h = dayStatus(habits(ctx), habitMap(ctx), d);
  return { routines: done > 0 && all > 0 ? { done, total: all } : null, habits: h.planned ? h : null };
}

export function dayInputs(ctx, d) {
  const today = ds(ctx.now());
  return { ...health(ctx, d, today), ...work(ctx, d), money: money(ctx, d), ...discipline(ctx, d) };
}

export function scoreFor(ctx, d) {
  const p = parts(dayInputs(ctx, d)), t = total(p);
  return { day: d, parts: p, score: t.score, n: t.n, live: d === ds(ctx.now()) };
}

// The last n days up to end, oldest first.
export function history(ctx, end, n) {
  const out = [];
  for (let i = n - 1; i >= 0; i--) { const d = addDays(end, -i); out.push({ day: d, score: scoreFor(ctx, d).score }); }
  return out;
}
