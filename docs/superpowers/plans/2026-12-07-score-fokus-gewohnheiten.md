# Tages-Score, Fokus-Timer und Gewohnheiten – Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A daily score 0–100 from five weighted areas, a focus timer and habits with streaks, in Life OS.

**Architecture:** Each feature is built in three layers:
- pure logic in `logic.js`, covered by `node:test`;
- a small store layer;
- an area module (`render` / `onClick` / `mount`), registered in `js/app.js`, `js/core/routes.js` and `js/areas/cockpit/nav.js`.

The score is computed from stored data and is never saved.

**Tech Stack:** Vanilla JS ES modules, no build step, `node --test`, localStorage via `ctx.store`, sync via `js/core/sync.js`.

**Spec:** `docs/superpowers/specs/2026-12-07-score-fokus-gewohnheiten-design.md`

## Global Constraints

- **Language:** UI texts in German. Every new text also goes in `js/core/lang-en.js`, and dictionary keys never contain digits (numbers as `{n}`).
- **Public repo:** no keys, tokens or personal data in code, tests or docs.
- **Weights:** Gesundheit 25, Produktivität 25, Lernen & Karriere 25, Finanzen 15, Disziplin 10.
- **Missing data:** never counts as 0. Weights are re-divided over the areas that have data. With fewer than 2 areas there is no score.
- **Aufgaben aus Notion** (`src: 'notion'`) never count as "erledigt an dem Tag".
- **Focus timer:** no automatic Business-Log entry. A cancelled session is saved only from 5 minutes on.
- **Store keys:**
  - `rout.habits` (list with `id`) and `rout.habitdays` (`{ day: { id: true } }`) sync already through the `rout.` prefix.
  - `focus.days` (`{ day: [session] }`) needs adding to the sync pattern.
  - `focus.run` stays on the device and is never synced.
- **Service worker:** cache `ki-apps-v28`; every new file goes into the cache list.

## Review Focus

1. **A day with nothing entered:** "Noch zu wenig Daten", never a low score.
2. **Today before training or before any meal:** Gesundheit must not drop because of that. Training counts today only once a set is done.
3. **Timer while the app is closed:** after reopening, the work phase is saved exactly once, even with several reloads.
4. **Habit planned only on some weekdays:** days off do not break the streak; an open "today" does not break it either.
5. **English mode:** the new pages are fully translated, including texts with numbers.

---

### Task 1: Score logic (pure)

**Files:**
- Create: `js/areas/score/logic.js`
- Test: `tests/score-logic.test.js`

**Interfaces:**
- Produces:
  - `WEIGHTS = { health: 25, prod: 25, learn: 25, money: 15, disc: 10 }`
  - `AREAS = [['health','Gesundheit'], ['prod','Produktivität'], ['learn','Lernen & Karriere'], ['money','Finanzen'], ['disc','Disziplin']]`
  - `parts(inp) → { health: { v: number|null, bits: [{ k, text, v }] }, prod, learn, money, disc }`
  - `total(parts) → { score: number|null, n: number }`

**Input shape.** Every field is `null` when not recorded:

```
inp = {
  check, sleepH, train: { done, total }, protein: { got, target }, steps,
  tasks, focusMin, learnMin: { focus, log },
  money: { spent, budget, dayOfMonth, daysInMonth },
  routines: { done, total }, habits: { done, planned },
}
```

**Formulas.** Each bit is 0–100, rounded at the area:

| Bit | Formula |
|---|---|
| Morgen-Check | (check − 3) / 12 |
| Schlaf | min(h / 8, 1) |
| Training | done / total |
| Protein | min(got / target, 1) |
| Schritte | min(s / 8000, 1) |
| Aufgaben | min(n / 3, 1) |
| Fokus | min(m / 120, 1) |
| Lernen | min((focus + log) / 120, 1) |
| Disziplin | done / total for each part |

- **Finanzen:** ratio = spent / (budget × dayOfMonth / daysInMonth).
  - ratio ≤ 1 → 100;
  - ratio ≥ 1.5 → 0;
  - in between: (1.5 − ratio) / 0.5 × 100.
- **Area value:** rounded mean of its bits.
- **Total:** round(Σ w·v / Σ w) over the areas with a value. `score` is null when `n < 2`.

