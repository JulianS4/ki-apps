// Gewohnheiten tab in Routinen: today's ticks, streaks, a 30-day strip per habit,
// the year grid, and a small form to add or edit a habit.
import { esc } from '../../core/html.js';
import { ds, dfmt, DN, DAYS, addDays } from '../../core/dates.js';
import { habits, habitMap, plannedOn, dayStatus, streak, yearGrid, saveHabit, setArchived, deleteHabit, toggleHabit } from './habits.js';

// Screen-only state.
const st = { form: null, name: '', emoji: '', days: [], del: null, arch: false };
const ALL = [0, 1, 2, 3, 4, 5, 6];

const daysText = h => (h.days.length === 7 ? 'täglich' : h.days.map(i => DN[DAYS[i]]).join(', '));
const tage = n => `${n} ${n === 1 ? 'Tag' : 'Tage'}`;

// A tick button for one habit on one day; also used by the overview tile.
export const habitBtn = (h, on, d) => `<button type="button" class="hbtn${on ? ' on' : ''}" data-a="habit" data-id="${esc(h.id)}" data-d="${d}" aria-pressed="${on}">${h.emoji ? `<span aria-hidden="true">${esc(h.emoji)}</span>` : ''}${esc(h.name)}</button>`;

function strip(h, map, t) {
  let out = '';
  for (let i = 29; i >= 0; i--) {
    const d = addDays(t, -i), plan = plannedOn(h, d), on = !!(map[d] && map[d][h.id]);
    out += `<i class="${on ? 'on' : plan ? (d < t ? 'miss' : '') : 'off'}" title="${esc(dfmt(d))}"></i>`;
  }
  return `<div class="hstrip" aria-hidden="true">${out}</div>`;
}

function row(h, map, t) {
  const s = streak(h, map, t), on = !!(map[t] && map[t][h.id]), due = plannedOn(h, t);
  return `<li class="hrow"><div class="hhead">${due ? habitBtn(h, on, t) : `<span class="hbtn off">${h.emoji ? `<span aria-hidden="true">${esc(h.emoji)}</span>` : ''}${esc(h.name)}</span>`}
  <span class="hs"><b>${tage(s.cur)}</b> · beste ${s.best}</span></div>
  <p class="note">${esc(daysText(h))}${due ? '' : ' · heute frei'}</p>${strip(h, map, t)}
  <div class="tools"><button class="ed" type="button" data-a="hedit" data-id="${esc(h.id)}">Bearbeiten</button><button class="ed" type="button" data-a="harch" data-id="${esc(h.id)}">Archivieren</button></div></li>`;
}

function grid(list, map, t) {
  const cells = yearGrid(list, map, t);
  return `<div class="hgrid" role="img" aria-label="Die letzten 12 Monate: dunkel alle Gewohnheiten erledigt, halb einige, hell keine">${cells.map(c => `<i class="l${c.lvl === null ? 'n' : c.lvl}" title="${esc(dfmt(c.d))}"></i>`).join('')}</div>
  <p class="note hleg"><i class="l2"></i> alle erledigt <i class="l1"></i> einige <i class="l0"></i> keine <i class="ln"></i> nichts geplant</p>`;
}

function form() {
  const id = st.form === 'new' ? '' : st.form;
  return `<div class="ses hform"><h2>${id ? 'Gewohnheit bearbeiten' : 'Neue Gewohnheit'}</h2>
  <div class="fg"><label class="full"><span>Name</span><input class="tx" data-hf="name" maxlength="60" value="${esc(st.name)}" placeholder="z. B. 20 Minuten lesen"></label>
  <label><span>Emoji</span><input class="tx" data-hf="emoji" maxlength="4" value="${esc(st.emoji)}" placeholder="optional"></label></div>
  <p class="fgl">An welchen Tagen? <small>keiner gewählt = täglich</small></p>
  <div class="seg hdays" role="group">${ALL.map(i => `<button type="button" data-a="hday" data-v="${i}" aria-pressed="${st.days.includes(i)}"${st.days.includes(i) ? ' class="on"' : ''}>${DN[DAYS[i]]}</button>`).join('')}</div>
  <div class="tools">${id ? `<button class="btn red" type="button" data-a="hdel" data-id="${esc(id)}">${st.del === id ? 'Sicher? Haken werden mit gelöscht' : 'Löschen'}</button>` : ''}<button class="btn" type="button" data-a="hcancel">Abbrechen</button><button class="btn pri" type="button" data-a="hsave">Speichern</button></div></div>`;
}

