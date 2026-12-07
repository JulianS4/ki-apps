// Gewohnheiten: your own habits, planned on chosen weekdays, ticked per day.
// rout.habits holds the list (merged by id in the sync), rout.habitdays the ticks per day.
import { ds, dayIdx, addDays } from '../../core/dates.js';
import { uid } from '../cockpit/logic.js';

const ALL = [0, 1, 2, 3, 4, 5, 6];
const isObj = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const isDay = s => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);
const wd = d => dayIdx(new Date(d + 'T12:00:00'));

export function cleanHabits(raw) {
  if (!Array.isArray(raw)) return [];
  const seen = new Set(), out = [];
  for (const h of raw) {
    if (!isObj(h) || typeof h.id !== 'string' || !h.id || seen.has(h.id)) continue;
    const name = typeof h.name === 'string' ? h.name.trim().slice(0, 60) : '';
    if (!name) continue;
    const days = Array.isArray(h.days) ? [...new Set(h.days.filter(x => Number.isInteger(x) && x >= 0 && x <= 6))].sort() : [];
    seen.add(h.id);
    out.push({ id: h.id, name, emoji: typeof h.emoji === 'string' ? [...h.emoji.trim()].slice(0, 2).join('') : '', days: days.length ? days : ALL, arch: h.arch === true, from: isDay(h.from) ? h.from : null });
  }
  return out;
}

export const plannedOn = (h, d) => h.days.includes(wd(d)) && (!h.from || d >= h.from);
const doneOn = (map, d, id) => !!(isObj(map[d]) && map[d][id] === true);

export function dayStatus(habits, map, d) {
  const due = habits.filter(h => !h.arch && plannedOn(h, d));
  return { done: due.filter(h => doneOn(map, d, h.id)).length, planned: due.length };
}

// Runs of planned days that were done; a day the habit is not planned on is skipped,
// and today still open does not end the run.
export function streak(h, map, today) {
  let d = addDays(today, -730);
  if (h.from && h.from > d) d = h.from;
  let run = 0, best = 0;
  for (; d <= today; d = addDays(d, 1)) {
    if (!plannedOn(h, d)) continue;
    if (doneOn(map, d, h.id)) best = Math.max(best, ++run);
    else if (d < today) run = 0;
  }
  return { cur: run, best };
}

// 53 weeks, Monday to Sunday, ending with this week: 2 all done, 1 some, 0 none, null nothing planned (or to come).
export function yearGrid(habits, map, today) {
  const end = addDays(today, 6 - wd(today)), out = [];
  for (let d = addDays(end, -370); d <= end; d = addDays(d, 1)) {
    const s = d > today ? { planned: 0 } : dayStatus(habits, map, d);
    out.push({ d, lvl: !s.planned ? null : s.done >= s.planned ? 2 : s.done ? 1 : 0 });
  }
  return out;
}

// Store
const today = ctx => ds(ctx.now());
export const habits = ctx => cleanHabits(ctx.store.get('rout.habits'));
export function habitMap(ctx) {
  const m = ctx.store.get('rout.habitdays');
  return isObj(m) ? m : {};
}
export function saveHabit(ctx, { id, name, emoji, days }) {
  const list = habits(ctx), old = id && list.find(h => h.id === id);
  const h = cleanHabits([{ ...(old || {}), id: id || uid(), name, emoji, days, from: (old && old.from) || today(ctx) }])[0];
  if (!h) return null;
  ctx.store.set('rout.habits', old ? list.map(x => (x.id === h.id ? h : x)) : [...list, h]);
  return h;
}
export function setArchived(ctx, id, arch) {
  ctx.store.set('rout.habits', habits(ctx).map(h => (h.id === id ? { ...h, arch: !!arch } : h)));
}
export function deleteHabit(ctx, id) {
  ctx.store.set('rout.habits', habits(ctx).filter(h => h.id !== id));
  const m = habitMap(ctx), out = {};
  for (const [d, t] of Object.entries(m)) {
    if (!isObj(t)) continue;
    const { [id]: _, ...rest } = t;
    if (Object.keys(rest).length) out[d] = rest;
  }
  ctx.store.set('rout.habitdays', out);
}
export function toggleHabit(ctx, id, d) {
  const m = habitMap(ctx), t = { ...(isObj(m[d]) ? m[d] : {}) };
  if (t[id]) delete t[id]; else t[id] = true;
  const next = { ...m };
  if (Object.keys(t).length) next[d] = t; else delete next[d];
  ctx.store.set('rout.habitdays', next);
}
