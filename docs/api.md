# Life OS API – einrichten und benutzen

Mit der API lesen andere Tools deine Life-OS-Daten direkt vom Server – allen voran Claude – und legen auf Wunsch Aufgaben und Notizen an. Was über die API angelegt wird, erscheint nach dem nächsten Abgleich (spätestens nach einer Minute) in der App.

Voraussetzung: Der Server aus [server.md](server.md) läuft und du bist in der App angemeldet.

## 1. Einmal einrichten (ca. 5 Minuten)

### Datenbank ergänzen
1. Supabase → dein Projekt → **SQL Editor** → **New query**.
2. Den ganzen Inhalt von [`supabase/migrations/002_api.sql`](../supabase/migrations/002_api.sql) einfügen → **Run**.
   Ergebnis „Success. No rows returned“ ist richtig.

### Server-Funktion anlegen
1. Supabase → **Edge Functions** → **Deploy a new function** → **Via Editor**.
2. Name: `lifeos` (genau so).
3. Den Inhalt der Datei vorbelegt löschen und den ganzen Inhalt von [`supabase/functions/lifeos/index.ts`](../supabase/functions/lifeos/index.ts) einfügen → **Deploy function**.
4. In der Funktion → **Details** (bzw. Settings): **Verify JWT / Enforce JWT verification ausschalten** → speichern.
   Die Funktion prüft ihre eigenen Schlüssel; mit eingeschalteter Prüfung lehnt Supabase jede Anfrage von Claude ab.

Den service_role- oder Secret-Key musst du nirgends eintragen: Supabase gibt ihn der Funktion selbst.

### Schlüssel erzeugen
App → **Einstellungen → API-Schlüssel** → Name (z. B. „Claude“), Rechte wählen → **Schlüssel erzeugen**.
Der Schlüssel (`lo_…`) und der Link für Claude werden **nur einmal** angezeigt – gleich kopieren.
Pro Tool einen eigenen Schlüssel; ein Schlüssel, der nicht mehr gebraucht wird oder in falsche Hände geraten ist, wird dort mit **Sperren** sofort ungültig.

## 2. Claude verbinden

**claude.ai / Claude-App (Desktop, Handy):** Einstellungen → **Connectors** → **Add custom connector** → Name „Life OS“, URL = der **Link für Claude** aus der App (`https://<projekt>.supabase.co/functions/v1/lifeos/mcp/lo_…`) → Hinzufügen. Danach im Chat über das Werkzeug-Menü einschalten.

Der Link enthält den Schlüssel – behandle ihn wie ein Passwort. Gib diesem Schlüssel nur die Rechte, die Claude braucht, und sperr ihn, falls der Link irgendwo landet, wo er nicht hingehört.

**Claude Code:** Schlüssel im Header statt im Link:

```
claude mcp add --transport http lifeos https://<projekt>.supabase.co/functions/v1/lifeos/mcp --header "Authorization: Bearer lo_…"
```

Claude bekommt diese Werkzeuge:

| Werkzeug | macht |
|---|---|
| `lifeos_ueberblick` | heute: offene/überfällige Aufgaben, Termine, Training, Protein & Wasser, Morgen-Check |
| `lifeos_bereich` | alle Daten eines Bereichs |
| `lifeos_suche` | Notizen, Aufgaben, Projekte durchsuchen |
| `lifeos_aufgabe_anlegen` | Aufgabe anlegen (Recht „Aufgaben anlegen“) |
| `lifeos_notiz_anlegen` | Notiz im Wissen anlegen (Recht „Notizen anlegen“) |
| `lifeos_trainingsplan_setzen` | ganzen Trainingsplan ersetzen (Recht „Trainingsplan ändern“) |
| `lifeos_ernaehrungsplan_setzen` | Gerichte und/oder Supplements ersetzen (Recht „Ernährungsplan ändern“) |

Beispiele: „Was steht heute an?“, „Was habe ich mir zu Kreatin notiert?“, „Leg mir eine Aufgabe ‚Arzt anrufen‘ für morgen an.“

## 3. REST-API für Kurzbefehle und Skripte

Basis: `https://<projekt>.supabase.co/functions/v1/lifeos/v1` · Header: `Authorization: Bearer lo_…`

| Anfrage | Antwort |
|---|---|
| `GET /v1` | Bereiche und was der Schlüssel darf |
| `GET /v1/heute` | der Tag auf einen Blick |
| `GET /v1/<bereich>` | gespeicherte Daten; Bereiche: `aufgaben`, `kalender`, `ziele`, `finanzen`, `arbeit`, `ernaehrung`, `gesundheit`, `training`, `recovery`, `notizen`, `agenten` |
| `GET /v1/suche?q=…` | Treffer in Notizen, Aufgaben, Projekten |
| `POST /v1/aufgaben` | `{"text": "…", "faellig": "2026-12-01"}` (Datum optional) |
| `POST /v1/notizen` | `{"titel": "…", "inhalt": "Markdown", "tags": ["…"]}` |
| `POST /v1/training/plan` | `{"plan": {"days": [7 Tage …]}}` – ganzer Plan, wie `GET /v1/training` ihn liefert (`train.plan`) |
| `POST /v1/ernaehrung/plan` | `{"gerichte": […], "supplements": […]}` – eins oder beides, wie in `GET /v1/ernaehrung` |
| `POST /v1/vault` | `{"name", "hash", "notes": [{"path", "text"}]}` – der Vault vom PC-Skript (Recht „Obsidian-Vault hochladen“) |
| `POST /sync` | Notion und Google Kalender jetzt holen (Recht „Abgleich starten“, für den Zeitplan – siehe [automatik.md](automatik.md)) |

```
curl -H "Authorization: Bearer lo_…" https://<projekt>.supabase.co/functions/v1/lifeos/v1/heute
curl -X POST -H "Authorization: Bearer lo_…" -H "Content-Type: application/json" \
  -d '{"text":"Arzt anrufen","faellig":"2026-12-01"}' https://<projekt>.supabase.co/functions/v1/lifeos/v1/aufgaben
```

**iOS-Kurzbefehl** (z. B. „Aufgabe in Life OS“): *Nach Eingabe fragen* → *Inhalte von URL abrufen*: URL `…/v1/aufgaben`, Methode POST, Header `Authorization` = `Bearer lo_…`, Anfragetext JSON mit `text` = Eingabe.

Fehler kommen als `{"fehler": "…"}` mit passendem Status: 401 Schlüssel fehlt/gesperrt, 403 kein Recht, 404 unbekannt, 429 mehr als 60 Anfragen pro Minute.

## Sicherheit
- In der Datenbank liegt nur der SHA-256-Fingerabdruck jedes Schlüssels, nie der Schlüssel selbst.
- Jede Anfrage wird mit Zeit, Pfad und Schlüssel protokolliert (Tabelle `api_log`, 30 Tage), „zuletzt benutzt“ steht in der App.
- Ein Schlüssel sieht nur die Daten seines Besitzers und nur die Bereiche, für die er Rechte hat.
- Neue Version der Funktion: Schritt „Server-Funktion anlegen“ mit der neuen Datei wiederholen (Funktion öffnen → Code ersetzen → Deploy).
