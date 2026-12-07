// Fokus page: choose Pomodoro or a free length, what it is for, start. The countdown
// updates every second without redrawing; a finished phase is saved, beeps and redraws.
import { esc } from '../../core/html.js';
import { ds, addDays, dayIdx } from '../../core/dates.js';
import { mss, beep, unlockAudio, keepAwake } from '../../core/guided.js';
import { seg } from '../cockpit/ui.js';
import * as db from '../cockpit/db.js';
import { POMO, KINDS, newRun, left, advance, nextWork, cancel, pauseRun, resumeRun, paused, focusDays, addSession, getRun, setRun, dayMinutes, weekMinutes, byRef, focusStreak } from './logic.js';

// Screen-only: the form as typed.
const draft = { mode: 'pomo', min: 50, kind: 'lernen', ref: '', note: '' };
let tickInt = null;
const nowMs = ctx => ctx.now().getTime();
const hhmm = ms => { const d = new Date(ms); return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'); };
const fmtMin = m => (m >= 60 ? `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')} min` : `${m} min`);

// Saves every phase that ended (also while the app was closed); true when something changed.
export function catchUp(ctx) {
  const r = getRun(ctx);
  if (!r) return false;
  const a = advance(r, nowMs(ctx));
  if (!a.sessions.length && a.run && a.run.phase === r.phase) return false;
  a.sessions.forEach(s => addSession(ctx, s));
  setRun(ctx, a.run);
  return true;
}

export function focusChip(ctx) {
  const r = getRun(ctx);
  if (!r) return '';
  const t = r.phase === 'work' && !paused(r) ? `Fokus bis ${hhmm(nowMs(ctx) + left(r, nowMs(ctx)) * 1000)}` : r.phase === 'work' ? 'Fokus pausiert' : r.phase === 'break' ? 'Fokus · Pause' : 'Fokus · weiter?';
  return `<a class="fchip" href="#fokus">${esc(t)}</a>`;
}

const kindName = k => (KINDS.find(x => x[0] === k) || KINDS[2])[1];
// "Lernen · Mathe", "Projekt · Shop" – or the kind alone when nothing more was chosen.
function label(ctx, kind, ref) {
  const p = kind === 'projekt' && ref ? db.find(ctx, 'project', ref) : null, name = p ? p.name : kind === 'projekt' ? '' : ref;
  return name ? `${kindName(kind)} · ${name}` : kindName(kind);
}
const tage = n => `${n} ${n === 1 ? 'Tag' : 'Tage'}`;

function subjects(ctx) {
  const s = new Set([...db.list(ctx, 'exam'), ...db.list(ctx, 'stask')].map(x => x.subj).filter(Boolean));
  return [...s].sort((a, b) => a.localeCompare(b));
}

function runBox(ctx, r) {
  const now = nowMs(ctx), what = `${esc(label(ctx, r.kind, r.ref))}${r.note ? ` · ${esc(r.note)}` : ''}`;
  const phase = r.phase === 'work' ? (r.mode === 'pomo' ? `Fokus · Runde ${r.round}` : 'Fokus') : r.phase === 'break' ? (r.planMin === POMO.long ? 'Lange Pause' : 'Pause') : 'Pause vorbei';
  const btns = r.phase === 'work'
    ? `<button class="btn pri" type="button" data-a="${paused(r) ? 'fresume' : 'fpause'}">${paused(r) ? 'Weiter' : 'Pause'}</button><button class="btn" type="button" data-a="fcancel">Abbrechen</button>`
    : r.phase === 'break'
      ? '<button class="btn pri" type="button" data-a="fnext">Pause überspringen</button><button class="btn" type="button" data-a="fend">Beenden</button>'
      : '<button class="btn pri" type="button" data-a="fnext">Nächste Runde</button><button class="btn" type="button" data-a="fend">Beenden</button>';
  return `<div class="ccard ftimer${r.phase === 'work' ? '' : ' brk'}"><p class="k">${phase}</p><b class="fbig" data-left aria-live="off">${r.phase === 'wait' ? '0:00' : mss(left(r, now))}</b>
  <p class="note">${what}</p><div class="tools">${btns}</div>${r.phase === 'work' && r.mode === 'pomo' ? '<p class="note">Nach 25 Minuten 5 Minuten Pause, nach der vierten Runde 15.</p>' : ''}</div>`;
}

function startForm(ctx) {
  const projects = db.list(ctx, 'project').filter(p => p.status !== 'abgeschlossen');
  const ref = draft.kind === 'lernen'
    ? `<label class="full"><span>Fach oder Thema</span><input class="tx" data-f="ref" list="fsubj" value="${esc(draft.ref)}" maxlength="80" placeholder="z. B. Mathe"><datalist id="fsubj">${subjects(ctx).map(s => `<option value="${esc(s)}">`).join('')}</datalist></label>`
    : draft.kind === 'projekt'
      ? `<label class="full"><span>Projekt</span><select class="tx" data-f="ref">${projects.length ? '' : '<option value="">Noch kein Projekt</option>'}${projects.map(p => `<option value="${esc(p.id)}"${p.id === draft.ref ? ' selected' : ''}>${esc(p.name)}</option>`).join('')}</select></label>`
      : '';
  return `<div class="ccard"><h2>Neue Fokuszeit</h2>
  ${seg('fmode', [['pomo', 'Pomodoro 25 / 5'], ['free', 'Frei']], draft.mode)}
  <div class="fg">${draft.mode === 'free' ? `<label><span>Minuten</span><input class="tx" type="number" inputmode="numeric" min="15" max="180" step="5" data-f="min" value="${esc(draft.min)}"></label>` : ''}
  <div class="full"><span class="fgl">Wofür</span>${seg('fkind', KINDS, draft.kind)}</div>${ref}
  <label class="full"><span>Notiz</span><input class="tx" data-f="note" value="${esc(draft.note)}" maxlength="200" placeholder="optional"></label></div>
  <div class="tools"><button class="btn pri" type="button" data-a="fstart">Start</button></div></div>`;
}

function stats(ctx) {
  const m = focusDays(ctx), t = ds(ctx.now()), mon = addDays(t, -dayIdx(ctx.now()));
  const today = m[t] || [], refs = byRef(m, mon, t);
  return `<section class="blk"><div class="bh"><h2>Deine Fokuszeit</h2><p>auf diesem Gerät und deinem Server</p></div>
  <div class="ccard"><div class="kvs"><div><span>Heute</span><b>${fmtMin(dayMinutes(today))}</b></div><div><span>Diese Woche</span><b>${fmtMin(weekMinutes(m, mon))}</b></div><div><span>Serie</span><b>${tage(focusStreak(m, t))}</b></div></div>
  ${refs.length ? `<h3>Diese Woche nach Thema</h3><ul class="mini">${refs.map(x => `<li><span class="nm">${esc(label(ctx, x.kind, x.ref))}</span><b>${fmtMin(x.min)}</b></li>`).join('')}</ul>` : ''}
  ${today.length ? `<h3>Heute</h3><ul class="mini">${today.map(s => `<li><span class="nm">${esc(s.start)} · ${esc(label(ctx, s.kind, s.ref))}${s.note ? ` · ${esc(s.note)}` : ''}</span><b>${fmtMin(s.min)}</b></li>`).join('')}</ul>` : '<p class="note">Heute noch keine Fokuszeit.</p>'}
  <p class="note">Fokuszeit zählt im Tages-Score bei Produktivität, Lernen und Projekte auch bei Lernen &amp; Karriere. <a href="#score">Tages-Score ›</a></p></div></section>`;
}

export function render(route, ctx) {
  catchUp(ctx);
  const r = getRun(ctx);
  return `<div class="hero" style="grid-template-columns:1fr"><div><p class="k">Planen</p><h1>Fokus</h1><p class="m">Eine Sache, ohne Ablenkung. Der Timer läuft weiter, wenn du die App schließt.</p></div></div>
  <section class="blk">${r ? runBox(ctx, r) : startForm(ctx)}</section>${stats(ctx)}`;
}

export function onClick(e, route, ctx) {
  const t = e.target.closest && e.target.closest('[data-a]');
  if (!t) return;
  const a = t.dataset.a, r = getRun(ctx), now = nowMs(ctx);
  if (a === 'fmode' && (t.dataset.v === 'pomo' || t.dataset.v === 'free')) draft.mode = t.dataset.v;
  else if (a === 'fkind' && KINDS.some(k => k[0] === t.dataset.v)) { draft.kind = t.dataset.v; draft.ref = ''; }
  else if (a === 'fstart' && !r) {
    unlockAudio();
    let ref = draft.ref;
    if (draft.kind === 'projekt' && !ref) { const p = db.list(ctx, 'project').find(x => x.status !== 'abgeschlossen'); ref = p ? p.id : ''; }
    setRun(ctx, newRun({ ...draft, ref, min: Math.max(15, Math.min(180, +draft.min || 50)) }, now));
  } else if (a === 'fpause' && r) setRun(ctx, pauseRun(r, now));
  else if (a === 'fresume' && r) setRun(ctx, resumeRun(r, now));
  else if (a === 'fnext' && r) { unlockAudio(); setRun(ctx, nextWork(r, now)); }
  else if (a === 'fend') setRun(ctx, null);
  else if (a === 'fcancel' && r) {
    const s = cancel(r, now);
    if (s) addSession(ctx, s);
    setRun(ctx, null);
    ctx.toast(s ? 'Gespeichert' : 'Abgebrochen', s ? `${s.min} min Fokus` : 'Unter 5 Minuten wird nichts gespeichert.');
  } else return;
  ctx.rerender();
}
export function onInput(e) {
  const f = e.target && e.target.dataset && e.target.dataset.f;
  if (f && f in draft) draft[f] = e.target.value;
}
export const onChange = onInput;

export function mount(root, route, ctx) {
  clearInterval(tickInt);
  const r = getRun(ctx);
  keepAwake(!!(r && r.phase === 'work' && !paused(r)));
  if (!r) return;
  tickInt = setInterval(() => {
    if (catchUp(ctx)) { beep(); ctx.rerender(); return; }
    const cur = getRun(ctx), el = root.querySelector('[data-left]');
    if (cur && el) el.textContent = mss(left(cur, nowMs(ctx)));
  }, 1000);
}
export function onNavigate() { clearInterval(tickInt); tickInt = null; keepAwake(false); }
export function reload() {}
