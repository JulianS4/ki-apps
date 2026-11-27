# Life OS mit Server, Sync und eigener API – Plan

**Ziel:** Life OS ersetzt Notion, Obsidian und Co. Alle Daten liegen in einer eigenen Supabase-Datenbank (EU, Frankfurt), sind zwischen iPhone und PC abgeglichen und über eine eigene API lesbar – für Skripte, Kurzbefehle und Claude (MCP).

**Entscheidungen (27.11.2026, mit Julian):**
- Alle Daten dürfen auf den Server, auch Gesundheit und Finanzen.
- Supabase als Backend (Postgres, Auth, Storage, Edge Functions), Region Frankfurt.
- Notion und Obsidian werden am Ende abgelöst; Markdown-Export bleibt als Ausweg.

**Leitplanken:**
- Repo bleibt öffentlich: keine Schlüssel, keine echten Daten im Code. Projekt-URL und öffentlicher (anon) Schlüssel werden – wie bei der Arena – einmal in den Einstellungen eingegeben und nur auf dem Gerät gespeichert. Der `service_role`-Schlüssel kommt nie in die App, ins Repo oder in den Chat.
- Offline-first: Die App arbeitet weiter zuerst lokal und ist ohne Netz voll benutzbar; der Server ist Abgleich und Quelle für die API.
- Zugriff nur für Julian (Row Level Security); Registrierung neuer Konten wird nach dem ersten Login abgeschaltet.
- Jedes Tool bekommt einen eigenen API-Schlüssel mit festen Rechten, einzeln sperrbar.
- Uygar-Modus und Arena (Firebase) bleiben unverändert.

---

## Phase 1 – Server, Login, Abgleich

**Warum so:** Die App speichert heute alles als JSON unter festen Schlüsseln (`cx.accounts`, `train.sess`, `food.days`, …). Phase 1 spiegelt genau diese Schlüssel auf den Server, ohne die Logik der Bereiche anzufassen. Strukturierte Tabellen für die API kommen in Phase 4 als Sichten darauf.

1. **Datenbank** (`supabase/migrations/001_kv.sql`, Julian führt es im SQL-Editor aus)
   - Tabelle `kv(user_id uuid, key text, value jsonb, rev bigint, updated_at timestamptz, deleted bool)`, Primärschlüssel `(user_id, key)`.
   - RLS: Lesen/Schreiben nur `auth.uid() = user_id`.
   - `rev` steigt bei jeder Änderung (Trigger) – Grundlage für „was ist neu seit …“.
2. **Verbindung in den Einstellungen** (`js/core/cloud.js`, `settings.js`)
   - Projekt-URL und anon-Schlüssel eingeben → prüfen → lokal speichern.
   - Login per E-Mail-Link (Magic Link); Status „verbunden als …“, Abmelden.
   - Supabase-JS wird erst geladen, wenn verbunden (wie das Firebase-SDK der Arena), mit fester Version von jsDelivr.
3. **Abgleich** (`js/core/sync.js`)
   - Jede Änderung über `store.set/remove` markiert den Schlüssel als „lokal geändert“.
   - Hochladen: geänderte Schlüssel gebündelt (kurz verzögert, beim Schließen sofort).
   - Herunterladen: beim Start, beim Zurückkehren in die App und alle 60 s alles mit `rev` > zuletzt gesehen.
   - Konflikt (beide Seiten haben denselben Schlüssel geändert): **Drei-Wege-Zusammenführung** mit dem zuletzt abgeglichenen Stand – Listen mit `id` (Konten, Buchungen, Notizen …) und Karten nach Schlüssel (`train.sess`, `food.days` …) werden pro Eintrag zusammengeführt; nur wenn derselbe Eintrag auf beiden Seiten geändert wurde, gewinnt die neuere Seite.
   - Nicht abgeglichen: Geräte-Zustand (`ui.*`, `app.full`, `arena.conn`, Entwürfe).
   - Erster Abgleich: Server leer → Gerät lädt alles hoch; Gerät leer → lädt alles herunter; beide voll → Zusammenführung wie oben, vorher automatisches Backup.
4. **Fotos und Anhänge** (`photos.js`, `vault.js`): Körperfotos und Vault-Anhänge in einen privaten Storage-Bucket; lokal bleibt der Zwischenspeicher.
5. **Anzeige:** Statuszeile „Abgeglichen 21:14“ / „Offline – wird später abgeglichen“ / Fehler mit Klartext.
6. **Tests:** Zusammenführung (Listen, Karten, gelöschte Einträge, gleicher Eintrag beidseitig), Warteschlange, erster Abgleich, kein Abgleich der Geräteschlüssel; Server im Test durch einen Speicher im Arbeitsspeicher ersetzt.

**Fertig, wenn:** Ein Eintrag auf dem iPhone erscheint ohne Zutun auf dem PC; offline Erfasstes kommt nach; zwei Geräte verlieren bei gleichzeitigen Änderungen nichts.

