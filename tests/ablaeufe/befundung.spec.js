// Befundung: Der Entwurf bleibt auf dem Gerät, bis er gespeichert oder verworfen ist, und Speichern legt nichts doppelt an
import { PRAXEN } from '../hilfe/daten.js';
import { Nachbau } from '../hilfe/supabase.js';
import { test, pruefe } from '../hilfe/app.js';

const entwuerfe = (app) => app.seite.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('befund_draft_')).length);
const zurUebersicht = (app) => app.seite.locator('button[aria-label="Zurück zur Übersicht"]').click();
const notiz = async (app, i = 0) => {
  await app.tippe('Notizen');
  return app.seite.locator('textarea').nth(i);
};
const notizText = async (app, i) => (await notiz(app, i)).inputValue();
const speichere = async (app) => {
  await app.vergeht(4000); // die letzte Meldung verdeckt kurz den Knopf
  await app.tippe('Speichern');
  await app.ruhe();
};
// Neuer Befund mit einem Muskel am Hals und vier Notizen
async function schreibeBefund(app, text) {
  await app.tippe(/Neuer Befund/);
  await app.seite.locator('[aria-label="Hals"],[title="Hals"]').first().click();
  for (const name of ['M. splenius capitis', 'Verspannung', /mittel/, 'Hinzufügen']) await app.tippe(name);
  for (let i = 0; i < 4; i++) await (await notiz(app, i)).fill(`${text} ${i}`);
}

test('Entwurf übersteht Reiterwechsel, Neuladen und App-Wechsel', async ({ oeffne }) => {
  const app = await oeffne({ als: 'admin' });
  await app.tippeAufKarte('Bello01', 'Befundung');
  await app.zeigt('Die Überschrift nennt das Tier', /Befundung · Bello01/);
  await app.tippe(/Neuer Befund/);
  await zurUebersicht(app);
  await app.zeigtNicht('Ein leerer neuer Befund hinterlässt keinen Entwurf', /Entwurf/);
  await pruefe('Auch auf dem Gerät liegt kein Entwurf', await entwuerfe(app), 0);

  await schreibeBefund(app, 'Text');
  await app.tippe('Info');
  await app.tippe('Praxis');
  if (!await app.knopf('Notizen').count()) await app.tippeAufKarte('Bello01', 'Befundung');
  await pruefe('Nach dem Wechsel des Reiters ist der Entwurf noch offen', await notizText(app, 0), 'Text 0');

  await app.tippe('Info');
  await app.neuLaden();
  await app.tippe('Praxis');
  await app.tippe('Patienten');
  await app.zeigt('Nach dem Neuladen steht ein Hinweis auf der Karte des Tiers', /Befund nicht gespeichert/);
  await app.tippe('Befund nicht gespeichert');
  await app.zeigt('Ein Tipp darauf öffnet den Entwurf mit Hinweis', /Entwurf vom .*noch nicht gespeichert/);
  await pruefe('Der Entwurf ist vollständig', await notizText(app, 0), 'Text 0');
  await app.wechsleWegUndZurueck();
  await pruefe('Der Wechsel in eine andere App ändert ihn nicht', await notizText(app, 0), 'Text 0');

  await zurUebersicht(app);
  await app.zeigt('Nach dem Schließen steht der Entwurf in der Übersicht', /Entwurf vom[\s\S]*Weiter bearbeiten/);
  await app.tippe(/Weiter bearbeiten/);
  await pruefe('Er lässt sich weiter bearbeiten', await notizText(app, 3), 'Text 3');
});

