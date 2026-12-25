# Tests der App

Die Tests öffnen die fertig gebaute App im Browser, bedienen sie wie eine Person und prüfen, was zu sehen ist und was gespeichert wird. Das geschieht für beide Praxen, als Praxis und als Besitzer, auf Deutsch, Englisch und Spanisch, in Chrome und mit der Technik von Safari.

Die Datenbank ist dabei nachgebaut, alle Tiere und Personen sind erfunden. Es gibt keine Verbindung zur echten Datenbank.

## Wann sie laufen

GitHub startet sie nach jedem Hochladen von selbst, auf jedem Branch (`.github/workflows/tests.yml`). Nach etwa vier Minuten steht neben dem Commit und im Pull Request ein grüner Haken oder ein rotes Kreuz. Ein Klick darauf führt zum Lauf, und dessen Zusammenfassung nennt alle Fehler in ganzen Sätzen. Bilder und Aufzeichnungen dazu liegen zwei Wochen lang am Ende derselben Seite unter „Artifacts“.

Vor dem Mergen auf `main` abwarten, bis alles grün ist. Vercel wartet nicht darauf, es baut nach dem Merge beide Apps sofort neu.

Scheitert schon ein Schritt, der etwas holt („Pakete …“ oder „Browser holen“), liegt es nicht an der App. Dann den Lauf mit „Re-run jobs“ wiederholen.

## Selbst starten

Einmal im Hauptordner `npm ci` ausführen, dann:

```bash
cd tests
npm ci
npx playwright install chromium
npm test          # alle Abläufe, etwa 2 Minuten
npm run zufall    # zufällige Bedienung und lückenhafte Daten, etwa 10 Minuten
```

Nur einen Teil: `npx playwright test --project=chrome befundung`. Geänderten Code der App vorher mit `npm run bauen` neu bauen. Beim Suchen eines Fehlers hilft `--trace on`, danach zeigt `npx playwright show-trace ergebnisse/…/trace.zip` jeden Schritt. Die Technik von Safari: `npx playwright install webkit`, dann `--project=safari`.

## Was geprüft wird

| Datei in `ablaeufe` | Inhalt |
|---|---|
| `anmeldung` | Anmelden, Abmelden, neues Passwort, Passwort vergessen, Wechsel der Person am selben Gerät |
| `rueckkehr` | Rückkehr aus einer anderen App: Einstellungen, Mail-Vorlage und gewähltes Tier bleiben, wie sie waren, Neuigkeiten kommen dazu |
| `praxis` | Tiere und Logins anlegen und löschen, Übungen und Pläne zuweisen, auch ohne Netz |
| `befundung` | Entwürfe, Speichern mit Störungen, kein doppelter und kein verlorener Befund |
| `vorschau` | Vorschau der Besitzer-Ansicht: Speichern erst nach Rückfrage |
| `besitzer` | Abhaken, Filter, Rückmeldung, Mobilitäts-Check, Neuigkeiten, Erinnerungszeit, Konto löschen, Sprache |
| `datum` | Jahreswechsel, Zeitumstellung, Schalttag, Wochenwechsel um Mitternacht |
| `drucken` | Druckansicht und PDF für Übungsplan, Behandlungsplan und Befund |
| `zurueck-taste` | Zurück-Taste von Android schließt jedes Fenster, statt die App zu verlassen |
| `schmale-anzeige` | Kleine Handys mit 320 Punkten Breite, Schriftgröße der Eingabefelder |
| `texte` | Wörter, die in der App nicht vorkommen sollen |
| `ladefehler` | Jede Abfrage fällt einmal aus: Hinweis statt leerer Anzeige |
| `fehlerseite` | Fehlerseite statt weißer Seite, Fehlerprotokoll |
| `zufall` | Hunderte zufällige Schritte je Weg, die App darf nie abstürzen |
| `lueckenhafte-daten` | Jede Spalte einmal leer, ungewöhnliche Werte, beides gemischt (nur in Chrome) |

Dazu prüft `hilfe/pruefe-bau.js`, ob die App für Vercel richtig gebaut ist und nirgends ein geheimer Schlüssel steht.

## Was die Tests nicht sehen

- die Zugriffsregeln der echten Datenbank und den Programmtext der Edge Functions, beides ist nur vereinfacht nachgebaut
- Push-Nachrichten, Mails und das Installieren auf dem Startbildschirm
- ein echtes iPhone: Die Tests benutzen die Technik von Safari, aber unter Linux

Dafür bleibt der Test von Hand in der Vorschau.

## Regeln

- Ein roter Test wird nicht übersprungen oder abgeschwächt. Entweder ist die App zu berichtigen oder, wenn sie sich absichtlich geändert hat, der Test.
- Bekannte Fehler, die noch offen sind, stehen im Test als `bekannterFehler(…)`. Sie machen ihn nicht rot, stehen aber in jeder Zusammenfassung. Ist so ein Fehler behoben, wird der Test rot, bis die Markierung entfernt ist.
- Neue Tabelle oder Spalte in Supabase: in `hilfe/tabellen.js` eintragen, neue Datenbank-Funktion in `hilfe/supabase.js`. Unbekannte Anfragen lassen den Test scheitern, so fällt es auf.
- Dieses Repo ist öffentlich. Hier stehen nie echte Namen, Adressen oder Schlüssel.
