import test from 'node:test';
import assert from 'node:assert/strict';
import { createHandler, sha256, healthDays } from '../supabase/functions/lifeos/index.ts';

const BASE = 'https://abc.supabase.co/functions/v1/lifeos';
const ENV = { SUPABASE_URL: 'https://abc.supabase.co', GOOGLE_CLIENT_ID: 'cid.apps.googleusercontent.com', GOOGLE_CLIENT_SECRET: 'csecret', APP_URL: 'https://example.github.io/ki-apps/' };

function setup({ google = {} } = {}) {
  const kv = new Map(), tokens = new Map();
  let rev = 0;
  const db = {
    async auth(hash) { return hash === db.syncHash ? { ok: true, user_id: 'u1', key_id: 'k', scopes: ['sync'], limited: false } : { ok: false }; },
    async read(uid, list) { return [...kv.values()].filter(r => list.includes(r.key)).map(r => ({ ...r })); },
    async put(uid, key, value, base) { const cur = kv.get(key); if (cur && cur.rev !== base) return null; kv.set(key, { key, value, rev: ++rev }); return rev; },
    async userFromJwt(jwt) { return jwt === 'session-jwt' ? 'u1' : null; },
    async googleToken(uid) { return tokens.get(uid) || null; },
    async putGoogleToken(uid, rt, scopes) { tokens.set(uid, { refresh_token: rt, scopes }); },
  };
  const calls = [];
  const fetch = async (url, init = {}) => {
    const u = String(url);
    calls.push({ u, init });
    if (u === 'https://oauth2.googleapis.com/token') {
      const p = new URLSearchParams(init.body);
      if (p.get('grant_type') === 'authorization_code') return p.get('code') === 'good' ? Response.json({ access_token: 'at', refresh_token: 'rt-1', scope: 'https://www.googleapis.com/auth/googlehealth.sleep.readonly', expires_in: 3599 }) : Response.json({ error: 'invalid_grant' }, { status: 400 });
      if (p.get('grant_type') === 'refresh_token') return p.get('refresh_token') === 'rt-1' ? Response.json({ access_token: 'at', expires_in: 3599 }) : Response.json({ error: 'invalid_grant' }, { status: 400 });
    }
    if (u.endsWith('/v4/users/me/identity')) return google.notLinked ? Response.json({ error: { status: 'FAILED_PRECONDITION', details: [{ reason: 'ACCOUNT_NOT_LINKED' }] } }, { status: 400 }) : Response.json({ healthUserId: 'h1' });
    const m = /\/v4\/users\/me\/dataTypes\/([a-z-]+)\/dataPoints(:\w+)?/.exec(u);
    if (m) return Response.json(DATA[m[1] + (m[2] || '')] || { dataPoints: [] });
    return new Response('{}', { status: 404 });
  };
  const h = createHandler({ db, now: () => new Date('2026-12-01T09:00:00Z'), env: ENV, fetch });
  return { h, db, kv, tokens, calls };
}
const D = (y, m, d) => ({ year: y, month: m, day: d });
const DATA = {
  'daily-resting-heart-rate': { dataPoints: [{ dailyRestingHeartRate: { date: D(2026, 12, 1), beatsPerMinute: '54' } }, { dailyRestingHeartRate: { date: D(2026, 11, 30), beatsPerMinute: '57' } }] },
  'daily-heart-rate-variability': { dataPoints: [{ dailyHeartRateVariability: { date: D(2026, 12, 1), averageHeartRateVariabilityMilliseconds: 61.5 } }] },
  'daily-oxygen-saturation': { dataPoints: [{ dailyOxygenSaturation: { date: D(2026, 12, 1), averagePercentage: 96.2 } }] },
  'daily-sleep-temperature-derivations': { dataPoints: [{ dailySleepTemperatureDerivations: { date: D(2026, 12, 1), nightlyTemperatureCelsius: 34.1, relativeNightlyTemperatureCelsius: -0.3 } }] },
  'sleep:reconcile': { dataPoints: [{ sleep: { interval: { startTime: '2026-11-30T21:40:00Z', startUtcOffset: '3600s', endTime: '2026-12-01T05:10:00Z', endUtcOffset: '3600s' }, metadata: { mainSleep: true }, summary: { minutesAsleep: '412', minutesAwake: '38', stagesSummary: [{ type: 'DEEP', minutes: '70' }, { type: 'REM', minutes: '95' }, { type: 'LIGHT', minutes: '247' }] } } }] },
  'steps:dailyRollUp': { rollupDataPoints: [{ civilStartTime: { date: D(2026, 11, 30) }, steps: { countSum: '11234' } }] },
  'active-zone-minutes:dailyRollUp': { rollupDataPoints: [{ civilStartTime: { date: D(2026, 11, 30) }, activeZoneMinutes: { sumInZoneMinutes: '42' } }] },
  'exercise:reconcile': { dataPoints: [{ name: 'users/me/dataTypes/exercise/dataPoints/ex1', exercise: { exerciseType: 'RUNNING', interval: { startTime: '2026-11-26T15:15:00Z', startUtcOffset: '3600s', endTime: '2026-11-26T15:47:00Z', endUtcOffset: '3600s' }, activeDuration: '1860s', metricsSummary: { distanceMillimeters: '5120000', averageHeartRateBeatsPerMinute: '138', caloriesKcal: 410 } } }] },
};