- [ ] **Step 1: Write the failing tests** (`tests/score-logic.test.js`):
  - `all null → total { score: null, n: 0 }` and every area v null.
  - health from check 15, sleep 8 h, protein 160/160 → health.v 100; check 3 → bit 0.
  - money: spent 600, budget 1200, day 15 of 30 → 100; spent 1050 (ratio 1.75) → 0; spent 750 (ratio 1.25) → 50.
  - total re-weighs: health 80 + prod 40 only → `{ score: 60, n: 2 }`; health alone → `{ score: null, n: 1 }`.
  - weighted: all five areas 100 except money 0 → score 85.
  - each bit's `text` is German, e.g. `'Protein 140 / 160 g'`, `'Schlaf 7,5 h'`, `'2 Aufgaben'`, `'50 min Fokus'`.
- [ ] **Step 2:** Run `node --test tests/score-logic.test.js`. Expected: FAIL (module missing).
- [ ] **Step 3:** Implement `js/areas/score/logic.js`.
- [ ] **Step 4:** Run again. Expected: PASS.
- [ ] **Step 5:** Commit: `feat(score): score logic – five weighted areas, missing data re-weighed`.

### Task 2: Habits (logic and store)

**Files:**
- Create: `js/areas/routines/habits.js`
- Test: `tests/habits.test.js`

**Interfaces:**
- Produces (pure):
  - `cleanHabits(raw) → [{ id, name, emoji, days: number[] /* dayIdx 0=Mo */, arch: boolean }]`
  - `plannedOn(h, day) → boolean`
  - `dayStatus(habits, map, day) → { done, planned }` (archived habits excluded)
  - `streak(h, map, today) → { cur, best }`
  - `yearGrid(habits, map, today) → [{ d, lvl: null|0|1|2 }]`, 371 cells ending on today's week (Sunday last).
- Produces (store):
  - `habits(ctx)`
  - `saveHabit(ctx, { id?, name, emoji, days })`
  - `setArchived(ctx, id, bool)`
  - `deleteHabit(ctx, id)`: removes the habit and its ticks
  - `toggleHabit(ctx, id, day)`
  - `habitMap(ctx)`
  - keys `rout.habits`, `rout.habitdays`

- [ ] **Step 1: Write the failing tests:**
  - **Streak with gaps:** habit on Mo/Mi/Fr, done Mo Mi Fr Mo (four planned days) → cur 4. Days off do not break it.
  - **Open today:** today planned and open → cur still counts back from yesterday. A planned past day missed → cur resets.
  - **Best streak:** best ≥ cur and is kept after a break.
  - **dayStatus:** ignores archived habits.
  - **yearGrid:** lvl 2 when all planned are done, 1 when some, 0 when none, null when none planned. Length 371.
  - **deleteHabit:** removes the ticks from `rout.habitdays`.
  - **cleanHabits:** drops entries without a name and caps names at 60 characters.
- [ ] **Step 2:** Run `node --test tests/habits.test.js`. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run. Expected: PASS.
- [ ] **Step 5:** Commit: `feat(habits): habit logic – streaks over planned days, year grid`.

### Task 3: Focus timer logic and store

**Files:**
- Create: `js/areas/focus/logic.js`
- Test: `tests/focus-logic.test.js`

**Interfaces:**
- Consumes: `clockStart`, `clockElapsed`, `clockPause`, `clockResume` from `js/core/guided.js`.
- Produces:
  - `POMO = { work: 25, short: 5, long: 15, rounds: 4 }`
  - `newRun({ mode: 'pomo'|'free', min, kind: 'lernen'|'projekt'|'sonst', ref, note }, nowMs) → run`, where run is `{ id, mode, phase: 'work'|'break'|'wait', round, planMin, clock, kind, ref, note, startMs }`
  - `left(run, nowMs) → seconds`
  - `advance(run, nowMs) → { sessions: [session], run: run|null }`. It catches up: the work phase is finished at its planned end, a break follows in pomo mode, and after the break the run waits in phase `'wait'` for "Weiter". It is idempotent: calling it twice with the same now adds nothing.
  - `cancel(run, nowMs) → session|null` (≥ 5 min in the work phase)
  - `pause` / `resume`
  - `session = { id, start /* HH:MM */, min, kind, ref, note }`
- Store functions:
  - `focusDays(ctx)`
  - `addSession(ctx, day, s)`: dedupes by id; the id is the run id plus the round
  - `getRun(ctx)` / `setRun(ctx, run|null)` (key `focus.run`)
  - `dayMinutes(list)`
  - `weekMinutes(map, mondayDay)`
  - `byRef(map, fromDay, toDay)`
  - `focusStreak(map, today)`

