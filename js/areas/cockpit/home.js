// Übersicht: the day as a dashboard. "Jetzt wichtig" first, then one tile per area
// with its own measure (rings, pill bars, a mini knowledge graph). Every figure
// names its source; each tile leads to its area for the details.
import { esc } from '../../core/html.js';
import { healthOf } from '../../core/fitbit.js';
import { glance } from '../body/glance.js';
import { glanceLine } from '../body/glanceview.js';
import { gcalOn, gcalTime } from './gcal.js';
import { dfmt, dshort, dayIdx, DAYS, DN, ds, monday } from '../../core/dates.js';
import { nowNext } from '../../core/schedule.js';
import * as db from './db.js';
import { netWorth, netWorthSeries, nextExams, currentDept, totals, filterTx, periodRange, logStats, hasProgress, dueTasks, daysUntil, gradeAvg, fmtDur, budgetRows, buckets, inRange, MONTHS } from './logic.js';
import { PREP, AGENT_STATUS, label } from './data.js';
import { banner, money, amountsShown, srcLine, common, target, today, onNavigateCommon, mountCommon, csvNote, newBtn, formIf, edInput } from './ui.js';
import { knowledgeBox, kbInput } from './knowledge.js';
import { ring, pills } from './charts.js';
import { graphData } from './graph.js';
import { brainHtml, cachedLayout, bindBrains } from './brain.js';
import { makeResolver } from './md.js';
import { icon } from './nav.js';
import { trainingSummary, recoverySummary, bodySummary, foodSummary, routinesSummary } from '../heute.js';
import { litres } from '../food/view.js';
import { SUPP_LABELS } from '../food/data.js';
import { DELOAD_RULES } from '../recovery/data.js';
import { fmtNum } from '../body/logic.js';
import { toGoal } from '../body/view.js';
import { weekLoad, muscleFigure } from '../training/muscles.js';
import { DEF } from '../training/plan-default.js';
import { scoreFor, history } from '../score/data.js';
import { scoreRing, fromLine, areaRows } from '../score/index.js';
import { habits, habitMap, plannedOn } from '../routines/habits.js';
import { habitBtn, habitsClick } from '../routines/habitsview.js';
import { focusDays, dayMinutes } from '../focus/logic.js';

export const inDays = n => (n === 0 ? 'heute' : n === 1 ? 'morgen' : n < 0 ? 'vorbei' : `in ${n} Tagen`);
export const fmtGrade = g => g.toFixed(Math.round(g * 100) % 10 ? 2 : 1).replace('.', ',');
const latest = items => items.map(i => i.upd).filter(Boolean).sort().pop() || null;
const srcOf = items => ['beispiel', 'notion', 'vault', 'csv', 'import'].find(s => items.some(i => i.src === s)) || 'manuell';
const safe = fn => { try { return fn(); } catch (e) { return null; } };
const row = (ic, title, line, href, att = false) => ({ ic, title, line, href, att });
const pct = (a, b) => (b > 0 ? Math.round(a / b * 100) : 0);

