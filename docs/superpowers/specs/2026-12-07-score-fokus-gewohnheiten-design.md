# Tages-Score, Fokus-Timer und Gewohnheiten – Design

Stand: 7.12.2026 · Paket 6

## Warum

Life OS sammelt viele Daten: Morgen-Check, Training, Ernährung, Aufgaben, Arbeitsstunden, Budget und Routinen. Bisher siehst du sie nur einzeln. Paket 6 bringt drei Funktionen, wie man sie aus echten Apps kennt:

1. **Ein Tages-Score**, der alles zu einer Zahl von 0 bis 100 zusammenfasst.
2. **Zwei neue Datenquellen**, die dem Score bisher fehlen:
   - der **Fokus-Timer** liefert Fokuszeit;
   - die **Gewohnheiten** liefern Disziplin.

Die drei Teile sind ein Paket, weil Timer und Gewohnheiten genau die Lücken füllen, die der Score sonst hätte.

## Ziele

- Ein Score von 0 bis 100 pro Tag mit fester Gewichtung:
  - Gesundheit 25 %
  - Produktivität 25 %
  - Lernen & Karriere 25 %
  - Finanzen 15 %
  - Disziplin 10 %
- Jeder Teilwert zeigt, woraus er entsteht, z. B. „Protein 140 / 160 g“. Der Score ist nachvollziehbar und keine Blackbox.
- Ein Fokus-Timer (Pomodoro oder freie Dauer). Jede Sitzung ist einem Fach oder Projekt zugeordnet.
- Eigene Gewohnheiten mit Serien und einer Jahresansicht.

## Nicht-Ziele

- **Keine Push-Erinnerungen.** Die kommen in einem eigenen Paket.
- **Keine einstellbare Gewichtung.** Die Gewichte sind fest, wie gewünscht.
- **Kein Score für Claude/MCP** in diesem Paket.
- **Kein automatischer Business-Log-Eintrag aus dem Timer.** Sonst würden Stunden doppelt zählen.

## Anti-Ziele

Diese Fälle wären ein Fehlschlag, selbst wenn alles technisch funktioniert:

- **Ein Tag ohne Eingaben sieht aus wie ein schlechter Tag.** Fehlende Daten dürfen nie als 0 zählen.
- **Ein Ruhetag senkt den Gesundheitswert.**
- **Der Score erfindet Werte.** Wie im Wochenrückblick gilt: nichts geschätzt.

## Ansatz

Alles wird im bestehenden Vanilla-JS-Muster gebaut:

- reine Logik in `logic.js`, mit Tests;
- Ansicht in `view.js`;
- Daten im Store unter `ki.`.

Der Score wird **nicht gespeichert, sondern jedes Mal aus den vorhandenen Daten berechnet**. So ist er auch für vergangene Tage immer konsistent: Ändert man nachträglich einen Eintrag, stimmt der Score sofort.

Zwei Alternativen habe ich verworfen:

- **Score täglich speichern:** Das ergibt veraltete Werte, sobald man nachträgt.
- **Score auf dem Server berechnen:** Dann ginge nichts mehr ohne Server, und die App ist offline-fähig.

## 1. Tages-Score

### Teilwerte

Jeder Teilwert liegt zwischen 0 und 100 oder ist `null` (keine Daten). Jeder Teilwert ist der Durchschnitt seiner vorhandenen Bausteine.

| Bereich | Gewicht | Bausteine (nur wenn Daten da sind) |
|---|---|---|
| Gesundheit | 25 | **Morgen-Check:** Summe 3–15, umgerechnet auf 0–100.<br>**Schlaf:** Stunden im Bett bzw. von Fitbit; 8 h = 100, linear.<br>**Training:** erledigte Sätze durch geplante Sätze. Ruhetage zählen nicht.<br>**Protein:** Ist durch Ziel, höchstens 100.<br>**Schritte (Fitbit):** 8000 = 100. |
| Produktivität | 25 | **Erledigte Aufgaben an dem Tag** (Aufgaben, Projekt- und Schulaufgaben): 3 = 100.<br>**Fokuszeit gesamt:** 120 min = 100. |
| Lernen & Karriere | 25 | **Fokuszeit der Art Lernen oder Projekt plus Business-Log-Minuten:** 120 min = 100. |
| Finanzen | 15 | **Ausgaben im Monat bis heute im Verhältnis zum anteiligen Budget:**<br>bis 100 % des Anteils = 100; ab 150 % = 0; dazwischen linear.<br>Ohne Budgets: `null`. |
| Disziplin | 10 | **Routinen:** Anteil der abgehakten Schritte morgens und abends.<br>**Gewohnheiten:** Anteil der für den Tag geplanten, die erledigt sind. |

- **Gesamtwert:** Summe aus Gewicht × Teilwert, geteilt durch die Summe der Gewichte aller Bereiche mit Daten, gerundet.
- **Weniger als 2 Bereiche mit Daten:** kein Score. Stattdessen der Hinweis „Noch zu wenig Daten“.
- **Anzeige:** „aus 3 von 5 Bereichen“.
- **„Erledigt an dem Tag“:** `done === true` und `upd === Tag`. Aufgaben aus Notion (`src: 'notion'`) zählen nicht. Ihr `upd` ist das Sync-Datum, nicht das Erledigt-Datum.
- **Heute:** Der Wert heißt „läuft noch“, weil er über den Tag wächst.

### Oberfläche

**Neue Kachel auf der Übersicht, „Tages-Score“:**
- Ring mit Zahl;
- darunter die fünf Bereiche als kleine Balken;
- ein 7-Tage-Verlauf.

