// Fokus-Timer: Pomodoro (25 / 5, a long break after four rounds) or a free length.
// The running timer lives in focus.run (this device only) as timestamps, so it keeps
// going while the app is closed; advance() catches up when it opens again.
// Finished work phases are sessions in focus.days ({ day: [session] }, synced).
import { ds, addDays } from '../../core/dates.js';
import { clockStart, clockElapsed, clockPause, clockResume } from '../../core/guided.js';

export const POMO = { work: 25, short: 5, long: 15, rounds: 4 };
export const KINDS = [['lernen', 'Lernen'], ['projekt', 'Projekt'], ['sonst', 'Sonstiges']];
const MIN_KEEP = 5;
const isObj = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const hhmm = ms => { const d = new Date(ms); return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'); };

export function newRun({ mode, min, kind, ref = '', note = '' }, now) {
  const free = mode === 'free', len = free ? Math.max(1, Math.min(180, Math.round(+min) || 25)) : POMO.work;
  return { id: 'f' + now.toString(36), mode: free ? 'free' : 'pomo', phase: 'work', round: 1, planMin: len, workMin: len, clock: clockStart(now), kind: KINDS.some(k => k[0] === kind) ? kind : 'sonst', ref: String(ref || '').slice(0, 80), note: String(note || '').slice(0, 200) };
}

export const left = (r, now) => (r.phase === 'wait' ? 0 : Math.max(0, r.planMin * 60 - clockElapsed(r.clock, now)));

const session = (r, min) => ({ id: `${r.id}-${r.round}`, day: ds(new Date(r.clock.startedAt)), start: hhmm(r.clock.startedAt), min, kind: r.kind, ref: r.ref, note: r.note });

// Moves the run past every phase that has ended by `now`.
export function advance(run, now) {
  const sessions = [];
  let r = run;
  while (r && r.phase !== 'wait') {
    const over = clockElapsed(r.clock, now) - r.planMin * 60;
    if (over < 0) break;
    const end = now - over * 1000;
    if (r.phase === 'work') {
      sessions.push(session(r, r.planMin));
      r = r.mode === 'free' ? null : { ...r, phase: 'break', planMin: r.round % POMO.rounds === 0 ? POMO.long : POMO.short, clock: clockStart(end) };
    } else r = { ...r, phase: 'wait', round: r.round + 1, clock: clockStart(end) };
  }
  return { sessions, run: r };
}

// From a break (skipped) or the wait: the next work phase starts now.
export function nextWork(r, now) {
  return { ...r, phase: 'work', round: r.phase === 'break' ? r.round + 1 : r.round, planMin: r.workMin, clock: clockStart(now) };
}

export function cancel(r, now) {
  if (r.phase !== 'work') return null;
  const m = Math.floor(clockElapsed(r.clock, now) / 60);
  return m >= MIN_KEEP ? session(r, Math.min(m, r.planMin)) : null;
}
export const pauseRun = (r, now) => ({ ...r, clock: clockPause(r.clock, now) });
export const resumeRun = (r, now) => ({ ...r, clock: clockResume(r.clock, now) });
export const paused = r => !!(r && r.clock && r.clock.pausedAt != null);

// Store
export function focusDays(ctx) {
  const m = ctx.store.get('focus.days'), out = {};
  if (!isObj(m)) return out;
  for (const [d, list] of Object.entries(m)) if (Array.isArray(list)) out[d] = list.filter(s => isObj(s) && typeof s.id === 'string' && typeof s.min === 'number' && s.min > 0);
  return out;
}
export function addSession(ctx, s) {
  const m = focusDays(ctx), list = m[s.day] || [];
  if (list.some(x => x.id === s.id)) return false;
  const { day, ...rest } = s;
  return ctx.store.set('focus.days', { ...m, [day]: [...list, rest] });
}
export function getRun(ctx) {
  const r = ctx.store.get('focus.run');
  return isObj(r) && ['work', 'break', 'wait'].includes(r.phase) && isObj(r.clock) && typeof r.clock.startedAt === 'number' && r.planMin > 0 ? r : null;
}
export const setRun = (ctx, r) => (r ? ctx.store.set('focus.run', r) : ctx.store.remove('focus.run'));

export const dayMinutes = list => (list || []).reduce((a, s) => a + s.min, 0);
export function weekMinutes(map, mon) {
  let n = 0;
  for (let i = 0; i < 7; i++) n += dayMinutes(map[addDays(mon, i)]);
  return n;
}
export function byRef(map, from, to) {
  const acc = new Map();
  for (const [d, list] of Object.entries(map)) {
    if (d < from || d > to) continue;
    for (const s of list) { const k = s.kind + '\u0000' + (s.ref || ''); acc.set(k, (acc.get(k) || 0) + s.min); }
  }
  return [...acc].map(([k, min]) => { const [kind, ref] = k.split('\u0000'); return { kind, ref, min }; }).sort((a, b) => b.min - a.min);
}
export function focusStreak(map, today) {
  let d = dayMinutes(map[today]) > 0 ? today : addDays(today, -1), n = 0;
  while (dayMinutes(map[d]) > 0) { n++; d = addDays(d, -1); }
  return n;
}