// What needs doing now, most urgent first; at most seven lines.
function agenda(ctx, t) {
  const now = ctx.now(), out = [];
  const rec = safe(() => recoverySummary(ctx)), bd = safe(() => bodySummary(ctx));
  const projs = db.list(ctx, 'project'), pt = db.list(ctx, 'ptask');
  const free = db.list(ctx, 'task').filter(x => !x.done && x.due && x.due <= t).map(x => ({ text: x.text, due: x.due, where: 'Aufgabe', href: '#aufgaben', overdue: x.due < t }));
  const due = [...dueTasks({ tasks: db.list(ctx, 'stask') }, projs.map(p => ({ ...p, tasks: pt.filter(x => x.proj === p.id) })), t, 0), ...free].sort((a, b) => (a.due < b.due ? -1 : a.due > b.due ? 1 : 0));
  const late = due.filter(x => x.overdue), todayDue = due.filter(x => !x.overdue);
  if (late.length) out.push(row('projects', late.length === 1 ? late[0].text : `${late.length} Aufgaben überfällig`, late.length === 1 ? `${late[0].where} · überfällig seit ${dfmt(late[0].due)}` : late.map(x => x.text).slice(0, 3).join(' · '), late[0].href, true));
  for (const a of db.list(ctx, 'agent').filter(x => x.status === 'fehlgeschlagen')) out.push(row('agents', `${a.name} fehlgeschlagen`, a.issues || 'Status manuell eingetragen', '#agents', true));
  for (const e of nextExams(db.list(ctx, 'exam'), t).filter(x => daysUntil(t, x.d) <= 3)) out.push(row('school', `Klassenarbeit ${e.subj} ${inDays(daysUntil(t, e.d))}`, `${dfmt(e.d)}${e.time ? ' · ' + e.time : ''} · Vorbereitung: ${label(PREP, e.prep)}`, '#ausbildung', daysUntil(t, e.d) <= 1 && e.prep !== 'fertig'));
  if (todayDue.length) out.push(row('projects', todayDue.length === 1 ? todayDue[0].text : `${todayDue.length} Aufgaben heute fällig`, todayDue.length === 1 ? `${todayDue[0].where} · heute fällig` : todayDue.map(x => x.text).slice(0, 3).join(' · '), todayDue[0].href));
  if (rec && !rec.ampel) out.push(row('recovery', 'Morgen-Check offen', 'Schlaf, Energie, Muskeln · 30 Sekunden', '#recovery'));
  else if (rec && rec.ampel && rec.ampel.key !== 'gruen') out.push(row('recovery', `Morgen-Check: ${rec.ampel.label}`, rec.ampel.advice, '#recovery', true));
  if (rec && rec.cycle && rec.cycle.deload) out.push(row('recovery', `Deload-Woche · RIR ${rec.cycle.main}`, DELOAD_RULES[0], '#recovery/zyklus'));
  if (rec && rec.suggest) out.push(row('recovery', 'Deload vorziehen?', 'Mehrere Anzeichen treffen zu', '#recovery/zyklus', true));
  const last = ctx.store.get('meta.lastBackup'), age = last ? daysUntil(last, t) : null;
  if (age === null || age > 14) out.push(row('settings', age === null ? 'Noch kein Backup' : `Letztes Backup vor ${age} Tagen`, 'Deine Daten liegen nur auf diesem Gerät', '#einstellungen', true));
  // The overview is only as fresh as the last import file from Claude.
  const ns = (db.getRaw(ctx, 'sources', {}) || {}).notion, nday = ns && /^\d{4}-\d{2}-\d{2}/.test(ns.at || '') ? String(ns.at).slice(0, 10) : null;
  if (nday && daysUntil(nday, t) > 7) out.push(row('import', `Notion-Stand vom ${dshort(nday)}`, 'Sag Claude „Life OS aktualisieren“ und spiel die neue Datei ein', '#import'));
  const fd = safe(() => foodSummary(ctx));
  if (fd && fd.snack) out.push(row('food', 'Vor dem Training: Kohlenhydrat-Snack', 'Dein Essen ist über 3 h her', '#ernaehrung'));
  if (fd && fd.dinner) out.push(row('food', 'Abendessen: 30–40 g Protein + Kohlenhydrate', 'Gerichte ansehen', '#ernaehrung'));
  if (fd && fd.mealprep) out.push(row('food', 'Heute Mealprep · Einkaufsliste prüfen', 'Abhaken, was fehlt', '#ernaehrung/einkauf'));
  if (bd && bd.quarter && bd.quarter.done < bd.quarter.total) out.push(row('health', `Quartals-Check fällig · ${bd.quarter.done}/${bd.quarter.total}`, 'Messen, Fotos, Tests abhaken', '#koerper'));
  const hs = healthOf(ctx.store);
  if (hs && hs.status === 'neu-verbinden') out.push(row('settings', 'Fitbit neu verbinden', 'Die Google-Anmeldung ist abgelaufen – ein Tipp in den Einstellungen', '#einstellungen', true));
  // Google Kalender: what is still ahead today
  const hm = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  for (const e of gcalOn(ctx, t).filter(e => !e.ganz && (e.e || e.s).slice(0, 10) === t ? (e.e || e.s).slice(11, 16) > hm : true).slice(0, 2)) out.push(row('calendar', e.t, [gcalTime(e, t), e.ort].filter(Boolean).join(' · '), '#kalender'));
  const { now: cur, next } = nowNext(now);
  if (cur) out.push(row('calendar', `Jetzt: ${cur.title}`, `bis ${cur.end}`, /^(Morgen|Abend)routine$/.test(cur.title) ? '#routinen/halterung' : '#routinen'));
  else if (next) out.push(row('calendar', `Als Nächstes: ${next.title}`, (next.day === DAYS[dayIdx(now)] ? '' : DN[next.day] + ' ') + next.start, '#routinen'));
  return [...out.filter(x => x.att), ...out.filter(x => !x.att)].slice(0, 7);
}
const agendaHtml = items => `<ul class="agenda">${items.map(x => `<li${x.att ? ' class="att"' : ''}><a class="rowlink" href="${esc(x.href)}">${icon(x.ic)}<span class="tx2"><b>${esc(x.title)}</b><small>${esc(x.line)}</small></span><span class="chev" aria-hidden="true">›</span></a></li>`).join('') || '<li class="done">Nichts Dringendes. ✓</li>'}</ul>`;

