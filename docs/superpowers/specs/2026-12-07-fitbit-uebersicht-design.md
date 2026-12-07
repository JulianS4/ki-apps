# Fitbit auf einen Blick (Paket 7) – kurzes Design

## Warum
Die Fitbit-Werte kommen seit heute über die Google Health API (cx.health). Julian will in Life OS keine Analyse – dafür gibt es die Google-Health-App –, sondern auf Handy und PC in ein paar Sekunden sehen, wie Schlaf, Erholung und Bewegung stehen, und dann weitermachen. Das ist das Prinzip der ganzen App; dieses Paket setzt es für Fitbit um.

## Ziele
- Gesundheit → Fitbit: drei Karten mit Mini-Grafik statt sechs Kärtchen mit nur dem letzten Wert.
  - **Schlaf:** große Zahl = letzte Nacht (h min), Balken der letzten 7 Nächte, Linie bei 8 h.
  - **Erholung:** Ruhepuls und HRV, je große Zahl + Linie der letzten 14 Tage; dein Normalbereich grau dahinter.
  - **Bewegung:** Schritte heute (bisher) groß, Balken der letzten 7 Tage, Linie bei 8000.
- Jede Zahl mit Pfeil und Wort gegen **dein Normal** (Ø der 30 Tage davor): „besser“, „schlechter“, „wie sonst“. Beim Ruhepuls ist weniger besser.
- SpO2 und Hauttemperatur nur als eine kleine Zeile; als Hinweis hervorgehoben nur, wenn etwas auffällt (SpO2 unter 94 %, Hauttemperatur ±1 °C oder mehr).
- Übersicht: die Gesundheits-Kachel bekommt eine Zeile „Schlaf · Ruhepuls · Schritte“.

## Nicht-Ziele
- Keine Tabelle der Nächte, keine Trainingsliste, keine Zeitraumwahl, keine Schlafphasen-Grafik – das kann die Google-Health-App.
- Kein Umbau der übrigen Bereiche (eigener Schritt danach).
- Nichts am Server.

## Anti-Ziele
- Kein Wert, der als „schlecht“ markiert wird, nur weil Daten fehlen; fehlende Tage sind Lücken, nicht 0.
- Kein Urteil gegen feste Normwerte – verglichen wird mit dir selbst.

## Ansätze
1. **Eigene kleine SVG-Grafiken im Stil der App (gewählt).** Wie die vorhandenen `spark`/`pills`: leicht, offline, gleiche Farben, Tooltip per `title`.
2. Die vorhandene große `barChart` aus dem Cockpit nutzen – zu viel (Zeitraumwahl, Achsen) für einen Blick.
3. Eine Diagramm-Bibliothek – widerspricht „kein Build, offline“.

## Festgelegt (meine Entscheidungen)
- **Normal:** Mittelwert und Streuung der Werte der 30 Tage vor dem gezeigten Wert, ab 5 Werten; sonst kein Pfeil. „Besser/schlechter“ erst ab einer halben Streuung Abstand, sonst „wie sonst“.
- Fehlen 7 Nächte bzw. 14 Tage, bleiben die Stellen leer; mit weniger als 2 Werten keine Linie.
- Am Anfang gibt es nur 14 Tage Verlauf (der Server sammelt bis 120 Tage) – der Normalbereich erscheint, sobald genug da ist.
- Karten in `.cards`: auf dem Handy untereinander, am PC nebeneinander.
- Englisch für alle neuen Texte; Cache v30.

## Dem Bauenden überlassen
Genaue Abstände, Balkenbreiten und Rundungen im Rahmen der vorhandenen Stile.