## Phase 2 – Notion ablösen

- Alles, was heute „in Notion ändern“ zeigt, wird in der App bearbeitbar: Kontostände mit Verlauf, geplante Budgets, Projekte mit Meilenstein und Gewinnziel, Business Log, Säulen-Check-in (sonntags als Formular in Ziele & Rückblicke).
- Ein letzter Life-OS-Import holt den vollständigen Notion-Stand; danach entfällt die Notion-Sperre (`src: notion` wird zu normalen Einträgen).
- Notion-Textseiten, die nicht im Vault stehen, werden einmalig als Notizen übernommen.

**Fertig, wenn:** Für eine Woche kein Grund mehr besteht, Notion zu öffnen.

## Phase 3 – Obsidian ablösen

- Wissen bekommt einen Editor: Markdown mit Vorschau, `[[Link]]`-Vervollständigung, Ordner, Tags, Anhänge (Bilder/PDF) per Upload, Umbenennen mit Link-Nachzug.
- Volltextsuche auf dem Server (Postgres-Volltext, deutsch) zusätzlich zur lokalen Suche.
- Export des ganzen Wissens als Obsidian-kompatibles ZIP bleibt jederzeit möglich.
- Letzter Vault-Import, danach ist die App die Quelle.

**Fertig, wenn:** Neue Notizen nur noch in Life OS entstehen und das 3D-Gehirn sie sofort zeigt.

## Phase 4 – Eigene API

- **Sichten pro Bereich** (`supabase/migrations/0xx_api.sql`): `api.accounts`, `api.transactions`, `api.tasks`, `api.projects`, `api.notes`, `api.training_sessions`, `api.morning_checks`, `api.meals`, `api.weights` … als Postgres-Sichten über die gespiegelten Daten.
- **API-Schlüssel:** Tabelle `api_keys(name, hash, scopes[], created, last_used, revoked)`. In den Einstellungen: Schlüssel erzeugen (einmal angezeigt), Rechte wählen (pro Bereich lesen/schreiben), sperren, „zuletzt benutzt“.
- **Edge Function `api`:** `GET /v1/<bereich>?since=…&limit=…`, `GET /v1/notes/search?q=…`, ausgewählte Schreibzugriffe (`POST /v1/tasks`, `POST /v1/log`, `POST /v1/transactions`). Prüft Schlüssel und Rechte, begrenzt die Anfragerate, protokolliert Zugriffe.
- **MCP-Server (Edge Function `mcp`)** für Claude: Werkzeuge wie „Bereich lesen“, „Wissen durchsuchen“, „Aufgabe anlegen“, „Wochenrückblick“. Einbindung als eigener Connector in Claude.
- **Doku** `docs/api.md` mit Beispielen (curl, iOS-Kurzbefehl).

**Fertig, wenn:** Ein iOS-Kurzbefehl und Claude mit je eigenem Schlüssel Daten lesen; ein gesperrter Schlüssel sofort nichts mehr bekommt.

## Phase 5 – Umstieg

- Eine bis zwei Wochen Parallelbetrieb, dann Notion und Obsidian nur noch Archiv.
- Tägliche automatische Sicherung der Datenbank (Supabase-Backups + wöchentlicher Export ins private OneDrive).
- Life-OS-Import-Tab bleibt für CSV und Archiv-Importe.

---

## Was Julian tun muss

1. Supabase-Konto anlegen, neues Projekt **„life-os“** in der Region **Frankfurt (eu-central-1)**, sicheres Datenbank-Passwort im Passwort-Manager.
2. Unter Authentication → Providers → Email: anlassen; unter Authentication → URL Configuration die Seiten-URL `https://julians4.github.io/ki-apps/` eintragen.
3. Wenn Phase 1 gebaut ist: SQL aus `supabase/migrations/001_kv.sql` im SQL-Editor ausführen; Projekt-URL und **anon**-Schlüssel (Settings → API) in Life OS → Einstellungen eintragen; per E-Mail-Link anmelden; danach „Allow new users to sign up“ ausschalten.
4. Für Phase 4: Supabase CLI einmal anmelden (`supabase login`), damit die Edge Functions bereitgestellt werden können – das Anmelden macht Julian selbst.

## Offene Risiken

- iOS kann Web-Apps im Hintergrund schlafen legen: Abgleich passiert beim Öffnen, nicht im Hintergrund.
- Kostenloser Supabase-Tarif pausiert Projekte nach 7 Tagen ohne Zugriff – bei täglicher Nutzung kein Thema, sonst kleiner Bezahltarif.
- Der anon-Schlüssel ist öffentlich lesbar gedacht; die Sicherheit hängt an RLS – jede Tabelle bekommt einen Test, dass fremde Nutzer nichts sehen.