// One tile: title, the way to its area, the measure, and a foot with the source.
// HUD numbering of the tiles, like the readouts of a cockpit display.
const NUM = { agenda: '01', score: '02', money: '03', month: '04', train: '05', food: '06', recovery: '07', health: '08', school: '09', projects: '10', log: '11', agents: '12', pillars: '13', wissen: '14' };
const tile = (k, title, href, go, body, foot = '') => `<section class="w w-${k}" data-w="${k}" aria-labelledby="w-${k}"><div class="wh"><h2 id="w-${k}"><span class="wn" aria-hidden="true">${NUM[k] || ''}</span>${title}</h2>${href ? `<a class="wgo" href="${href}">${go} <span aria-hidden="true">›</span></a>` : ''}</div><div class="wb">${body}</div>${foot ? `<div class="wf">${foot}</div>` : ''}</section>`;

// Net worth over time as a soft line; the shape only, no amounts.
function spark(series) {
  if (series.length < 2) return '';
  const w = 300, h = 64, ys = series.map(p => p.c), lo = Math.min(...ys), hi = Math.max(...ys), span = hi - lo || 1;
  const pts = series.map((p, i) => [(i / (series.length - 1)) * w, h - 6 - ((p.c - lo) / span) * (h - 14)]);
  const line = pts.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`).join(' '), up = ys[ys.length - 1] >= ys[0];
  return `<svg class="spark" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" role="img" aria-label="Vermögensverlauf seit ${dshort(series[0].date)}: ${up ? 'gestiegen' : 'gesunken'}"><path class="sa" d="${line} L${w} ${h} L0 ${h} Z"/><path class="sl" d="${line}"/></svg>`;
}

// Tages-Score: the ring, the five areas, the week, today's focus and the habits due today.
function scoreTile(ctx, t) {
  const s = safe(() => scoreFor(ctx, t));
  if (!s) return tile('score', 'Tages-Score', '#score', 'Öffnen', '<p class="note">Keine Daten.</p>');
  const week = safe(() => history(ctx, t, 7)) || [], map = habitMap(ctx), due = habits(ctx).filter(h => !h.arch && plannedOn(h, t));
  const fmin = dayMinutes(focusDays(ctx)[t]);
  const wk = week.some(h => h.score !== null) ? pills(week.map(h => ({ label: dshort(h.day).replace(/\.$/, ''), long: dfmt(h.day), v: h.score || 0 })), { label: 'Tages-Score der letzten 7 Tage' }) : '';
  const hb = due.length ? `<div class="hbtns">${due.map(h => habitBtn(h, !!(map[t] && map[t][h.id]), t)).join('')}</div>` : `<p class="note"><a href="#routinen/gewohnheiten">Gewohnheiten anlegen ›</a></p>`;
  const body = `<div class="sgrid"><div class="sring">${scoreRing(s)}<p class="note">${fromLine(s)}</p></div>${areaRows(s, { bits: false })}
  <div class="sside">${wk}<p class="note">Fokus heute ${fmin} min <a href="#fokus">Timer ›</a></p>${hb}</div></div>`;
  return tile('score', 'Tages-Score', '#score', 'Details', body, 'aus Training, Recovery, Ernährung, Aufgaben, Fokus, Budget, Routinen und Gewohnheiten');
}

