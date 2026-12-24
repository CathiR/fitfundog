// Fasst einen Lauf auf Deutsch zusammen: im Terminal und auf GitHub auf der Seite des Laufs
import fs from 'node:fs';
import path from 'node:path';
import { stripVTControlCharacters } from 'node:util';
import { APP_VERSION } from './einstellungen.js';

// Meldung ohne Farben, Leerzeilen und Wiederholungen, höchstens 14 Zeilen
const kurz = (fehler) => stripVTControlCharacters(fehler.message || fehler.value || '').replace(/^Error: /, '').split('\n').filter((z, i, alle) => z.trim() && !alle.slice(0, i).includes(z)).slice(0, 14).join('\n');
// Jede Prüfung ist ein Schritt der Art "expect". Was darin noch einmal geprüft wird, zählt nicht extra.
const zaehle = (schritte) => schritte.reduce((summe, s) => summe + (s.category === 'expect' ? 1 : zaehle(s.steps)), 0);
const mehrzahl = (n, eins, viele) => `${n} ${n === 1 ? eins : viele}`;

export default class Bericht {
  fehler = []; // Fehler außerhalb eines Tests, zum Beispiel beim Start
  onBegin(_, gesamt) { this.gesamt = gesamt; }
  onError(fehler) { this.fehler.push(fehler); }
  printsToStdio() { return false; }

  onEnd(ergebnis) {
    const tests = (this.gesamt?.allTests() || []).filter((t) => t.results.length);
    if (!tests.length && ergebnis.status === 'passed') return; // es wurden nur Tests aufgelistet
    const letztes = (t) => t.results.at(-1);
    const mitAusgang = (ausgang) => tests.filter((t) => t.outcome() === ausgang);
    const name = (t) => `${path.basename(t.location.file, '.spec.js')}: ${t.title}`;
    const fehlgeschlagen = mitAusgang('unexpected');
    const wacklig = mitAusgang('flaky');
    const bekannt = [...new Set(tests.flatMap((t) => letztes(t).annotations.filter((a) => a.type === 'Bekannter Fehler').map((a) => a.description)))];
    const sekunden = Math.round(ergebnis.duration / 1000);

    const zeilen = [
      fehlgeschlagen.length || ergebnis.status !== 'passed' ? `## Nicht in Ordnung: ${fehlgeschlagen.length} von ${mehrzahl(tests.length, 'Ablauf', 'Abläufen')}` : '## Alles in Ordnung',
      `Version ${APP_VERSION}, ${mehrzahl(tests.length, 'Ablauf', 'Abläufe')} mit ${mehrzahl(tests.reduce((summe, t) => summe + zaehle(letztes(t).steps), 0), 'Prüfung', 'Prüfungen')} in ${Math.floor(sekunden / 60)}:${String(sekunden % 60).padStart(2, '0')} Minuten.`,
    ];
    if (ergebnis.status === 'timedout') zeilen.push('Der Lauf wurde abgebrochen, weil er zu lange dauerte.');
    if (fehlgeschlagen.length || this.fehler.length) zeilen.push('### Fehler');
    const kasten = (fehler) => zeilen.push('```', fehler.map(kurz).join('\n\n'), '```');
    if (this.fehler.length) kasten(this.fehler);
    for (const test of fehlgeschlagen) { zeilen.push(`**${name(test)}**`); kasten(letztes(test).errors); }
    if (wacklig.length) zeilen.push('### Erst beim zweiten Versuch in Ordnung', ...wacklig.map((t) => `- ${name(t)}`));
    if (bekannt.length) zeilen.push('### Bekannte Fehler der App, noch offen', ...bekannt.map((satz) => `- ${satz}`));

    const text = zeilen.join('\n').replace(/\n(?=### |\*\*)/g, '\n\n') + '\n';
    console.log('\n' + text);
    if (!process.env.GITHUB_STEP_SUMMARY) return;
    fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, text + '\n');
    // Im Protokoll des Laufs zusätzlich, was beim Fehler auf der Seite stand
    for (const test of [...fehlgeschlagen, ...wacklig]) {
      const datei = test.results.find((r) => r.status !== 'passed')?.attachments.find((a) => a.name === 'error-context')?.path;
      const seite = datei && fs.existsSync(datei) && fs.readFileSync(datei, 'utf8').match(/```yaml\n([^]*?)\n```/)?.[1];
      if (seite) console.log(`::group::Seite beim Fehler, ${name(test)}\n${seite.split('\n').slice(0, 150).join('\n')}\n::endgroup::`);
    }
  }
}