test('connect Google: only the signed-in owner can start; the link asks for read-only health scopes with offline access', async () => {
  const { h } = setup();
  assert.equal((await h(new Request(BASE + '/google/start', { method: 'POST', headers: { authorization: 'Bearer wrong' } }))).status, 401);
  const r = await h(new Request(BASE + '/google/start', { method: 'POST', headers: { authorization: 'Bearer session-jwt' } }));
  assert.equal(r.status, 200);
  const url = new URL((await r.json()).url);
  assert.equal(url.origin + url.pathname, 'https://accounts.google.com/o/oauth2/v2/auth');
  assert.equal(url.searchParams.get('client_id'), ENV.GOOGLE_CLIENT_ID);
  assert.equal(url.searchParams.get('redirect_uri'), BASE + '/google/callback');
  assert.equal(url.searchParams.get('access_type'), 'offline');
  assert.equal(url.searchParams.get('prompt'), 'consent');
  const scopes = url.searchParams.get('scope').split(' ');
  for (const s of ['sleep', 'health_metrics_and_measurements', 'activity_and_fitness']) assert.ok(scopes.includes(`https://www.googleapis.com/auth/googlehealth.${s}.readonly`), s);
  assert.ok(scopes.every(s => s.endsWith('.readonly')), 'read only');
  assert.ok(url.searchParams.get('state').length > 20);
});

async function startState(h) {
  const r = await h(new Request(BASE + '/google/start', { method: 'POST', headers: { authorization: 'Bearer session-jwt' } }));
  return new URL((await r.json()).url).searchParams.get('state');
}

test('back from Google: the refresh token is kept on the server only, the app gets a plain ok', async () => {
  const { h, tokens, kv } = setup();
  const state = await startState(h);
  const r = await h(new Request(`${BASE}/google/callback?code=good&state=${encodeURIComponent(state)}`));
  assert.equal(r.status, 302);
  assert.equal(r.headers.get('location'), 'https://example.github.io/ki-apps/?google=ok#einstellungen');
  assert.equal(tokens.get('u1').refresh_token, 'rt-1');
  assert.ok(![...kv.values()].some(v => JSON.stringify(v).includes('rt-1')), 'never in the synced data');
});

test('back from Google with a forged or old state, a refused code, or an account not linked to Google Health', async () => {
  const s1 = setup();
  let r = await s1.h(new Request(`${BASE}/google/callback?code=good&state=forged`));
  assert.match(r.headers.get('location'), /google=state/);
  assert.equal(s1.tokens.size, 0);
  const state = await startState(s1.h);
  r = await s1.h(new Request(`${BASE}/google/callback?code=bad&state=${encodeURIComponent(state)}`));
  assert.match(r.headers.get('location'), /google=fehler/);
  r = await s1.h(new Request(`${BASE}/google/callback?error=access_denied&state=${encodeURIComponent(state)}`));
  assert.match(r.headers.get('location'), /google=abgelehnt/);
  const s2 = setup({ google: { notLinked: true } });
  r = await s2.h(new Request(`${BASE}/google/callback?code=good&state=${encodeURIComponent(await startState(s2.h))}`));
  assert.match(r.headers.get('location'), /google=nicht-verknuepft/);
});

test('the sync fetches 14 days from Google Health into cx.health: pulse, HRV, sleep, temperature, steps, workouts', async () => {
  const s = setup();
  s.db.syncHash = await sha256('lo_sync');
  s.tokens.set('u1', { refresh_token: 'rt-1', scopes: '' });
  const body = await (await s.h(new Request(BASE + '/sync', { method: 'POST', headers: { authorization: 'Bearer lo_sync' }, body: '{}' }))).json();
  assert.equal(body.fitbit.ok, true, JSON.stringify(body.fitbit));
  const v = s.kv.get('cx.health').value;
  assert.equal(v.at, '2026-12-01T09:00:00.000Z');
  assert.deepEqual(v.days['2026-12-01'], { rhr: 54, hrv: 61.5, spo2: 96.2, temp: -0.3, sleep: { bed: '22:40', wake: '06:10', asleep: 412, awake: 38, deep: 70, rem: 95, light: 247 } });
  assert.equal(v.days['2026-11-30'].rhr, 57);
  assert.equal(v.days['2026-11-30'].steps, 11234);
  assert.equal(v.days['2026-11-30'].azm, 42);
  assert.deepEqual(v.workouts, [{ id: 'ex1', type: 'RUNNING', date: '2026-11-26', start: '16:15', min: 31, km: 5.12, hr: 138, kcal: 410 }]);
  assert.ok(Array.isArray(body.fitbit.felder['daily-resting-heart-rate']), 'reports the field names it saw');
});

test('a sign-in that ran out says to reconnect; without Google set up the sync just says so', async () => {
  const s = setup();
  s.db.syncHash = await sha256('lo_sync');
  s.tokens.set('u1', { refresh_token: 'expired', scopes: '' });
  const body = await (await s.h(new Request(BASE + '/sync', { method: 'POST', headers: { authorization: 'Bearer lo_sync' }, body: '{}' }))).json();
  assert.equal(body.fitbit.ok, false);
  assert.match(body.fitbit.fehler, /neu verbinden/i);
  assert.equal(s.kv.get('cx.health').value.status, 'neu-verbinden');
  const t = setup();
  t.db.syncHash = await sha256('lo_sync');
  const b2 = await (await t.h(new Request(BASE + '/sync', { method: 'POST', headers: { authorization: 'Bearer lo_sync' }, body: '{}' }))).json();
  assert.match(b2.fitbit.fehler, /nicht verbunden/);
});

test('days from earlier syncs are kept, newer values win, older than 120 days drop out', () => {
  const old = { '2026-07-01': { rhr: 60 }, '2026-11-20': { rhr: 58, steps: 9000 } };
  const merged = healthDays(old, { '2026-11-20': { rhr: 56 } }, '2026-12-01');
  assert.deepEqual(merged['2026-11-20'], { rhr: 56, steps: 9000 });
  assert.equal(merged['2026-07-01'], undefined);
});
