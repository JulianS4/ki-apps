// Fitbit at a glance on Gesundheit: three cards – Schlaf, Erholung, Bewegung – each with a big
// number, a word against your normal and a small graph. Pure HTML/SVG strings (Paket 7).
import { esc } from '../../core/html.js';
import { dfmt, dshort, DN, DAYS, dayIdx } from '../../core/dates.js';

const W = 280, H = 56, PAD = 4;
const de = n => new Intl.NumberFormat('de-DE').format(Math.round(n));
const comma = v => String(Math.round(v * 10) / 10).replace('.', ',');
export const hm = min => `${Math.floor(min / 60)} h ${String(Math.round(min % 60)).padStart(2, '0')}`;
const wd = d => DN[DAYS[dayIdx(new Date(d + 'T12:00:00'))]];
const say = (pts, fmt) => pts.map(p => `${dfmt(p.d)}: ${p.v === null ? 'kein Wert' : fmt(p.v)}`).join(', ');

// Bars for a few days, a dashed goal line; a day without a value stays empty.
export function bars(pts, { goal = null, fmt = String, label = '' } = {}) {
  const max = Math.max(goal || 0, ...pts.map(p => p.v || 0)) * 1.08 || 1, slot = W / pts.length, bw = Math.min(26, slot * 0.62);
  const y = v => H - PAD - (v / max) * (H - 2 * PAD);
  const last = pts.reduce((a, p, i) => (p.v !== null ? i : a), -1);
  const rects = pts.map((p, i) => (p.v === null ? '' : `<rect${i === last ? ' class="on"' : ''} x="${(i * slot + (slot - bw) / 2).toFixed(1)}" y="${y(p.v).toFixed(1)}" width="${bw.toFixed(1)}" height="${Math.max(2, H - PAD - y(p.v)).toFixed(1)}" rx="3"><title>${esc(dfmt(p.d))}: ${esc(fmt(p.v))}</title></rect>`)).join('');
  const g = goal ? `<line class="gl" x1="0" x2="${W}" y1="${y(goal).toFixed(1)}" y2="${y(goal).toFixed(1)}"/>` : '';
  return `<svg class="mg" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(label)}: ${esc(say(pts, fmt))}"><line class="bl" x1="0" x2="${W}" y1="${H - PAD}" y2="${H - PAD}"/>${g}${rects}</svg>
  <div class="mgx" aria-hidden="true">${pts.map(p => `<span>${wd(p.d)}</span>`).join('')}</div>`;
}

// A line over two weeks with gaps where the watch had nothing; your normal as a soft band.
export function line(pts, { normal = null, fmt = String, label = '' } = {}) {
  const vs = pts.map(p => p.v).filter(v => v !== null);
  if (vs.length < 2) return '';
  const lo0 = Math.min(...vs, normal ? normal.avg - normal.sd : Infinity), hi0 = Math.max(...vs, normal ? normal.avg + normal.sd : -Infinity);
  const span = hi0 - lo0 || 1, lo = lo0 - span * 0.15, hi = hi0 + span * 0.15;
  const x = i => PAD + (i / (pts.length - 1)) * (W - 2 * PAD), y = v => H - PAD - ((v - lo) / (hi - lo)) * (H - 2 * PAD);
  let d = '', pen = false;
  pts.forEach((p, i) => { if (p.v === null) { pen = false; return; } d += `${pen ? 'L' : 'M'}${x(i).toFixed(1)} ${y(p.v).toFixed(1)}`; pen = true; });
  const band = normal ? `<rect class="nb" x="0" width="${W}" y="${y(normal.avg + normal.sd).toFixed(1)}" height="${Math.max(2, y(normal.avg - normal.sd) - y(normal.avg + normal.sd)).toFixed(1)}" rx="4"/>` : '';
  const li = pts.reduce((a, p, i) => (p.v !== null ? i : a), -1);
  const dots = pts.map((p, i) => (p.v === null ? '' : `<circle class="${i === li ? 'on' : 'hit'}" cx="${x(i).toFixed(1)}" cy="${y(p.v).toFixed(1)}" r="${i === li ? 4 : 7}"><title>${esc(dfmt(p.d))}: ${esc(fmt(p.v))}</title></circle>`)).join('');
  return `<svg class="mg mgl" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(label)}: ${esc(say(pts, fmt))}">${band}<path class="lp" d="${d}"/>${dots}</svg>
  <div class="mgx ends" aria-hidden="true"><span>${dshort(pts[0].d)}</span><span>${dshort(pts[pts.length - 1].d)}</span></div>`;
}