function moneyTile(ctx) {
  const acc = db.list(ctx, 'account'), nw = netWorth(acc);
  if (!acc.length) return tile('money', 'Gesamtvermögen', '#finanzen', 'Finanzen', `<b class="big">–</b><p class="note">Noch kein Konto eingetragen.</p>${newBtn('account', 'Konto hinzufügen', null, 'btn sm')}`);
  const body = `<b class="big">${money(nw.total, 'EUR', true)}</b><span class="sub">${acc.length} ${acc.length === 1 ? 'Konto' : 'Konten'}${nw.skipped.length ? ` · ohne ${esc(nw.skipped.join(', '))} (andere Währung)` : ''}</span>${spark(netWorthSeries(acc))}
  <ul class="mini">${acc.slice(0, 3).map(a => `<li><span class="nm">${esc(a.name)}${srcLine(a.src, a.asOf, ctx, { warnDays: 30 })}</span><b>${money(a.bal, a.cur, true)}</b></li>`).join('')}</ul>`;
  return tile('money', 'Gesamtvermögen', '#finanzen', 'Finanzen', body, acc.length > 3 ? `und ${acc.length - 3} weitere` : '');
}

function monthTile(ctx, t) {
  const r = periodRange('monat', t), cats = db.list(ctx, 'cat'), tx = filterTx(db.list(ctx, 'tx'), { range: r }), m = totals(tx, cats), mon = MONTHS[+t.slice(5, 7) - 1];
  const rows = budgetRows(db.budgets(ctx), tx, cats, r), plan = rows.reduce((a, x) => a + x.plan, 0), used = rows.reduce((a, x) => a + Math.max(0, x.actual), 0);
  // a planned budget (e.g. from Notion) is shown before the first booking of the month
  if (!tx.length) return tile('month', mon, '#finanzen', 'Buchungen', `${plan ? `<div class="wsplit">${ring(0, { label: 'Budget genutzt', value: '0 %', sub: 'vom Budget' })}<div class="kvs"><div><span>Budget</span><b>${money(plan, 'EUR', true)}</b></div></div></div>` : ''}<p class="note">Noch keine Buchungen in diesem Monat.</p>`);
  const g = plan ? ring(pct(used, plan), { label: 'Budget genutzt', value: `${pct(used, plan)} %`, sub: 'vom Budget' })
    : m.inc ? ring(pct(m.exp, m.inc), { label: 'Ausgegeben', value: `${pct(m.exp, m.inc)} %`, sub: 'der Einnahmen' }) : '';
  const body = `<div class="wsplit">${g}<div class="kvs"><div><span>Einnahmen</span><b>${money(m.inc, 'EUR', true)}</b></div><div><span>Ausgaben</span><b>${money(m.exp, 'EUR', true)}</b></div><div><span>Zurückgelegt</span><b>${money(m.save, 'EUR', true)}</b></div></div></div>${csvNote(ctx, tx)}`;
  return tile('month', mon, '#finanzen', 'Ausgaben', body, `aus ${tx.length} Buchungen${rows.some(x => x.over) ? ` · <span class="warnx">${rows.filter(x => x.over).length} Budget überschritten</span>` : ''}`);
}

