# Life OS automatisch: Notion, Google Kalender, Pläne

Danach holt der Server alle 15 Minuten selbst, was sich in Notion und im Google Kalender geändert hat, und deine Geräte übernehmen es beim nächsten Abgleich. „Life OS aktualisieren“ brauchst du für Notion nicht mehr.

Voraussetzung: Server und API laufen ([server.md](server.md), [api.md](api.md)).

## 1. Notion freigeben (5 Minuten)

1. <https://www.notion.so/profile/integrations> → **Neue Integration** → Name „Life OS“, Typ **Intern**, dein Workspace → Speichern.
2. Bei **Funktionen** reicht **Inhalte lesen** (Schreiben und Kommentare aus).
3. **Interner Integrations-Token** anzeigen und kopieren (beginnt mit `ntn_`). Nicht in einen Chat geben.
4. Die Integration für die sechs Datenbanken freigeben – jeweils Datenbank öffnen → **•••** → **Verbindungen** → „Life OS“:
   Konten & Vermögen · Vermögensverlauf · Transactions · Bereiche · Business Log · Säulen-Check-in.
   (Gibst du die übergeordnete Seite frei, sind alle darunter mit dabei.)

## 2. Google Kalender (2 Minuten)

Google Kalender im Browser → Zahnrad → **Einstellungen** → links deinen Kalender wählen → ganz unten **Privatadresse im iCal-Format** kopieren.
Wer diese Adresse hat, kann den Kalender lesen – wie ein Passwort behandeln. Bei Bedarf lässt sie sich dort zurücksetzen.

## 3. In Supabase eintragen

1. Supabase → **Edge Functions** → **Secrets** (bzw. Manage secrets):
   - `NOTION_TOKEN` = der Token aus Schritt 1
   - `GCAL_ICS_URL` = die iCal-Adresse aus Schritt 2
2. Die Funktion `lifeos` mit der neuen Version aktualisieren: Funktion öffnen → Code → alles ersetzen durch [`supabase/functions/lifeos/index.ts`](../supabase/functions/lifeos/index.ts) → **Deploy**. „Verify JWT“ bleibt aus.

## 4. Zeitplan einrichten

1. In der App → **Einstellungen → API-Schlüssel**: neuer Schlüssel „Zeitplan“, **nur** „Abgleich starten“ anhaken → erzeugen → Schlüssel kopieren.
2. Supabase → **SQL Editor** → Inhalt von [`supabase/migrations/003_sync.sql`](../supabase/migrations/003_sync.sql) einfügen.
   Vorher ersetzen: `PROJEKT` durch deine Projekt-Kennung (der Teil vor `.supabase.co`) und beide `lo_…` durch den Schlüssel → **Run**.
3. Sofort testen statt 15 Minuten warten: den Block „Run the fetch right now“ unten in der Datei (ohne `--`) ausführen, dann
   `select status_code, content from net._http_response order by created desc limit 1;`
   Erwartet: `200` und `"notion": {"ok": true …}`, `"kalender": {"ok": true …}`. Steht dort ein `fehler`, sagt er, was fehlt.

Ab dann: Notion-Änderungen erscheinen spätestens nach ~16 Minuten in der App (15 Minuten Zeitplan + 1 Minute Abgleich), Termine im **Kalender**, in **Jetzt wichtig** und bei Claude unter „Was steht heute an?“.

## Trainings- und Ernährungsplan

Die Pläne liegen jetzt in Life OS. Ändern kannst du sie
- in der App (Training → „Plan bearbeiten“, Ernährung → Gerichte / Supplements → „Bearbeiten“), oder
- über Claude: „Tausch im Trainingsplan Nordics gegen Glute Ham Raises“. Dafür braucht der Claude-Schlüssel die Rechte **Trainingsplan ändern** bzw. **Ernährungsplan ändern** – in den Einstellungen einen neuen Schlüssel mit diesen Rechten erzeugen und den Connector damit neu verbinden.

Gleich benannte Übungen behalten ihre Historie. Die Notion-Seiten „Trainingsplan“ und „Ernährungsplan“ werden nicht mehr gelesen – sie sind ab jetzt Archiv.