const WORD = { besser: 'besser als sonst', schlechter: 'schlechter als sonst', 'wie sonst': 'wie sonst' };
// The word against your normal; the arrow shows the direction of the value itself.
function vd(o) {
  if (!o.verdict) return '';
  const up = o.last.v > o.normal.avg;
  const arrow = o.verdict === 'wie sonst' ? '' : `<span aria-hidden="true">${up ? '▲' : '▼'}</span> `;
  return `<span class="vd ${o.verdict === 'besser' ? 'good' : o.verdict === 'schlechter' ? 'bad' : ''}">${arrow}${WORD[o.verdict]}</span>`;
}
const when = (d, today, word) => (d === today ? word : dfmt(d));

function sleepCard(s, today) {
  if (!s.last) return '<div class="card fgc fs"><p class="k">Schlaf</p><p class="note">Noch keine Nacht von der Uhr.</p></div>';
  return `<div class="card fgc fs"><p class="k">Schlaf</p><div class="fgv"><b>${hm(s.last.v)}</b>${vd(s)}</div>
  <span>${esc(when(s.last.d, today, 'letzte Nacht'))}${s.normal ? ` · normal ${hm(s.normal.avg)}` : ''}</span>
  ${bars(s.bars, { goal: 480, fmt: hm, label: 'Schlaf, letzte 7 Nächte' })}<span class="note">Linie: 8 h</span></div>`;
}

function recRow(o, name, unit, fmt, today) {
  if (!o.last) return '';
  return `<div class="fgr"><div class="fgv"><small>${name}</small><b>${fmt(o.last.v)} ${unit}</b>${vd(o)}</div>
  <span>${esc(when(o.last.d, today, 'heute'))}${o.normal ? ` · normal ${fmt(o.normal.avg)} ${unit}` : ''}</span>
  ${line(o.line, { normal: o.normal, fmt: v => `${fmt(v)} ${unit}`, label: `${name}, letzte 14 Tage` })}</div>`;
}
function recoveryCard(g, today) {
  const rows = recRow(g.rhr, 'Ruhepuls', 'bpm', v => String(Math.round(v)), today) + recRow(g.hrv, 'HRV', 'ms', comma, today);
  return `<div class="card fgc fr"><p class="k">Erholung</p>${rows || '<p class="note">Noch kein Ruhepuls und keine HRV von der Uhr.</p>'}${g.rhr.normal || g.hrv.normal ? '<span class="note">Grau: dein Normalbereich der letzten 30 Tage</span>' : ''}</div>`;
}

function moveCard(s, today) {
  if (!s.last) return '<div class="card fgc fm"><p class="k">Bewegung</p><p class="note">Noch keine Schritte von der Uhr.</p></div>';
  return `<div class="card fgc fm"><p class="k">Bewegung</p><div class="fgv"><b>${de(s.last.v)} Schritte</b>${vd(s)}</div>
  <span>${s.today ? 'heute bisher' : esc(dfmt(s.last.d))}${s.normal ? ` · normal ${de(s.normal.avg)}` : ''}</span>
  ${bars(s.bars, { goal: 8000, fmt: v => `${de(v)} Schritte`, label: 'Schritte, letzte 7 Tage' })}<span class="note">Linie: 8.000 Schritte</span></div>`;
}

export function fitbitGlance(g, today = g && g.sleep && g.sleep.bars[g.sleep.bars.length - 1].d) {
  if (!g) return '';
  const small = [g.spo2 ? `SpO2 ${comma(g.spo2.v)} %` : '', g.temp ? `Hauttemperatur ${g.temp.v > 0 ? '+' : ''}${comma(g.temp.v)} °C` : ''].filter(Boolean).join(' · ');
  const warn = g.warn.map(w => `<p class="note warnl" role="status">${esc(w)}</p>`).join('');
  return `<section class="blk"><div class="bh"><h2>Fitbit</h2><p>${g.status === 'neu-verbinden' ? '<a href="#einstellungen">Anmeldung abgelaufen</a>' : 'auf einen Blick'}</p></div>
  <div class="cards fgcards">${sleepCard(g.sleep, today)}${recoveryCard(g, today)}${moveCard(g.steps, today)}</div>
  ${warn}${small ? `<p class="note">${small}</p>` : ''}<p class="note">Mehr Details in der Google-Health-App.</p></section>`;
}

// One line for the overview tile: last night, resting pulse, steps.
export function glanceLine(g) {
  if (!g) return '';
  return [g.sleep.last ? `Schlaf ${hm(g.sleep.last.v)}` : '', g.rhr.last ? `Ruhepuls ${Math.round(g.rhr.last.v)}` : '', g.steps.last ? `${de(g.steps.last.v)} Schritte` : ''].filter(Boolean).join(' · ');
}
