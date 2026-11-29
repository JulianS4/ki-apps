// Google Kalender in Life OS: the events the server fetched through the calendar's secret
// iCal address (cx.gcal, see the server function's /sync). Times are Berlin wall times
// "YYYY-MM-DDTHH:MM"; all-day events carry dates only and their last day as end.
import * as db from './db.js';

export function gcalEvents(ctx) {
  const g = db.getRaw(ctx, 'gcal');
  return g && Array.isArray(g.events) ? g.events.filter(e => e && typeof e.t === 'string' && typeof e.s === 'string' && /^\d{4}-\d{2}-\d{2}/.test(e.s)) : [];
}
export const gcalAt = ctx => { const g = db.getRaw(ctx, 'gcal'); return g && typeof g.at === 'string' ? g.at : null; };
const endOf = e => (typeof e.e === 'string' && e.e >= e.s ? e.e : e.s);
export const gcalOn = (ctx, d) => gcalEvents(ctx).filter(e => e.s.slice(0, 10) <= d && endOf(e).slice(0, 10) >= d);

// How the time reads on day d: 09:30–10:15, ganztägig, ab 23:00 (goes on), bis 01:00 (started before).
export function gcalTime(e, d) {
  if (e.ganz || e.s.length < 16) return 'ganztägig';
  const s = e.s.slice(0, 10) === d ? e.s.slice(11, 16) : '', en = endOf(e), t = en.slice(0, 10) === d ? en.slice(11, 16) : '';
  if (s && t) return s === t ? s : `${s}–${t}`;
  return s ? `ab ${s}` : t ? `bis ${t}` : 'ganztägig';
}
