import test from 'node:test';
import assert from 'node:assert/strict';
import { parseIcs, createHandler, sha256 } from '../supabase/functions/lifeos/index.ts';

const ICS = [
  'BEGIN:VCALENDAR', 'VERSION:2.0',
  'BEGIN:VEVENT', 'UID:a', 'SUMMARY:Zahnarzt', 'DTSTART;TZID=Europe/Berlin:20261202T093000', 'DTEND;TZID=Europe/Berlin:20261202T101500', 'LOCATION:Praxis\\, Neuffen', 'END:VEVENT',
  'BEGIN:VEVENT', 'UID:b', 'SUMMARY:Call', 'DTSTART:20261203T160000Z', 'DTEND:20261203T170000Z', 'END:VEVENT',
  'BEGIN:VEVENT', 'UID:c', 'SUMMARY:Urlaub', 'DTSTART;VALUE=DATE:20261205', 'DTEND;VALUE=DATE:20261208', 'END:VEVENT',
  'BEGIN:VEVENT', 'UID:d', 'SUMMARY:Berufsschule mit einem sehr langen Titel, der', '  umgebrochen ist', 'DTSTART;TZID=Europe/Berlin:20261130T080000', 'DTEND;TZID=Europe/Berlin:20261130T130000',
  'RRULE:FREQ=WEEKLY;BYDAY=MO,WE;COUNT=6', 'EXDATE;TZID=Europe/Berlin:20261202T080000', 'END:VEVENT',
  'BEGIN:VEVENT', 'UID:d', 'RECURRENCE-ID;TZID=Europe/Berlin:20261207T080000', 'SUMMARY:Berufsschule (später)', 'DTSTART;TZID=Europe/Berlin:20261207T100000', 'DTEND;TZID=Europe/Berlin:20261207T140000', 'END:VEVENT',
  'BEGIN:VEVENT', 'UID:e', 'SUMMARY:Abgesagt', 'STATUS:CANCELLED', 'DTSTART:20261204T100000Z', 'END:VEVENT',
  'BEGIN:VEVENT', 'UID:f', 'SUMMARY:Alt', 'DTSTART:20250101T100000Z', 'END:VEVENT',
  'BEGIN:VEVENT', 'UID:g', 'SUMMARY:Monatlich', 'DTSTART;VALUE=DATE:20261115', 'RRULE:FREQ=MONTHLY;INTERVAL=1;UNTIL=20270201', 'END:VEVENT',
  'END:VCALENDAR',
].join('\r\n');

const ev = parseIcs(ICS, '2026-11-29', '2027-01-31');
const by = t => ev.filter(e => e.t === t);

test('single events: local time in Berlin, UTC converted, escaped text, folded lines', () => {
  assert.deepEqual(by('Zahnarzt'), [{ id: 'a@2026-12-02T09:30', t: 'Zahnarzt', s: '2026-12-02T09:30', e: '2026-12-02T10:15', ort: 'Praxis, Neuffen' }]);
  assert.equal(by('Call')[0].s, '2026-12-03T17:00', 'winter: UTC + 1');
  assert.ok(ev.some(e => e.t === 'Berufsschule mit einem sehr langen Titel, der umgebrochen ist'));
});

test('all-day events: the end day is the last day, not the day after', () => {
  assert.deepEqual(by('Urlaub'), [{ id: 'c@2026-12-05', t: 'Urlaub', s: '2026-12-05', e: '2026-12-07', ganz: true }]);
});

test('repeats: weekly by day with a count, a skipped date, a moved occurrence', () => {
  const school = ev.filter(e => e.t.startsWith('Berufsschule')).map(e => e.s);
  assert.deepEqual(school, ['2026-11-30T08:00', '2026-12-07T10:00', '2026-12-09T08:00', '2026-12-14T08:00', '2026-12-16T08:00'], 'COUNT=6 counts the skipped date too');
  assert.equal(ev.find(e => e.s === '2026-12-07T10:00').t, 'Berufsschule (später)');
  assert.deepEqual(by('Monatlich').map(e => e.s), ['2026-12-15', '2027-01-15']);
});

test('cancelled and out-of-window events are left out; the list is sorted', () => {
  assert.equal(by('Abgesagt').length, 0);
  assert.equal(by('Alt').length, 0);
  assert.deepEqual(ev.map(e => e.s), [...ev.map(e => e.s)].sort());
});

test('the sync fetches the calendar address from the secret and stores the events', async () => {
  const kv = new Map();
  let rev = 0;
  const db = {
    async auth() { return { ok: true, user_id: 'u1', key_id: 'k', scopes: ['sync'], limited: false }; },
    async read(uid, list) { return [...kv.values()].filter(r => list.includes(r.key)); },
    async put(uid, key, value, base) { const cur = kv.get(key); if (cur && cur.rev !== base) return null; kv.set(key, { key, value, rev: ++rev }); return rev; },
  };
  const fetch = async url => { assert.equal(String(url), 'https://calendar.google.com/calendar/ical/x/private-y/basic.ics'); return new Response(ICS, { status: 200 }); };
  const h = createHandler({ db, now: () => new Date('2026-11-29T12:00:00Z'), env: { GCAL_ICS_URL: 'https://calendar.google.com/calendar/ical/x/private-y/basic.ics' }, fetch });
  const body = await (await h(new Request('https://x.supabase.co/functions/v1/lifeos/sync', { method: 'POST', headers: { authorization: 'Bearer lo_x' }, body: '{}' }))).json();
  assert.equal(body.kalender.ok, true);
  assert.ok(body.kalender.termine > 5);
  const g = kv.get('cx.gcal').value;
  assert.equal(g.at, '2026-11-29T12:00:00.000Z');
  assert.ok(g.events.some(e => e.t === 'Zahnarzt'));
  const r1 = kv.get('cx.gcal').rev;
  await h(new Request('https://x.supabase.co/functions/v1/lifeos/sync', { method: 'POST', headers: { authorization: 'Bearer lo_x' }, body: '{}' }));
  assert.equal(kv.get('cx.gcal').rev, r1, 'unchanged calendar: no new write');
  assert.equal(typeof sha256, 'function');
});