export function habitsView(ctx) {
  const t = ds(ctx.now()), all = habits(ctx), list = all.filter(h => !h.arch), arch = all.filter(h => h.arch), map = habitMap(ctx), s = dayStatus(list, map, t);
  const body = list.length
    ? `<ul class="hlist">${list.map(h => row(h, map, t)).join('')}</ul>`
    : '<p class="note">Noch keine Gewohnheit. Leg eine an – z. B. „Lesen“, „Kein Handy nach 22 Uhr“ oder „Dehnen“.</p>';
  const archived = arch.length ? `<details class="ses"${st.arch ? ' open' : ''}><summary data-a="harchopen"><b>Archiviert</b><span>${arch.length}</span></summary><ul class="list">${arch.map(h => `<li class="hrow"><span>${esc(h.name)} · beste Serie ${streak(h, map, t).best}</span><button class="ed" type="button" data-a="hunarch" data-id="${esc(h.id)}">Zurückholen</button></li>`).join('')}</ul></details>` : '';
  return `<div class="hero" style="grid-template-columns:1fr"><div><p class="k">${esc(dfmt(t))}</p><h1>Gewohnheiten</h1><p class="m">${s.planned ? `Heute ${s.done} von ${s.planned} erledigt.` : 'Heute ist nichts geplant.'}</p></div></div>
  ${st.form ? form() : '<div class="tools"><button class="btn pri" type="button" data-a="hnew">Neue Gewohnheit</button></div>'}
  ${body}
  ${list.length ? `<section class="blk"><h2>Die letzten 12 Monate</h2>${grid(list, map, t)}</section>` : ''}${archived}
  <p class="note">Gewohnheiten zählen im <a href="#score">Tages-Score</a> bei Disziplin.</p>`;
}

function open(h) {
  st.form = h ? h.id : 'new';
  st.name = h ? h.name : '';
  st.emoji = h ? h.emoji : '';
  st.days = h && h.days.length < 7 ? [...h.days] : [];
  st.del = null;
}

// Clicks on this tab (and the habit ticks elsewhere); true when handled.
export function habitsClick(t, ctx) {
  const a = t.dataset.a, id = t.dataset.id, find = () => habits(ctx).find(h => h.id === id);
  if (a === 'habit' && id) { toggleHabit(ctx, id, /^\d{4}-\d{2}-\d{2}$/.test(t.dataset.d || '') ? t.dataset.d : ds(ctx.now())); return true; }
  if (a === 'hnew') open(null);
  else if (a === 'hedit' && find()) open(find());
  else if (a === 'hcancel') st.form = null;
  else if (a === 'hday') { const i = +t.dataset.v; st.days = st.days.includes(i) ? st.days.filter(x => x !== i) : [...st.days, i].sort(); }
  else if (a === 'hsave') {
    if (!st.name.trim()) { ctx.toast('Name fehlt', 'Gib der Gewohnheit einen Namen.'); return true; }
    saveHabit(ctx, { id: st.form === 'new' ? undefined : st.form, name: st.name, emoji: st.emoji, days: st.days });
    st.form = null;
  } else if (a === 'harch' && id) setArchived(ctx, id, true);
  else if (a === 'hunarch' && id) setArchived(ctx, id, false);
  else if (a === 'harchopen') { st.arch = !st.arch; }
  else if (a === 'hdel' && id) {
    if (st.del === id) { deleteHabit(ctx, id); st.form = null; st.del = null; } else st.del = id;
  } else return false;
  return true;
}
export function habitsInput(e) {
  const k = e.target && e.target.dataset && e.target.dataset.hf;
  if (k === 'name' || k === 'emoji') { st[k] = e.target.value; return true; }
  return false;
}
export function habitsLeave() { st.form = null; st.del = null; }