function trainTile(ctx) {
  const tr = safe(() => trainingSummary(ctx.store, ctx.now())), rec = safe(() => recoverySummary(ctx)), cy = rec && rec.cycle;
  if (!tr) return tile('train', 'Training', '#training', 'Öffnen', '<p class="note">Keine Daten.</p>');
  const rest = tr.type === 'ruhe';
  const g = rest ? ring(100, { label: 'Training heute', value: 'Ruhe', sub: 'tag' }) : ring(pct(tr.done, tr.total), { label: 'Sätze heute', value: `${tr.done}/${tr.total}`, sub: 'Sätze' });
  const chips = `<span class="chip">${esc(rest ? 'Ruhetag' : tr.name)}</span>${cy ? `<span class="chip">${cy.deload ? `Deload-Woche · RIR ${cy.main}` : `Woche ${cy.week} · ${esc(cy.goal)} · RIR ${cy.main}`}</span>` : ''}`;
  const fig = safe(() => muscleFigure(weekLoad(ctx.store.get('train.plan') || DEF, ctx.store.get('train.sess', {}) || {}, ds(monday(ctx.now()))), { mini: true })) || '';
  return tile('train', 'Training', '#training', 'Öffnen', `<div class="wsplit tsplit"><div class="rings">${g}</div>${fig}</div><div class="chips">${chips}</div>`, `${rest ? 'Ruhetag' : `${tr.done}/${tr.total} Sätze`} · aus Training auf diesem Gerät`);
}

function foodTile(ctx) {
  const f = safe(() => foodSummary(ctx));
  if (!f) return tile('food', 'Ernährung', '#ernaehrung', 'Öffnen', '<p class="note">Keine Daten.</p>');
  const rings = ring(f.target ? pct(f.protein, f.target) : 0, { label: 'Protein heute', value: `${f.protein} g`, sub: f.target ? `von ${f.target} g` : 'Ziel fehlt' })
    + ring(pct(f.water, f.waterGoal), { label: 'Wasser heute', value: `${litres(f.water)} L`, sub: `von ${litres(f.waterGoal)} L` });
  const p = f.target ? `Protein ${f.protein} / ${f.target} g` : `Protein ${f.protein} g · Ziel fehlt`;
  const supps = f.due.total && f.due.done >= f.due.total ? 'Supps ✓' : `${SUPP_LABELS[f.due.group]} ${f.due.done}/${f.due.total}`;
  return tile('food', 'Ernährung', '#ernaehrung', 'Öffnen', `<div class="rings">${rings}</div><p class="note">${p} · Wasser ${litres(f.water)} / ${litres(f.waterGoal)} L · ${esc(supps)}</p>`, 'aus Ernährung auf diesem Gerät');
}

