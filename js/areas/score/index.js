// Tages-Score page: the day's ring, the five areas with what each is made of,
// the last 30 days, and how the score is built. Nothing stored – computed on every view.
import { esc } from '../../core/html.js';
import { ds, dfmt, dshort, addDays } from '../../core/dates.js';
import { ring } from '../cockpit/charts.js';
import { pbar } from '../cockpit/ui.js';
import { AREAS, WEIGHTS } from './logic.js';
import { scoreFor, history } from './data.js';

const isDay = s => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);
const avg = xs => { const v = xs.filter(x => x !== null); return v.length ? Math.round(v.reduce((a, b) => a + b, 0) / v.length) : null; };

export function areaRows(s, { bits = true } = {}) {
  return `<ul class="sareas">${AREAS.map(([k, name]) => {
    const a = s.parts[k], v = a.v;
    return `<li${v === null ? ' class="off"' : ''}><div class="sat"><b>${esc(name)}</b><span class="swt">${WEIGHTS[k]} %</span><b class="sv">${v === null ? '–' : v}</b></div>${pbar(v || 0, `${name}: ${v === null ? 'keine Daten' : v}`)}${bits ? `<p class="note">${a.bits.length ? a.bits.map(b => esc(b.text)).join(' · ') : 'keine Daten'}</p>` : ''}</li>`;
  }).join('')}</ul>`;
}

export const scoreRing = (s, small = false) => ring(s.score || 0, { label: 'Tages-Score', value: s.score === null ? '–' : String(s.score), sub: s.live ? 'läuft noch' : 'von 100', small });
export const fromLine = s => (s.score === null ? 'Noch zu wenig Daten' : `aus ${s.n} von 5 Bereichen`);

function bars(hist, cur) {
  return `<div class="sbars" role="list">${hist.map(h => `<a role="listitem" href="#score/${h.day}"${h.day === cur ? ' class="on" aria-current="date"' : ''} aria-label="${esc(dfmt(h.day))}: ${h.score === null ? 'kein Score' : h.score}" title="${esc(dfmt(h.day))}: ${h.score === null ? '–' : h.score}"><i style="height:${h.score === null ? 0 : Math.max(4, h.score)}%"></i></a>`).join('')}</div>
  <div class="sbx"><span>${dshort(hist[0].day)}</span><span>${dshort(hist[hist.length - 1].day)}</span></div>`;
}

export function render(route, ctx) {
  const t = ds(ctx.now()), d = isDay(route.day) && route.day <= t ? route.day : t, s = scoreFor(ctx, d);
  const hist = history(ctx, t, 30), a7 = avg(hist.slice(-7).map(h => h.score)), a30 = avg(hist.map(h => h.score));
  const next = d < t ? `<a class="btn sm" href="#score/${addDays(d, 1)}" aria-label="Nächster Tag">›</a>` : '<span class="btn sm dis" aria-hidden="true">›</span>';
  return `<div class="hero" style="grid-template-columns:1fr"><div><p class="k">${d === t ? 'Heute' : esc(dfmt(d))}</p><h1>Tages-Score</h1><p class="m">Wie dein Tag läuft – aus deinen eigenen Einträgen, nichts geschätzt.</p></div></div>
  <section class="blk"><div class="sday"><a class="btn sm" href="#score/${addDays(d, -1)}" aria-label="Vorheriger Tag">‹</a><b>${esc(dfmt(d))}</b>${next}${d !== t ? '<a class="btn sm" href="#score">Heute</a>' : ''}</div>
  <div class="ccard shead"><div class="wsplit">${scoreRing(s)}<div><p class="sfrom">${fromLine(s)}</p>${s.score === null ? '<p class="note">Ein Score entsteht, sobald mindestens zwei Bereiche Einträge haben – z. B. Morgen-Check und eine erledigte Aufgabe.</p>' : ''}<div class="kvs"><div><span>Ø 7 Tage</span><b>${a7 === null ? '–' : a7}</b></div><div><span>Ø 30 Tage</span><b>${a30 === null ? '–' : a30}</b></div></div></div></div>
  ${areaRows(s)}</div></section>
  <section class="blk"><div class="bh"><h2>Letzte 30 Tage</h2><p>Tippen zeigt den Tag</p></div><div class="ccard">${bars(hist, d)}</div></section>
  <section class="blk"><div class="bh"><h2>So entsteht der Score</h2></div><div class="ccard"><ul class="rules">
  <li>Gesundheit 25 %: Morgen-Check, Schlaf (8 h = voll), Training, Protein und Schritte (8000 = voll). Ruhetage zählen nicht.</li>
  <li>Produktivität 25 %: an dem Tag erledigte Aufgaben (3 = voll) und Fokuszeit (120 min = voll).</li>
  <li>Lernen &amp; Karriere 25 %: Fokuszeit für Lernen und Projekte plus Business Log (120 min = voll).</li>
  <li>Finanzen 15 %: Ausgaben im Monat gegen das anteilige Budget – nur mit Budgets.</li>
  <li>Disziplin 10 %: abgehakte Routinen und Gewohnheiten.</li>
  <li>Bereiche ohne Einträge zählen nicht mit – ein leerer Tag ist kein schlechter Tag.</li></ul>
  <div class="tools"><a class="btn" href="#fokus">Fokus-Timer ›</a><a class="btn" href="#routinen/gewohnheiten">Gewohnheiten ›</a></div></div></section>`;
}
export function onClick() {}