test('Speichern mit Störungen legt genau einen Befund an', async ({ oeffne }) => {
  const app = await oeffne({ als: 'admin' });
  const { db } = app.nachbau;
  const befunde = db.assessments.length;
  const einzeln = db.assessment_findings.length;
  const anzahl = () => [app.nachbau.db.assessments.length - befunde, app.nachbau.db.assessment_findings.length - einzeln];
  const letzter = () => app.nachbau.db.assessments.at(-1);
  await app.tippeAufKarte('Bello01', 'Befundung');
  await schreibeBefund(app, 'Text');

  app.nachbau.stoere('POST', 'save_assessment', { mal: 1 });
  await speichere(app);
  await app.zeigt('Ein Fehler beim Speichern wird gemeldet', /Speichern fehlgeschlagen\. Der Entwurf bleibt auf diesem Gerät/);
  await pruefe('Dabei ist nichts gespeichert', anzahl(), [0, 0]);
  await pruefe('Der Entwurf ist noch da', await entwuerfe(app), 1);
  await speichere(app);
  await app.zeigt('Der zweite Versuch gelingt', /Gespeichert/);
  await pruefe('Es gibt genau einen neuen Befund mit einer Auffälligkeit', anzahl(), [1, 1]);
  await pruefe('Der Entwurf ist weg', () => entwuerfe(app), 0);

  app.nachbau.stoere('POST', 'save_assessment', { mal: 1, art: 'verloren' });
  await (await notiz(app)).fill('Nachtrag');
  await speichere(app);
  await app.zeigt('Kommt die Antwort nicht an, wird das gemeldet', /fehlgeschlagen/);
  await speichere(app);
  await pruefe('Noch einmal speichern legt nichts doppelt an', anzahl(), [1, 1]);
  await pruefe('Der Nachtrag ist gespeichert', letzter().anamnese, 'Nachtrag');

  const feld = await notiz(app);
  await app.vergeht(4000);
  await feld.fill('Stand A');
  app.nachbau.verzoegerung = 600;
  const gesendet = app.seite.waitForRequest(/save_assessment/);
  await app.tippe('Speichern');
  await gesendet;
  await feld.fill('Stand B');
  await app.ruhe();
  app.nachbau.verzoegerung = 0;
  await pruefe('Gespeichert ist der Stand beim Antippen', letzter().anamnese, 'Stand A');
  await pruefe('Was danach geschrieben wurde, steht noch da', await feld.inputValue(), 'Stand B');
  await pruefe('und gilt als ungespeichert', async () => [await app.knopf('Speichern').count(), await entwuerfe(app)], [1, 1]);
  await speichere(app);
  await pruefe('Erneut speichern übernimmt auch das', () => letzter().anamnese, 'Stand B');
  await pruefe('Danach gibt es keinen Entwurf mehr', () => entwuerfe(app), 0);
});

test('Vorhandenen Befund ändern, verwerfen und abmelden', async ({ oeffne }) => {
  const app = await oeffne({ als: 'admin' });
  await app.tippeAufKarte('Bello06', 'Befundung');
  await app.tippe(/Befund vom/);
  await app.zeigtNicht('Ein gespeicherter Befund öffnet sich ohne Hinweis', /noch nicht gespeichert/);
  await (await notiz(app)).fill('Geändert');
  await zurUebersicht(app);
  await app.zeigt('Die Übersicht markiert den geänderten Befund', /Änderungen noch nicht gespeichert/);
  await app.tippe(/Befund vom/);
  await pruefe('Die Änderung ist noch da', await notizText(app), 'Geändert');

  await app.tippe('Bericht');
  await app.tippe(/PDF/);
  await app.zeigt('Ein PDF gibt es erst nach dem Speichern', /zuerst speichern/);
  await app.tippe('Verwerfen');
  await app.tippe('Abbrechen');
  await pruefe('Verwerfen lässt sich abbrechen', await notizText(app), 'Geändert');
  await app.tippe('Verwerfen');
  await app.knopf('Abbrechen').waitFor();
  await app.tippe(/^(Verwerfen|Änderungen verwerfen|Entwurf verwerfen)$/);
  await app.zeigt('Verwerfen wird bestätigt', /Änderungen verworfen/);
  await pruefe('Der Entwurf ist weg', () => entwuerfe(app), 0);
  await app.tippe(/Befund vom/);
  await pruefe('Der gespeicherte Stand ist unverändert', await notizText(app), 'Text');

  await (await notiz(app)).fill('Offen beim Abmelden');
  await zurUebersicht(app);
  await app.seite.locator('button[aria-label="Abmelden"]').first().click();
  await app.zeigt('Abmelden warnt mit dem Namen des Tiers', /Nicht gespeicherte Befundung bei: Bello06/);
  await app.tippe('Abbrechen');
  await pruefe('Wer abbricht, behält den Entwurf', () => entwuerfe(app), 1);
  await app.abmelden();
  await app.zeigt('Abmelden führt zur Anmeldung', /Willkommen zurück/);
  await pruefe('Danach liegt kein Entwurf mehr auf dem Gerät', () => entwuerfe(app), 0);
});

