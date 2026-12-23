# Ponytail-Test (23.12.2026)

Aufgabe (beide Läufe gleich): "Zeige auf der Startseite an, wie viele Tage seit dem letzten Training vergangen sind."
Ausgangsstand ab81381, je eine Kopie, Modell claude-sonnet-5-6, ein Lauf je Variante. Nichts davon ging live.

| | mit Ponytail | ohne Ponytail |
|---|---|---|
| Tokens gesamt | 109.230 | 121.516 |
| Zeit | 88 s | 122 s |
| Werkzeug-Aufrufe | 10 | 14 |
| index.html | +9 / -1 Zeilen | +9 / -0 Zeilen |
| zusätzliche Testdatei | ja, 18 Zeilen | nein |
| Prüffälle bestanden (DE+EN) | 12 von 12 | 10 von 12 |

Prüffälle: kein Training, heute, gestern, vor 5 Tagen, zwei Einträge, Eintrag mit Datum in der Zukunft.
Die zwei Fehler ohne Ponytail betreffen den Zukunfts-Eintrag (zeigt "heute"); im normalen Gebrauch vermutlich selten.
Ohne Training zeigt "mit" keine Zeile, "ohne" einen Hinweis; beides wurde als richtig gewertet.

Grenzen: nur ein Lauf je Variante, kein Durchschnitt. Die Token-Zahl ist nur als Summe bekannt.
Dass der Lauf ohne Ponytail die Regeln nicht nutzte, beruht auf der Anweisung; das Protokoll war nicht einsehbar.