- [ ] **Step 1: Write the failing tests:**
  - **left():** pomo 25 min, 10 min later → left 900.
  - **App closed past the work end:** `advance` at +27 min returns 1 session (25 min) and a break run.
  - **Idempotent:** at +27 again on the returned run, 0 new sessions.
  - **Past the break:** pomo at +40 → session and run in phase `'wait'`.
  - **Long break:** the 4th round's break is 15 min.
  - **Free mode:** at end → session and run null.
  - **cancel:** at 4 min → null; at 12 min → session min 12.
  - **Pause:** the paused time does not count.
  - **addSession:** the same id twice is stored once.
  - **focusStreak:** counts days with minutes > 0 back from today; an empty today does not break it.
- [ ] **Step 2:** Run `node --test tests/focus-logic.test.js`. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run. Expected: PASS.
- [ ] **Step 5:** Commit: `feat(fokus): focus timer logic – pomodoro and free, catches up while closed`.

### Task 4: Score inputs per day

**Files:**
- Create: `js/areas/score/data.js`
- Test: `tests/score-data.test.js`

**Interfaces:**
- Consumes:
  - `parts`, `total` (Task 1);
  - `dayStatus`, `habits`, `habitMap` (Task 2);
  - `focusDays`, `dayMinutes` (Task 3);
  - `morningWithFitbit`, `healthOf` (`js/core/fitbit.js`);
  - `checkSum`, `hoursInBed` (`recovery/logic.js`);
  - `totals` (`training/logic.js`) with `DEF` and `dayIdx`;
  - `foodTotals`, `latestWeight`, `proteinTarget` (`food/logic.js`);
  - `summaryFor` (`routines/index.js`);
  - `db.list`, `db.budgets`, `budgetRows`, `filterTx` (cockpit).
- Produces:
  - `dayInputs(ctx, day) → inp` (Task 1 shape)
  - `scoreFor(ctx, day) → { day, parts, score, n, live }`
  - `history(ctx, endDay, n) → [{ day, score }]`

**What counts as "recorded" for each input:**

| Input | Rule |
|---|---|
| check | full morning check (checkSum not null) |
| sleepH | Fitbit `sleep.asleep` / 60, else bed/wake from the morning check |
| train | null on a rest day or with no plan; today: only when done > 0; past day: when `train.sess` has any entry at all (the user trains with the app), else null |
| protein | food entry with at least one meal and a weight-based target |
| steps | Fitbit `steps` |
| tasks | count of task/ptask/stask with `done && upd === day && src !== 'notion'`; null when 0 and focusMin is 0 (the area stays empty) |
| focusMin | sum of `focus.days[day]`; null when 0 and tasks is 0 |
| learnMin | focus kind lernen/projekt plus log `min` on that day; null when the sum is 0 |
| money | only with budgets: plan = Σ budgets, spent = Σ positive actual over `budgetRows` for the month from the 1st to day |
| routines | null when nothing is ticked that day |
| habits | null when nothing is planned that day |

- [ ] **Step 1: Write the failing tests**, with a memBackend store and fixed `now`:
  - empty store → `scoreFor().score === null`;
  - morning check 12/15 + 7.5 h + a done task → score with n 2;
  - Notion task done today is not counted;
  - rest day → train null;
  - today with 0 sets → train null; yesterday with 0 sets and `train.sess` not empty → train 0;
  - focus session kind lernen 50 min + log 34 min → learnMin 84;
  - `live` true only for today.
- [ ] **Step 2:** Run `node --test tests/score-data.test.js`. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run. Expected: PASS.
- [ ] **Step 5:** Commit: `feat(score): day inputs from training, recovery, food, tasks, focus, budget, routines and habits`.

### Task 5: Pages, routes, navigation, overview tile

**Files:**
- Create: `js/areas/score/index.js`, `js/areas/focus/index.js`
- Modify:
  - `js/areas/routines/index.js` (+ view): Gewohnheiten tab
  - `js/core/routes.js`
  - `js/areas/cockpit/nav.js`
  - `js/areas/cockpit/ui.js` (`FAMILY` += `score`, `focus`)
  - `js/app.js` (`AREAS`, header chip)
  - `js/areas/cockpit/home.js` (score tile)
  - `styles.css`
- Test: `tests/score-pages.test.js`

**Interfaces:**
- Routes:
  - `#score` → `{ area: 'score', day: null }`
  - `#score/YYYY-MM-DD` → `{ area: 'score', day }`
  - `#fokus` → `{ area: 'focus' }`
  - `#routinen/gewohnheiten` → `{ area: 'routines', view: 'habits' }`
