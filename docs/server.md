# Life OS mit eigenem Server (Supabase) einrichten

Einmalig, etwa 10 Minuten. Danach gleichen sich alle Geräte von selbst ab.

## 1. Projekt anlegen
1. Auf supabase.com ein Projekt **life-os** anlegen, Region **Frankfurt (eu-central-1)**.
   Das Datenbank-Passwort in den Passwort-Manager.
2. **SQL Editor → New query**: den Inhalt von
   [`supabase/migrations/001_kv.sql`](../supabase/migrations/001_kv.sql) einfügen → **Run**.
   Ergebnis: „Success. No rows returned“.

## 2. Deinen Nutzer anlegen
1. **Authentication → Users → Add user → Create new user**: deine E-Mail und ein eigenes,
   starkes Passwort (Passwort-Manager), „Auto Confirm User“ anhaken.
2. **Authentication → Sign In / Providers**: „Allow new users to sign up“ **ausschalten**.
   So kann sich niemand sonst ein Konto in deinem Life OS anlegen.

## 3. Life OS verbinden (auf jedem Gerät)
1. In Supabase **Project Settings → API**: die **Project URL** und den öffentlichen Schlüssel
   (**publishable** bzw. **anon**) kopieren. Den **service_role**- bzw. **secret**-Schlüssel nie
   verwenden oder weitergeben.
2. Life OS → **Einstellungen → Server & Abgleich**: URL und Schlüssel eintragen → **Verbinden**.
3. E-Mail und Passwort aus Schritt 2 → **Anmelden**.

Beim ersten Anmelden lädt das Gerät alles hoch, was es hat; ein zweites Gerät bekommt es beim
eigenen ersten Anmelden und ergänzt seine Einträge. Es wird nichts gelöscht.
Tipp: vorher in den Einstellungen ein Backup speichern.

## Was abgeglichen wird
Finanzen, Aufgaben & Projekte, Business Log, Ausbildung, Agents, Wissen, Säulen-Check-ins,
Training, Recovery, Ernährung, Routinen, Gewicht, Messungen und Quartals-Check.

Bleibt auf dem Gerät: Akzentfarbe, Beispieldaten, Arena-Verbindung, Körperfotos und
Vault-Anhänge (die kommen in einem eigenen Schritt in einen privaten Speicher).

## Wie der Abgleich arbeitet
- Life OS arbeitet weiter zuerst auf dem Gerät und funktioniert offline.
- Abgeglichen wird beim Öffnen, jede Minute, kurz nach jeder Eingabe und beim Schließen.
- Haben zwei Geräte dasselbe geändert, werden die Änderungen Eintrag für Eintrag
  zusammengeführt; nur wenn genau derselbe Wert auf beiden Seiten geändert wurde, gewinnt die
  neuere Änderung.
- Sicherheit: Jede Zeile gehört einem Nutzer; die Datenbank liefert sie nur an diesen Nutzer
  (Row Level Security). Der öffentliche Schlüssel allein öffnet nichts.

## Eigene API

Wie Claude und andere Tools Life OS lesen und Einträge anlegen: [api.md](api.md).

## Automatisch

Notion, Google Kalender und die Pläne: [automatik.md](automatik.md).

## Fitbit

Schlaf, Puls, HRV und Trainings von der Uhr: [fitbit.md](fitbit.md).
