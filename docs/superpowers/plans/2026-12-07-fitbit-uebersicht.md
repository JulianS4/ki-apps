# Fitbit auf einen Blick – Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Gesundheit → Fitbit zeigt Schlaf, Erholung und Bewegung als drei Karten mit Mini-Grafik und Vergleich mit dem eigenen Normal; die Übersichts-Kachel bekommt eine Fitbit-Zeile.

**Architecture:** Reine Rechenfunktionen in `js/areas/body/glance.js` (aus `cx.health`), HTML/SVG in `js/areas/body/glanceview.js`. `body/view.js` ersetzt `fitbitBlock` durch die neue Ansicht, `body/index.js` liefert `glance(...)` statt `fitbitOf`. Die Übersicht nutzt `glanceLine`.

**Tech Stack:** Vanilla JS ES-Module, SVG als String, `node --test`.

**Spec:** `docs/superpowers/specs/2026-12-07-fitbit-uebersicht-design.md`

## Global Constraints
- Normal = Mittelwert und Streuung (Standardabweichung) der Werte der 30 Tage vor dem gezeigten Tag, nur ab 5 Werten.
- Urteil ab einer halben Streuung Abstand, sonst „wie sonst“; Ruhepuls: weniger ist besser.
- Schlaf: 7 Nächte, Linie bei 8 h (480 min). Erholung: 14 Tage. Schritte: 7 Tage, Linie bei 8000.
- Hinweis nur bei SpO2 < 94 % oder |Hauttemperatur| ≥ 1 °C.
- Fehlende Tage sind Lücken (null), nie 0. Unter 2 Werten keine Linie.
- Englische Schlüssel ohne Ziffern; Cache `ki-apps-v30`.

## Review Focus
- Nur 1–4 Tage Daten (frisch verbunden): kein Pfeil, keine Normal-Fläche, Karten trotzdem da → Test in Task 1 und 2.
- Schritte von heute sind ein halber Tag: kein Urteil für heute → Test in Task 1.
- Letzte Nacht fehlt (Uhr nicht getragen): große Zahl zeigt die letzte vorhandene Nacht mit Datum → Test in Task 1.
- Status „neu-verbinden“: Hinweis bleibt sichtbar → Test in Task 2.
- Alle Werte gleich (Streuung 0): kein Teilen durch 0, Urteil „wie sonst“ → Test in Task 1.

---

### Task 1: Rechenteil `glance.js`

**Files:** Create `js/areas/body/glance.js`; Test `tests/fitbit-glance.test.js`

**Interfaces – Produces:**
- `series(days, pick, end, n) → [{ d, v }]` – n Tage bis `end`, älteste zuerst, `v` Zahl oder `null`.
- `normal(days, pick, before) → { avg, sd, n } | null` – Werte der 30 Tage vor `before`.
- `verdict(v, nm, lowerBetter) → 'besser' | 'schlechter' | 'wie sonst' | null` (null ohne Normal).
- `glance(h, today) → { status, at, sleep, rhr, hrv, steps, spo2, temp, warn }`
  - `sleep`: `{ last: { d, v } | null, bars: series(7, bis last.d bzw. today), normal, verdict }` (v in Minuten)
  - `rhr`, `hrv`: `{ last, line: series(14, bis today), normal, verdict }`
  - `steps`: `{ last, today: last.d === today, bars: series(7, bis today), normal, verdict }` (verdict null, wenn heute)
  - `spo2`, `temp`: `{ d, v } | null`; `warn`: Liste deutscher Sätze, z. B. `'SpO2 niedrig: 92 %'`, `'Hauttemperatur +1,2 °C'`.
- `PICK = { sleep, rhr, hrv, steps, spo2, temp }` – Getter je Tag (`sleep` = `day.sleep.asleep`).

- [ ] Test: Lücken bleiben null; `normal` null unter 5 Werten; Streuung 0 → „wie sonst“; Ruhepuls tiefer = „besser“; HRV höher = „besser“; Schritte heute → verdict null; fehlende letzte Nacht → `sleep.last.d` ist die vorige; SpO2 92 → warn; temp 0,4 → kein warn.
- [ ] `node --test tests/fitbit-glance.test.js` → FAIL (Modul fehlt).
- [ ] Implementieren.
- [ ] Test → PASS; Commit.

### Task 2: Ansicht auf Gesundheit

**Files:** Create `js/areas/body/glanceview.js`; Modify `js/areas/body/view.js` (`fitbitBlock` raus), `js/areas/body/index.js` (`fitbitOf` → `glance(healthOf(store), dayOf(ctx))`), `styles.css`; Test `tests/fitbit-glance.test.js`

**Interfaces – Produces:** `fitbitGlance(g) → html`, `bars(series, { goal, fmt, label }) → svg`, `line(series, { normal, fmt, label }) → svg`, `glanceLine(g) → string` (für Task 3).

- [ ] Test: drei Karten „Schlaf“, „Erholung“, „Bewegung“; SVG mit `role="img"` und Werten im `aria-label`; Normal-Fläche nur mit Normal; „Letzte Nächte“-Tabelle und Trainingsliste weg; „Anmeldung abgelaufen“ bei Status `neu-verbinden`; ohne `cx.health` kein Fitbit-Block.
- [ ] FAIL sehen; implementieren (Balken/Punkte mit `<title>` als Tooltip, Ziel-Linie gestrichelt, Text in Textfarben); PASS; Commit.

### Task 3: Übersicht, Englisch, Cache

**Files:** Modify `js/areas/cockpit/home.js` (`healthTile`), `js/core/lang-en.js`, `sw.js` (v30 + 2 Dateien), `tests/score-pages.test.js` (v30); Test `tests/fitbit-glance.test.js`

- [ ] Test: Kachel enthält `glanceLine` („Schlaf 7 h 12 · Ruhepuls 52 · 6.430 Schritte“); neue Texte haben Englisch; sw nennt beide Dateien und v30.
- [ ] FAIL; implementieren; ganze Suite grün; Commit.

### Abschluss
Browser-Check mit Testdaten in `ki.cx.health` bei 375 px und 1400 px, danach Testdaten entfernen.