- Nav:
  - `['score', '#score', 'Tages-Score']` in the first group after Übersicht;
  - `['focus', '#fokus', 'Fokus']` in Planen;
  - new icons `score` and `focus` in `P`.
- `focusChip(ctx) → html`: a link "Fokus bis HH:MM" when a run is in phase work. `app.js` `header()` appends it.
- **Focus page:**
  - Mode selection (segmented control): Pomodoro / Frei with a minutes field (15–180).
  - Art: Lernen (subject text with datalist from exams and stasks), Projekt (select of projects), Sonstiges.
  - Note field, then Start.
  - While running: big countdown, phase and round, Pause/Weiter, Abbrechen.
  - Stats: today, week, streak, and minutes per subject or project this week.
  - `mount` runs a 1 s interval that updates only the countdown text and calls `advance`. It plays the sound from `guided.js` and vibrates (`navigator.vibrate`) on a phase change. It clears the interval on navigate.
- **Score page:**
  - Ring, "läuft noch" for today, "aus n von 5 Bereichen";
  - five rows with `pbar` and the bits' texts;
  - 30-day bar list with links to `#score/<day>`;
  - Ø 7 days and Ø 30 days (only days with a score);
  - ‹ › day buttons.
- **Overview tile `score`:**
  - ring, five mini bars, 7-day pills, "Fokus heute n min";
  - the habits due today as tick buttons (`data-a="habit"`), handled in `home.js onClick` through `toggleHabit`.
- **Gewohnheiten tab:**
  - list with tick for today, streak "n Tage · beste n" and a 30-day strip;
  - "Neue Gewohnheit" form: name, emoji, weekday buttons, or täglich;
  - edit, archive, delete with a second tap to confirm;
  - year grid;
  - an archived section that is collapsed.

- [ ] **Step 1: Write the failing tests:**
  - parseRoute for the four routes;
  - score page renders "Noch zu wenig Daten" on an empty store and the five area names with data;
  - focus page renders Start and, with a running run in the store, the countdown and "Abbrechen";
  - Gewohnheiten tab lists a saved habit with "Tage";
  - home render contains `w-score`;
  - `focusChip` is empty without a run.
- [ ] **Step 2:** Run `node --test tests/score-pages.test.js`. Expected: FAIL.
- [ ] **Step 3:** Implement the pages, routes, nav, tile and CSS (dense grid from 1240 px: `.w-score` span 4).
- [ ] **Step 4:** Run `npm test`. Expected: all pass. Existing nav and overview tests may need their expected lists extended; that is intended.
- [ ] **Step 5:** Commit: `feat: Tages-Score page and tile, Fokus page, Gewohnheiten tab`.

### Task 6: Sync, backup, English, cache

**Files:**
- Modify:
  - `js/core/sync.js`: add `focus\.days` to `SYNC`
  - `js/core/backup.js`: `PER_KEY` += `focus.days`, `rout.habitdays`
  - `js/core/lang-en.js`
  - `sw.js`: v28 and new files
- Test: `tests/score-pages.test.js` (extend)

- [ ] **Step 1: Write the failing tests:**
  - `syncable('focus.days')` true, `syncable('focus.run')` false, `syncable('rout.habits')` true;
  - backup restore merges `rout.habitdays` per day;
  - `tr()` for the new fixed texts: 'Tages-Score' → 'Daily score', 'Noch zu wenig Daten' → 'Not enough data yet', 'aus {n} von {n} Bereichen' → 'from {n} of {n} areas', 'Gewohnheiten' → 'Habits', 'Fokus' → 'Focus';
  - `sw.js` contains `ki-apps-v28` and `js/areas/score/logic.js`.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement, adding EN entries for every new German text.
- [ ] **Step 4:** Run `npm test`. Expected: all pass, including the "no digit in EN key" test.
- [ ] **Step 5:** Commit: `feat: score, focus and habits sync, back up and speak English; cache v28`.

### Task 7: Browser check

- [ ] Start the preview `ki-apps`, open `#uebersicht`, `#score`, `#fokus`, `#routinen/gewohnheiten` at 1400 px and 375 px.
- [ ] Check: no console errors, no horizontal overflow; a habit tick changes the score; a 1-minute free focus session is saved after waiting, and after a reload during the run.
- [ ] Clear the test data from localStorage afterwards.
