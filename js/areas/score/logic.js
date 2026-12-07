// Tages-Score: five areas, each from what was recorded that day, weighted into 0–100.
// Nothing recorded is no value (null), never a 0 – an empty day must not look like a bad one.

export const WEIGHTS = { health: 25, prod: 25, learn: 25, money: 15, disc: 10 };
export const AREAS = [['health', 'Gesundheit'], ['prod', 'Produktivität'], ['learn', 'Lernen & Karriere'], ['money', 'Finanzen'], ['disc', 'Disziplin']];

const cap = v => Math.max(0, Math.min(100, v * 100));
const num = v => typeof v === 'number' && Number.isFinite(v);
const de1 = v => String(Math.round(v * 10) / 10).replace('.', ',');
const bit = (k, text, v) => ({ k, text, v: Math.round(cap(v)) });

// Each recorded input becomes one bit of its area.
function healthBits(i) {
  const out = [];
  if (num(i.check)) out.push(bit('check', `Morgen-Check ${Math.round(i.check)}/15`, (i.check - 3) / 12));
  if (num(i.sleepH)) out.push(bit('sleep', `Schlaf ${de1(i.sleepH)} h`, i.sleepH / 8));
  if (i.train && i.train.total > 0) out.push(bit('train', `Training ${i.train.done}/${i.train.total} Sätze`, i.train.done / i.train.total));
  if (i.protein && i.protein.target > 0) out.push(bit('protein', `Protein ${Math.round(i.protein.got)} / ${i.protein.target} g`, i.protein.got / i.protein.target));
  if (num(i.steps)) out.push(bit('steps', `${Math.round(i.steps).toLocaleString('de-DE')} Schritte`, i.steps / 8000));
  return out;
}
function prodBits(i) {
  const out = [];
  if (num(i.tasks)) out.push(bit('tasks', `${i.tasks} ${i.tasks === 1 ? 'Aufgabe' : 'Aufgaben'}`, i.tasks / 3));
  if (num(i.focusMin)) out.push(bit('focus', `${Math.round(i.focusMin)} min Fokus`, i.focusMin / 120));
  return out;
}
function learnBits(i) {
  if (!i.learnMin) return [];
  const f = Math.round(i.learnMin.focus || 0), l = Math.round(i.learnMin.log || 0), sum = f + l;
  const text = f && l ? `${sum} min (Fokus ${f} + Business Log ${l})` : f ? `${sum} min Fokus` : `${sum} min Business Log`;
  return [bit('learn', text, sum / 120)];
}
function moneyBits(i) {
  const m = i.money;
  if (!m || !(m.budget > 0) || !(m.daysInMonth > 0)) return [];
  const pace = m.budget * m.dayOfMonth / m.daysInMonth, ratio = pace > 0 ? m.spent / pace : 0;
  const v = ratio <= 1 ? 1 : ratio >= 1.5 ? 0 : (1.5 - ratio) / 0.5;
  return [bit('budget', `${Math.round(ratio * 100)} % vom anteiligen Budget`, v)];
}
function discBits(i) {
  const out = [];
  if (i.routines && i.routines.total > 0) out.push(bit('routines', `Routinen ${i.routines.done}/${i.routines.total}`, i.routines.done / i.routines.total));
  if (i.habits && i.habits.planned > 0) out.push(bit('habits', `Gewohnheiten ${i.habits.done}/${i.habits.planned}`, i.habits.done / i.habits.planned));
  return out;
}

const area = bits => ({ v: bits.length ? Math.round(bits.reduce((a, b) => a + b.v, 0) / bits.length) : null, bits });

export function parts(i) {
  return { health: area(healthBits(i)), prod: area(prodBits(i)), learn: area(learnBits(i)), money: area(moneyBits(i)), disc: area(discBits(i)) };
}

export function total(p) {
  let w = 0, s = 0, n = 0;
  for (const [k] of AREAS) if (p[k] && p[k].v !== null) { w += WEIGHTS[k]; s += WEIGHTS[k] * p[k].v; n++; }
  return { score: n >= 2 ? Math.round(s / w) : null, n };
}
