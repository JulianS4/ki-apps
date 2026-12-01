// Fitbit in Life OS: what the server fetched from the Google Health API (cx.health, see the
// server function's /sync). Days hold resting pulse (rhr), HRV (hrv, ms), SpO2 (spo2, %),
// skin temperature variation (temp, °C), steps, active zone minutes (azm) and the main sleep
// (bed, wake as local HH:MM; minutes asleep, awake, deep, rem, light).

export function healthOf(store) {
  const h = store && store.get('cx.health');
  return h && typeof h === 'object' && h.days && typeof h.days === 'object' ? h : null;
}

// The night ending on day d as morning-check fields, or null.
export function fitbitDay(store, d) {
  const h = healthOf(store), v = h && h.days[d];
  if (!v) return null;
  const out = {};
  if (v.sleep && /^\d\d:\d\d$/.test(v.sleep.bed || '')) out.bed = v.sleep.bed;
  if (v.sleep && /^\d\d:\d\d$/.test(v.sleep.wake || '')) out.wake = v.sleep.wake;
  if (typeof v.rhr === 'number') out.puls = Math.round(v.rhr);
  return Object.keys(out).length ? out : null;
}

const filled = o => Object.fromEntries(Object.entries(o || {}).filter(([, v]) => v !== null && v !== undefined && v !== ''));
// The morning checks with the Fitbit filling what was left empty; entries by hand win.
export function morningWithFitbit(store, stored = store.get('rec.morning')) {
  const m = stored && typeof stored === 'object' ? stored : {}, out = { ...m }, h = healthOf(store);
  if (!h) return out;
  for (const d of Object.keys(h.days)) {
    const f = fitbitDay(store, d);
    if (f) out[d] = { ...f, ...filled(m[d]) };
  }
  return out;
}

export function sleepHours(s) {
  const n = s && typeof s.asleep === 'number' ? s.asleep : null;
  return n === null ? '' : `${Math.floor(n / 60)} h ${String(n % 60).padStart(2, '0')} min`;
}

export const WORKOUT_NAMES = { RUNNING: 'Laufen', WALKING: 'Gehen', BIKING: 'Radfahren', SWIMMING: 'Schwimmen', HIKING: 'Wandern', WEIGHTLIFTING: 'Krafttraining', STRENGTH_TRAINING: 'Krafttraining', YOGA: 'Yoga', HIIT: 'HIIT', ELLIPTICAL: 'Crosstrainer', WORKOUT: 'Training' };
export const workoutName = t => WORKOUT_NAMES[t] || String(t || 'Training').toLowerCase().replace(/_/g, ' ').replace(/^./, c => c.toUpperCase());
