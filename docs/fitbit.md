# Fitbit in Life OS (Google Health API)

Der Server liest über die **Google Health API** deine Fitbit-Daten – nur lesen: Schlaf (Zeiten und Phasen), Ruhepuls, HRV, Hauttemperatur-Abweichung, SpO2, Schritte, Aktivzonen-Minuten und Trainings. Das passiert mit dem Zeitplan aus [automatik.md](automatik.md) alle 15 Minuten. Bettzeit, Aufstehzeit und Ruhepuls landen im Morgen-Check, solange du dort nichts eingetragen hast; das, was du selbst einträgst, gilt immer.

Die alte Fitbit-Schnittstelle ist seit November 2026 abgeschaltet; die Google Health API ist der Nachfolger.

## 1. Google Health in der App
Die Uhr ist mit der Fitbit- bzw. Google-Health-App eingerichtet und mit **deinem Google-Konto** angemeldet. Ohne diese Verknüpfung meldet Google beim Verbinden „nicht verknüpft“.

## 2. Google-Cloud-Projekt (ca. 10 Minuten)
1. <https://console.cloud.google.com> → oben **Projekt auswählen → Neues Projekt** → Name „Life OS“ → Erstellen.
2. **APIs & Dienste → Bibliothek** → „Google Health API“ suchen → **Aktivieren**.
3. **Google Auth Platform** (bzw. „OAuth-Zustimmungsbildschirm“) → **Jetzt starten**:
   - App-Name „Life OS“, deine E-Mail als Support- und Kontakt-Adresse.
   - Zielgruppe: **Extern**. Veröffentlichungsstatus bleibt **Test**.
   - **Testnutzer**: dein Google-Konto (das von der Uhr) hinzufügen.
4. **Datenzugriff → Bereiche hinzufügen** → nach „Google Health API“ filtern und diese drei anhaken:
   - `…/auth/googlehealth.sleep.readonly`
   - `…/auth/googlehealth.health_metrics_and_measurements.readonly`
   - `…/auth/googlehealth.activity_and_fitness.readonly`
5. **Clients → Client erstellen** → Anwendungstyp **Webanwendung**, Name „Life OS Server“.
   **Autorisierte Weiterleitungs-URI**:
   `https://PROJEKT.supabase.co/functions/v1/lifeos/google/callback` (PROJEKT = deine Supabase-Projektkennung)
   → Erstellen → **Client-ID** und **Clientschlüssel** kopieren. Den Clientschlüssel nicht in einen Chat geben.

## 3. Supabase
1. **SQL Editor** → Inhalt von [`supabase/migrations/004_google.sql`](../supabase/migrations/004_google.sql) → **Run**.
2. **Edge Functions → Secrets**: `GOOGLE_CLIENT_ID` und `GOOGLE_CLIENT_SECRET` eintragen.
3. Funktion `lifeos` mit der neuen [`index.ts`](../supabase/functions/lifeos/index.ts) aktualisieren (Code ersetzen → Deploy).

## 4. Verbinden
Life OS → **Einstellungen → Fitbit → Mit Google verbinden** → Google-Konto wählen.
Google warnt „Google hat diese App nicht überprüft“ – das ist richtig so, es ist deine eigene App: **Erweitert → Weiter zu Life OS** → alle Häkchen erlauben.
Danach kommst du zurück in die App („Fitbit verbunden ✓“). Mit dem nächsten Lauf des Zeitplans (oder dem Sofort-Test aus [automatik.md](automatik.md)) erscheinen die Werte unter **Gesundheit → Fitbit** und im **Morgen-Check**.

## Alle 7 Tage neu verbinden
Solange das Google-Projekt im Status **Test** ist, läuft die Anmeldung nach 7 Tagen ab. Die App zeigt dann in **Jetzt wichtig** „Fitbit neu verbinden“ – ein Tipp in den Einstellungen, und es läuft wieder. Für eine dauerhafte Anmeldung müsste Google die App prüfen (Sicherheitsprüfung für Gesundheitsdaten) – für eine Ein-Personen-App lohnt sich das nicht.

## Was wohin geht
| Fitbit | Life OS |
|---|---|
| Hauptschlaf (Start, Ende, Phasen) | Morgen-Check: Ins Bett / Aufstehen; Gesundheit: letzte Nächte |
| Ruhepuls | Morgen-Check, Gesundheit, Deload-Anzeichen „Ruhepuls erhöht“ |
| HRV, Hauttemperatur, SpO2 | Gesundheit → Fitbit |
| Schritte, Aktivzonen-Minuten | Gesundheit → Fitbit |
| Trainings (z. B. Laufen) | Gesundheit → Letzte Trainings von der Uhr |
| alles davon | Claude: „Was steht heute an?“ |

Der Erholungswert der Fitbit-App selbst steht (noch) nicht in der Google Health API; Life OS nutzt die Einzelwerte.