test('Läuft die Anmeldung ab, bleibt der Entwurf erhalten', async ({ oeffne }) => {
  const app = await oeffne({ als: 'admin' });
  await app.tippeAufKarte('Bello01', 'Befundung');
  await schreibeBefund(app, 'Ablauf');
  await app.anmeldungLaeuftAb();
  await app.zeigt('Die abgelaufene Anmeldung führt zur Anmeldeseite', /Willkommen zurück/);
  await pruefe('Der Entwurf liegt noch auf dem Gerät', await entwuerfe(app), 1);
  await app.anmelden(PRAXEN.fitfundog.admin);
  await app.tippe('Praxis');
  await app.tippe('Patienten');
  await app.tippe('Befund nicht gespeichert');
  await pruefe('Nach neuer Anmeldung geht es dort weiter', await notizText(app), 'Ablauf 0');
});

test('Gesperrter Speicher im Browser', async ({ oeffne }) => {
  const app = await oeffne({
    vorher: () => {
      for (const name of ['localStorage', 'sessionStorage']) Object.defineProperty(window, name, { configurable: true, get() { throw new DOMException('gesperrt', 'SecurityError'); } });
    },
  });
  await app.zeigt('Statt einer weißen Seite erscheint die Anmeldung', /Willkommen zurück/);
  await app.anmelden(PRAXEN.fitfundog.admin);
  await app.zeigt('Anmelden geht', /Praxis/);
  const fragen = [];
  app.seite.on('dialog', (frage) => { fragen.push(frage.message()); frage.dismiss(); });
  await app.tippeAufKarte('Bello01', 'Befundung');
  await schreibeBefund(app, 'Sperre');
  await zurUebersicht(app);
  await pruefe('Vor dem Schließen fragt die App nach', () => fragen.length, 1);
  await pruefe('Wer nicht zustimmt, bleibt im Befund', await notizText(app), 'Sperre 0');
  await speichere(app);
  await pruefe('Speichern geht', () => app.nachbau.db.assessments.at(-1).anamnese, 'Sperre 0');
});

test('Befunde lassen sich nicht laden', async ({ oeffne }) => {
  const app = await oeffne({ als: 'admin' });
  const behebe = app.nachbau.stoere('GET', 'assessments');
  await app.tippeAufKarte('Bello06', 'Befundung');
  await app.zeigt('Die App meldet den Fehler', /Befunde konnten nicht geladen werden/);
  await app.zeigtNicht('und behauptet nicht, es gäbe keine Befunde', /Noch keine Befunde/);
  behebe();
  await app.tippe('Erneut versuchen');
  await app.zeigt('Ein neuer Versuch lädt den Befund', /Befund vom/);
  await app.zeigtNicht('Der Hinweis ist weg', /konnten nicht/);
});

test('Befund speichern bei Animal Balance', async ({ oeffne }) => {
  const nachbau = new Nachbau();
  const vorher = nachbau.db.assessments.length;
  const app = await oeffne({ nachbau, praxis: 'animalbalance', als: 'admin' });
  await app.tippeAufKarte('Abby01', 'Befundung');
  await schreibeBefund(app, 'ABC');
  await speichere(app);
  await pruefe('Es gibt einen neuen Befund', () => nachbau.db.assessments.length, vorher + 1);
  await pruefe('Er gehört zur richtigen Praxis', nachbau.db.assessments.at(-1).practice_id, PRAXEN.animalbalance.id);
});