function recoveryTile(ctx) {
  const rec = safe(() => recoverySummary(ctx)), rt = safe(() => routinesSummary(ctx));
  if (!rec) return tile('recovery', 'Recovery', '#recovery', 'Öffnen', '<p class="note">Keine Daten.</p>');
  const g = rec.ampel ? `<div class="rings">${ring(pct(rec.sum, 15), { label: 'Morgen-Check', value: `${rec.sum}/15`, sub: rec.ampel.label })}</div>` : '';
  const head = rec.ampel ? `<p class="note">${rec.sum} von 15 · ${esc(rec.ampel.label)}</p>` : '<p class="note">Morgen-Check offen · Schlaf, Energie, Muskeln · 30 Sekunden</p>';
  const m = rec.mobility, chips = [m ? `<span class="chip${m.done ? '' : ' open'}">Mobility ${esc(m.routine)} · ${esc(m.name)} ${m.done ? '✓ erledigt' : 'offen'}</span>` : '',
    rt ? `<span class="chip">Morgen ${rt.morgen.done}/${rt.morgen.total}</span><span class="chip">Abend ${rt.abend.done}/${rt.abend.total}</span>` : ''].join('');
  const deload = rec.cycle && rec.cycle.deload ? `<ul class="rules">${DELOAD_RULES.map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : '';
  return tile('recovery', 'Recovery', '#recovery', 'Öffnen', `${g}${head}<div class="chips">${chips}</div>${deload}`, 'Morgen-Check, Mobility und Routinen von heute');
}

function healthTile(ctx) {
  const b = safe(() => bodySummary(ctx));
  if (!b) return tile('health', 'Gesundheit', '#koerper', 'Öffnen', '<p class="note">Keine Daten.</p>');
  const kg = b.kg ? `<b class="big">${fmtNum(b.kg.y)} kg</b><span class="sub">${esc(toGoal(b.kg.y))}</span>` : '<b class="big">–</b><p class="note">Gewicht fehlt · <a href="#koerper/messung">Messung eintragen ›</a></p>';
  const q = b.quarter;
  const fit = glanceLine(safe(() => glance(healthOf(ctx.store), ds(ctx.now()))));
  return tile('health', 'Gesundheit', '#koerper', 'Öffnen', `${kg}${fit ? `<p class="fitl">${esc(fit)}</p>` : ''}<p class="note">Quartals-Check ${esc(q.q.slice(5))} · ${q.done}/${q.total}</p>`, b.kg ? `Gewicht vom ${dfmt(b.kg.date)}` : '');
}

function schoolTile(ctx, t) {
  const exams = db.list(ctx, 'exam'), next = nextExams(exams, t), d = currentDept(db.list(ctx, 'dept'), t), avg = gradeAvg(exams);
  const n = next.length ? daysUntil(t, next[0].d) : null;
  const count = n === null ? '' : `<div class="count">${n <= 1 ? `<b>${inDays(n)}</b>` : `<b>${n}</b><span>Tage</span>`}<small>bis ${esc(next[0].subj)}</small></div>`;
  const list = next.length ? `<ul class="mini">${next.map(e => `<li><span class="nm"><b>${esc(e.subj)}</b><small>${dfmt(e.d)}${e.time ? ' · ' + e.time : ''} · ${esc(label(PREP, e.prep))}</small></span><span class="pill${daysUntil(t, e.d) <= 3 ? ' hot' : ''}">${inDays(daysUntil(t, e.d))}</span></li>`).join('')}</ul>` : '<p class="note">Keine Klassenarbeiten eingetragen.</p>';
  const meta = [d ? `Abteilung ${esc(d.name)}` : 'Keine aktuelle Abteilung', avg ? `Schnitt ${fmtGrade(avg)}` : ''].filter(Boolean).join(' · ');
  return tile('school', 'Arbeit &amp; Lernen', '#ausbildung', 'Öffnen', `${count}${list}<p class="note">${meta}</p>`, exams.length ? srcLine(srcOf(exams), latest(exams), ctx, { label: 'aktualisiert' }) : '');
}

function projectsTile(ctx, t) {
  const ps = db.list(ctx, 'project').filter(p => p.status === 'aktiv'), pt = db.list(ctx, 'ptask');
  const step = p => { const o = pt.filter(x => x.proj === p.id && !x.done).sort((a, b) => ((a.due || '9') < (b.due || '9') ? -1 : 1))[0]; return o ? `Nächster Schritt: ${o.text}${o.due ? ` (${o.due < t ? 'überfällig' : dfmt(o.due)})` : ''}` : p.goal ? `Ziel: ${p.goal}` : 'Kein nächster Schritt eingetragen'; };
  const body = ps.length ? `<ul class="plist">${ps.map(p => `<li><a href="#projekte/p-${esc(p.id)}">${hasProgress(p) ? ring(p.prog, { label: p.name, value: `${p.prog} %`, sub: 'Fortschritt', small: true }) : '<span class="pdot" aria-hidden="true"></span>'}<span class="tx2"><b>${esc(p.name)}</b><small>${esc(step(p))}</small></span></a></li>`).join('')}</ul>` : '<p class="note">Keine aktiven Projekte.</p>';
  return tile('projects', 'Aktive Projekte', '#projekte', 'Projekte', body, ps.length ? srcLine(srcOf(ps), latest(ps), ctx, { label: 'aktualisiert' }) : '');
}

function logTile(ctx, t) {
  const r = periodRange('monat', t), log = db.list(ctx, 'log'), l = logStats(log, { range: r }), mon = MONTHS[+t.slice(5, 7) - 1];
  const weeks = buckets(r).map(b => ({ label: b.label, long: b.long, v: log.filter(e => inRange(e.d, b)).reduce((a, e) => a + e.min, 0) }));
  const body = `<b class="big">${fmtDur(l.min)}</b><span class="sub">Arbeitsstunden ${mon} · Gewinn ${money(l.profit, 'EUR', true)}</span>${l.n ? pills(weeks, { label: `Stunden je Woche im ${mon}`, fmt: fmtDur }) : '<p class="note">Noch keine Einträge in diesem Monat.</p>'}`;
  return tile('log', 'Business Log', '#business-log', 'Öffnen', body, `${l.n} ${l.n === 1 ? 'Eintrag' : 'Einträge'}${l.n ? ' · ' + srcLine(srcOf(log), latest(log), ctx, { label: 'aktualisiert' }) : ''}`);
}

function agentsTile(ctx) {
  const ags = db.list(ctx, 'agent'), counts = AGENT_STATUS.map(([k, l]) => [k, l, ags.filter(a => a.status === k).length]).filter(x => x[2]);
  const body = ags.length ? `<ul class="stat">${counts.map(([k, l, n]) => `<li class="st-${k}"><i aria-hidden="true"></i><b>${n}</b><span>${esc(l)}</span></li>`).join('')}</ul>
  <ul class="mini">${ags.slice(0, 3).map(a => `<li><span class="nm">${esc(a.name)}${srcLine(a.src, a.asOf, ctx)}</span>${a.status === 'fehlgeschlagen' ? '<span class="pill late">fehlgeschlagen</span>' : `<span class="pill mute">${esc(label(AGENT_STATUS, a.status))}</span>`}</li>`).join('')}</ul>` : '<p class="note">Noch keine Agents eingetragen.</p>';
  return tile('agents', 'KI-Agents', '#agents', 'Öffnen', body, 'nicht verbunden · Status manuell gepflegt');
}

// The weekly check-in of the five pillars (from Notion): a ring per pillar, the average, last week for comparison.
const PILLARS = [['koerper', 'Körper'], ['karriere', 'Karriere'], ['business', 'Business'], ['fokus', 'Fokus'], ['netzwerk', 'Netzwerk']];
const avgOf = c => { const v = PILLARS.map(([k]) => c[k]).filter(x => x != null); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null; };
const one = v => v.toFixed(1).replace('.', ',');
function pillarsTile(ctx) {
  const all = db.list(ctx, 'pillar').sort((a, b) => (a.d < b.d ? -1 : 1)), last = all[all.length - 1], prev = all[all.length - 2];
  if (!last) return tile('pillars', 'Fünf Säulen', '#import', 'Import', '<p class="note">Noch kein Check-in. Trag sonntags deine fünf Werte in Notion ein – die nächste Import-Datei bringt sie mit.</p>');
  const avg = avgOf(last), pavg = prev ? avgOf(prev) : null;
  const rings = PILLARS.filter(([k]) => last[k] != null).map(([k, l]) => `<div class="pr">${ring(last[k] * 10, { label: l, value: String(last[k]), sub: 'von 10' })}<span>${l}</span></div>`).join('');
  return tile('pillars', 'Fünf Säulen', '#import', 'Import', `<div class="prings">${rings}</div>${avg != null ? `<p class="note">Ø ${one(avg)} von 10${pavg != null ? ` · Vorwoche ${one(pavg)}` : ''}</p>` : ''}${last.note ? `<p class="note">${esc(last.note)}</p>` : ''}`,
    `${last.week ? esc(last.week) + ' · ' : ''}${srcLine(last.src, last.d, ctx, { label: 'Check-in' })}`);
}

function wissenTile(ctx) {
  const notes = db.list(ctx, 'note');
  if (!notes.length) return tile('wissen', 'Wissen', '#wissen', 'Öffnen', '<p class="note">Noch keine Notizen – schreib die erste oder importiere deinen Obsidian-Vault.</p>');
  // the knowledge as a small turning brain; the whole picture opens the Wissen tab
  const g = graphData(notes, makeResolver(notes, db.getRaw(ctx, 'vatt', []) || [])), n = g.links.length;
  return tile('wissen', 'Wissen', '#wissen', 'Gehirn', `<a class="brainlink" href="#wissen" aria-label="Wissensnetz öffnen: ${notes.length} ${notes.length === 1 ? 'Notiz' : 'Notizen'}, ${n} ${n === 1 ? 'Verbindung' : 'Verbindungen'}">${brainHtml('mini', g, cachedLayout(g), { mini: true })}</a><span class="sub">${notes.length} ${notes.length === 1 ? 'Notiz' : 'Notizen'} · ${n} ${n === 1 ? 'Verbindung' : 'Verbindungen'}</span>`);
}

const greet = h => (h < 11 ? 'Guten Morgen' : h < 18 ? 'Guten Tag' : 'Guten Abend');
export function render(route, ctx) {
  const t = today(ctx), now = ctx.now(), items = agenda(ctx, t);
  const emptyAll = !db.isDemo(ctx) && !['account', 'tx', 'exam', 'log', 'note', 'agent', 'dept'].some(n => db.list(ctx, n).length);
  const intro = emptyAll ? `<section class="ccard intro"><b>Life OS ist noch leer.</b><p>Sag Claude „Life OS aktualisieren“: Aus Notion und Obsidian entsteht eine Import-Datei, die du unter Import einspielst. Oder sieh dir erst alles mit Beispieldaten an – deine echten Einträge bleiben davon getrennt.</p><div class="tools"><a class="btn pri" href="#import">Datei importieren</a><button class="btn" type="button" data-a="demostart">Beispieldaten ansehen</button></div></section>` : '';
  const dateLine = now.toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  return `${banner(ctx)}<div class="hero dhead"><div><p class="k">${dateLine}</p><h1>${greet(now.getHours())}</h1><p class="m">${items.length ? `${items.length} ${items.length === 1 ? 'Punkt steht' : 'Punkte stehen'} an.` : 'Heute ist nichts Dringendes offen.'}</p>
  <p class="hudl"><i aria-hidden="true"></i>System bereit · ${ctx.store.get('sync.last') ? `abgeglichen ${new Date(ctx.store.get('sync.last')).toTimeString().slice(0, 5)}` : 'alle Daten lokal'} · Stand ${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}</p></div>
  <button class="btn sm" type="button" data-a="shown" aria-pressed="${amountsShown()}">${amountsShown() ? 'Beträge verbergen' : 'Beträge zeigen'}</button></div>${intro}${formIf(ctx, 'account')}
  <div class="bento">${tile('agenda', 'Jetzt wichtig', '', '', agendaHtml(items))}${scoreTile(ctx, t)}${moneyTile(ctx)}${monthTile(ctx, t)}${trainTile(ctx)}${foodTile(ctx)}${recoveryTile(ctx)}${healthTile(ctx)}${schoolTile(ctx, t)}${projectsTile(ctx, t)}${logTile(ctx, t)}${agentsTile(ctx)}${pillarsTile(ctx)}${wissenTile(ctx)}</div>
  ${formIf(ctx, 'note')}${knowledgeBox(ctx, { id: 'home' })}`;
}
export function onClick(e, route, ctx) {
  const t = target(e);
  if (t && t.dataset.a === 'habit') { habitsClick(t, ctx); ctx.rerender(); return; }
  if (t) common(t, ctx);
}
// Forms on this page (first account, a note from the knowledge box) and the box's search.
export function onInput(e, route, ctx) { if (!kbInput(e.target, ctx)) edInput(e.target); }
export function onChange(e) { edInput(e.target); }
export function onNavigate() { onNavigateCommon(); }
export function mount(root) { mountCommon(); if (root) bindBrains(root); }