**Neue Seite `#score` in der Navigation unter „Übersicht“:**
- großer Ring;
- pro Bereich der Balken und die Bausteine als Text;
- 30-Tage-Verlauf als Balkendiagramm (Tippen zeigt den Tag);
- Ø der Woche und Ø des Monats;
- Tag wählbar mit ‹ ›.

```
  ╭────╮   Tages-Score · läuft noch
  │ 72 │   aus 4 von 5 Bereichen
  ╰────╯
  Gesundheit      ████████░░  82   Morgen-Check 12/15 · Schlaf 7,5 h · Protein 140/160 g
  Produktivität   ██████░░░░  60   2 Aufgaben · 50 min Fokus
  Lernen & Karr.  ███████░░░  70   84 min (Fokus 50 + Business Log 34)
  Finanzen        ──────────  –    keine Budgets
  Disziplin       █████████░  90   Routinen 9/10 · Gewohnheiten 3/3
```

## 2. Fokus-Timer

**Neue Seite `#fokus`** in der Navigation unter „Planen“.

### Modi

- **Pomodoro 25 / 5:** nach 4 Runden 15 Minuten Pause.
- **Frei:** 15 bis 180 Minuten.

### Vor dem Start

- Art wählen: **Lernen** (Fach als Text, Vorschläge aus Klassenarbeiten und Schulaufgaben), **Projekt** (Liste der Projekte) oder **Sonstiges**.
- Optional eine Notiz.

### Während der Sitzung

- **Läuft weiter, wenn man die App schließt.** Start und Pausen werden als Zeitstempel gespeichert, mit den vorhandenen `clockStart` / `clockElapsed` aus `core/guided.js`.
- **Am Ende:** Ton (vorhandenes Audio aus `guided.js`) und Vibration.
- **Wenn die App zu war:** Beim Öffnen zählt die Sitzung bis zum geplanten Ende.

### Speichern

- Jede beendete Fokusphase wird ein Eintrag in `focus.sessions` (Objekt pro Tag, wie `rout.days`): `{ id, start, min, kind: 'lernen'|'projekt'|'sonst', ref, note }`.
- Bei „Abbrechen“ zählen begonnene Minuten ab 5 Minuten. Darunter wird nichts gespeichert.

### Statistik auf der Seite

- Heute, diese Woche, Serie der Tage mit Fokus;
- Minuten je Fach und je Projekt (aktuelle Woche).

### Weitere Stellen

- **Übersicht:** kleine Zeile „Fokus heute 50 min“ in der Score-Kachel.
- **Laufender Timer:** schmale Leiste oben auf jeder Seite, mit Restzeit und Tippen zum Öffnen.

## 3. Gewohnheiten

**Neue Ansicht „Gewohnheiten“** im Bereich Routinen, als eigener Reiter neben Morgen und Abend.

### Eine Gewohnheit hat

- Name;
- Tage: täglich oder bestimmte Wochentage;
- optional ein Emoji;
- archiviert ja/nein.

Gespeichert wird in `habit.list`.

### Abhaken

- Erledigt-Status pro Tag in `habit.days`, z. B. `{ '2026-12-07': { id: true } }`.
- Abhaken geht auf der Gewohnheiten-Seite und in der Score-Kachel der Übersicht.

### Serie

- Die Serie zählt aufeinanderfolgende **geplante** Tage, die erledigt sind. Tage, an denen die Gewohnheit nicht geplant ist, unterbrechen nichts.
- Heute zählt erst, wenn abgehakt. Heute offen bricht die Serie nicht.
- Dazu wird die beste Serie angezeigt.

### Jahresansicht

- Ein Raster mit 53 × 7 Kacheln für die letzten 12 Monate.
- Kachel gefüllt, wenn an dem Tag alle geplanten Gewohnheiten erledigt sind; halb gefüllt bei einem Teil.
- Pro Gewohnheit eine eigene Mini-Ansicht der letzten 30 Tage.

### Löschen und Archivieren

- **Löschen** fragt nach und entfernt auch die Haken.
- **Archivieren** behält die Geschichte.

## Querschnitt

- **Backup:** Neue Schlüssel `focus.sessions` und `habit.days` kommen in `PER_KEY` (`core/backup.js`), `habit.list` wird normal gesichert.
- **Server-Abgleich:** In `core/sync.js` prüfen, ob neue Schlüssel ausdrücklich aufgenommen werden müssen.
- **Englisch:** Alle neuen Texte kommen in `lang-en.js`, Zahlen in Schlüsseln als `{n}`.
- **Beispieldaten:** Score, Timer und Gewohnheiten nutzen keine `cx.`-Beispieldaten. Im Beispielmodus rechnet der Score mit den Cockpit-Beispieldaten und den echten Körperdaten, wie die Übersicht heute.
- **Cache:** Service-Worker-Cache auf `ki-apps-v28`, neue Dateien in die Cache-Liste.
- **Tests:** Reine Logik mit `node:test`:
  - Score-Teilwerte, Umgewichtung und fehlende Daten;
  - Serie mit Lücken und nicht geplanten Tagen;
  - Timer-Zustand nach geschlossener App;
  - Render-Tests für die drei Seiten;
  - englische Texte.

## Was dem Umsetzenden überlassen bleibt

- Genaue Farben und Abstände, passend zu den bestehenden Kacheln.
- Wo genau die Bausteine im Code ihre Werte holen: die vorhandenen `summary`-Funktionen der Bereiche nutzen, wo sie passen.
- Ob die Score-Kachel eine bestehende Kachel ersetzt oder dazukommt. Vorgabe: Sie kommt dazu, im dichten Raster ganz oben neben der Agenda.
