// Fitbit at a glance: the latest values from cx.health, short series for small graphs and
// each value against your own normal (the 30 days before it). Pure – see Paket 7.
import { addDays } from '../../core/dates.js';

const num = v => (typeof v === 'number' && Number.isFinite(v) ? v : null);
export const PICK = {
  sleep: day => { const v = num(day && day.sleep && day.sleep.asleep); return v && v > 0 ? v : null; },
  rhr: day => num(day && day.rhr),
  hrv: day => num(day && day.hrv),
  steps: day => num(day && day.steps),
  spo2: day => num(day && day.spo2),
  temp: day => num(day && day.temp),
};

// n days up to end, oldest first; a day without a value stays null.
export function series(days, pick, end, n) {
  const out = [];
  for (let i = n - 1; i >= 0; i--) { const d = addDays(end, -i); out.push({ d, v: pick(days[d]) }); }
  return out;
}

// Your normal for a value: mean and spread of the 30 days before `before`, from 5 values on.
export function normal(days, pick, before) {
  const xs = series(days, pick, addDays(before, -1), 30).map(p => p.v).filter(v => v !== null);
  if (xs.length < 5) return null;
  const avg = xs.reduce((a, b) => a + b, 0) / xs.length;
  const sd = Math.sqrt(xs.reduce((a, b) => a + (b - avg) ** 2, 0) / xs.length);
  return { avg: Math.round(avg * 10) / 10, sd: Math.round(sd * 10) / 10, n: xs.length };
}

// Better or worse than normal from half a spread away; resting pulse: lower is better.
export function verdict(v, nm, lowerBetter = false) {
  if (!nm || v === null || v === undefined) return null;
  const diff = v - nm.avg;
  if (Math.abs(diff) <= nm.sd / 2) return 'wie sonst';
  return (diff < 0) === lowerBetter ? 'besser' : 'schlechter';
}

function latest(days, pick, today) {
  const ds = Object.keys(days).filter(d => d <= today).sort().reverse();
  for (const d of ds) { const v = pick(days[d]); if (v !== null) return { d, v }; }
  return null;
}

const comma = v => String(Math.round(v * 10) / 10).replace('.', ',');

export function glance(h, today) {
  if (!h || !h.days || typeof h.days !== 'object') return null;
  const days = h.days;
  const one = (k, n, lowerBetter) => {
    const last = latest(days, PICK[k], today), nm = last ? normal(days, PICK[k], last.d) : null;
    return { last, normal: nm, verdict: last ? verdict(last.v, nm, lowerBetter) : null, [n === 14 ? 'line' : 'bars']: series(days, PICK[k], today, n) };
  };
  const steps = one('steps', 7, false), isToday = !!(steps.last && steps.last.d === today);
  const spo2 = latest(days, PICK.spo2, today), temp = latest(days, PICK.temp, today), warn = [];
  if (spo2 && spo2.v < 94) warn.push(`SpO2 niedrig: ${comma(spo2.v)} %`);
  if (temp && Math.abs(temp.v) >= 1) warn.push(`Hauttemperatur ${temp.v > 0 ? '+' : ''}${comma(temp.v)} °C`);
  return {
    status: h.status || 'ok', at: h.at || null,
    sleep: one('sleep', 7, false), rhr: one('rhr', 14, true), hrv: one('hrv', 14, false),
    steps: { ...steps, today: isToday, verdict: isToday ? null : steps.verdict },
    spo2, temp, warn,
  };
}
