// Zurück-Taste (Android, Wischgeste, Browser): Sie schließt immer das oberste Fenster.
// Erst wenn nichts mehr offen ist, verlässt sie die App, und zwar beim ersten Druck.
import { Nachbau } from '../hilfe/supabase.js';
import { test, pruefe, bekannterFehler, VORSEITE } from '../hilfe/app.js';

function vorbereitet() {
  const nachbau = new Nachbau();
  nachbau.ohnePhasen();
  nachbau.checkupFaellig('Bello01');
  const { id } = nachbau.tier('Bello01');
  nachbau.fuegeEin('exercise_feedback', { exercise_id: nachbau.uebungenVon('Bello01')[0].id, patient_id: id, pain_level: 3, comment: 'Probe' });
  nachbau.fuegeEin('patient_education', { patient_id: id, sheet_id: nachbau.db.education_sheets[2].id });
  return nachbau;
}

const taste = (app) => app.seite.evaluate(() => history.back());
// Offene Fenster, Einträge der App im Verlauf des Browsers und ob die App noch da ist
const stand = (app) => app.seite.evaluate(() => ({ fenster: document.querySelectorAll('.sheet').length, eintraege: Number(history.state?.appLayer) || 0, app: !!document.getElementById('root') }));
const offen = (fenster, eintraege = fenster) => ({ fenster, eintraege, app: true });
const oberstes = (app) => app.seite.evaluate(() => ([...document.querySelectorAll('.sheet')].pop() || document.body).innerText.replace(/\n+/g, ' | '));

// Öffnet ein Fenster zweimal: einmal schließt es die Taste, einmal der Knopf im Fenster
async function pruefeFenster(app, name, muster, oeffne, { zu, tiefe = 1 } = {}) {
  await oeffne();
  await pruefe(`${name}: Fenster öffnet sich`, () => stand(app), offen(tiefe));
  await pruefe(`${name}: Inhalt stimmt`, async () => muster.test(await oberstes(app)));
  await pruefe(`${name}: Nichts ragt seitlich heraus`, () => app.ragtHeraus(), []);
  await taste(app);
  await pruefe(`${name}: Die Taste schließt nur dieses Fenster`, () => stand(app), offen(tiefe - 1));
  await oeffne();
  await pruefe(`${name}: Fenster öffnet sich erneut`, () => stand(app), offen(tiefe));
  if (zu) await app.tippe(zu);
  else await app.fenster.last().getByRole('button').first().click();
  await pruefe(`${name}: Der Knopf schließt es, im Verlauf bleibt nichts übrig`, () => stand(app), offen(tiefe - 1));
}
async function pruefeVerlassen(app) {
  await pruefe('Kein Fenster ist mehr offen', () => stand(app), offen(0));
  await taste(app);
  await pruefe('Ohne offenes Fenster verlässt die Taste die App beim ersten Druck', () => new URL(app.seite.url()).pathname, VORSEITE);
}
// Bearbeiten und Löschen auf der ersten Karte: vorletzter und letzter Knopf ohne Beschriftung
const kartenknopf = (app, vomEnde) => async () => {
  const knoepfe = app.seite.locator('.card:has(.iBtn)').first().locator('.iBtn:not([title])');
  await knoepfe.nth(await knoepfe.count() - vomEnde).click();
};
const [BEARBEITEN, LOESCHEN] = [2, 1];

test('Fenster bei Patienten', async ({ oeffne }) => {
  const app = await oeffne({ nachbau: vorbereitet(), als: 'admin', vorseite: true });
  await app.tippe('Patienten');
  await pruefeFenster(app, 'Neuer Patient', /Neuer Patient/, () => app.tippe('Neuer Patient'));
  await pruefeFenster(app, 'Patient bearbeiten', /Patient bearbeiten/, kartenknopf(app, BEARBEITEN));
  await pruefeFenster(app, 'Patient löschen', /Patient löschen\?/, kartenknopf(app, LOESCHEN), { zu: 'Abbrechen' });
  await pruefeFenster(app, 'Verlauf', /Verlauf – /, () => app.seite.locator('button[title="Verlauf anzeigen"]').first().click());
  await pruefeVerlassen(app);
});

test('Fenster bei Übungen und Plänen', async ({ oeffne }) => {
  const app = await oeffne({ nachbau: vorbereitet(), als: 'admin', vorseite: true });
  await app.tippe('Übungen');
  await pruefeFenster(app, 'Neue Übung', /Neue Übung erstellen/, () => app.tippe('Neue Übung'));
  await pruefeFenster(app, 'Übung bearbeiten', /Übung bearbeiten/, () => app.seite.locator('.card:has(.iBtn)').first().locator('.iBtn:not([title])').first().click());
  await pruefeFenster(app, 'Übungsvorlage löschen', /Übungsvorlage löschen\?/, kartenknopf(app, LOESCHEN), { zu: 'Abbrechen' });
  await pruefeFenster(app, 'Übungsvorlage ansehen', /Beschreibung|Schritt/, () => app.seite.locator('.card').getByText('Übung F01').first().click());
  await app.tippe('Pläne');
  await pruefeFenster(app, 'Neuer Plan', /Neuer Behandlungsplan/, () => app.tippe('Neuer Plan'));
  await pruefeFenster(app, 'Plan bearbeiten', /Plan bearbeiten/, kartenknopf(app, BEARBEITEN));
  await pruefeFenster(app, 'Plan löschen', /Plan löschen\?/, kartenknopf(app, LOESCHEN), { zu: 'Abbrechen' });
  await pruefeVerlassen(app);
});

test('Fenster beim Zuweisen und bei Merkblättern', async ({ oeffne }) => {
  const app = await oeffne({ nachbau: vorbereitet(), als: 'admin', vorseite: true });
  await app.tippe('Zuweisen');
  await app.seite.getByText('Bello01').first().click();
  await pruefeFenster(app, 'Übung zuweisen', /zuweisen/i, () => app.tippe('Übung zuweisen'));
  await pruefeFenster(app, 'Rückmeldungen ansehen', /Feedback vom Besitzer/, () => app.knopf(/anzeigen/).first().click());
  await pruefeFenster(app, 'Übung entfernen', /Übung entfernen\?/, () => app.seite.locator('.card .iBtn:not([title])').first().click(), { zu: 'Abbrechen' });
  await app.tippe('Wissen');
  await app.tippe('Bibliothek');
  await pruefeFenster(app, 'Neues Merkblatt', /Neues Merkblatt/, () => app.tippe('Neues Merkblatt'));
  await pruefeFenster(app, 'Merkblatt ansehen', /WAS IM KÖRPER PASSIERT/, () => app.seite.getByText(/^Merkblatt 1$/).first().click());
  await pruefeFenster(app, 'Merkblatt bearbeiten', /Merkblatt bearbeiten/, kartenknopf(app, BEARBEITEN));
  await pruefeFenster(app, 'Merkblatt löschen', /Merkblatt löschen\?/, kartenknopf(app, LOESCHEN));
  await pruefeVerlassen(app);
});

test('Fenster in der Kopfzeile und im Admin-Bereich', async ({ oeffne }) => {
  const app = await oeffne({ nachbau: vorbereitet(), als: 'admin', vorseite: true });
  await pruefeFenster(app, 'Neuigkeiten', /So sehen die Besitzer/, () => app.seite.locator('button[aria-label="Neuigkeiten"]').click());
  await pruefeFenster(app, 'Abmelden', /Abmelden\?/, () => app.seite.locator('button[aria-label="Abmelden"]').click());
  await app.tippe('Admin');
  await app.seite.getByText('Rechtliches & Feedback').first().click();
  await pruefeFenster(app, 'Feedback an die Entwicklerin', /Feedback/, () => app.tippe('Feedback an Entwicklerin'));
  await pruefeVerlassen(app);
});

test('Fenster der Besitzer', async ({ oeffne }) => {
  const app = await oeffne({ nachbau: vorbereitet(), als: 'besitzer 1', vorseite: true });
  await pruefeFenster(app, 'Übung', /Beschreibung|Schritt/, () => app.seite.getByText(/^Übung F\d+/).first().click());
  await pruefeFenster(app, 'Befund melden', /Kommentar|Schmerz/, () => app.knopf('Befund melden').first().click());
  await pruefeFenster(app, 'Check-up', /0 von 13/, () => app.tippe(/Jetzt ausfüllen/));
  await pruefeFenster(app, 'Neuigkeiten', /Text der Neuigkeit/, () => app.seite.locator('button[aria-label="Neuigkeiten"]').click());
  await app.tippe('Info');
  await app.tippe('Wissen');
  await pruefeFenster(app, 'Merkblatt', /WAS IM KÖRPER PASSIERT/, () => app.seite.getByText(/^Merkblatt \d+$/).first().click());
  await app.tippe('Profil');
  await pruefeFenster(app, 'Feedback zur App', /Feedback/, () => app.tippe(/Feedback/));
  await pruefeFenster(app, 'Konto löschen', /löschen/i, () => app.tippe(/Konto löschen/));
  await pruefeFenster(app, 'Abmelden', /Abmelden\?/, () => app.seite.locator('button[aria-label="Abmelden"]').click());
  await pruefeVerlassen(app);
});

test('Zwei Fenster übereinander', async ({ oeffne }) => {
  const app = await oeffne({ nachbau: vorbereitet(), als: 'admin', vorseite: true });
  const uebung = () => app.seite.getByText(/^Übung F\d+/).first().click();
  const erledigt = () => app.fenster.getByRole('button', { name: /Erledigt!|Zurücksetzen/ }).first().click();
  await app.tippe('Vorschau');
  await uebung();
  await pruefeFenster(app, 'Rückfrage über dem Übungsfenster', /speichern\?/, erledigt, { zu: 'Abbrechen', tiefe: 2 });
  await pruefe('Dabei ist nichts gespeichert', app.nachbau.geschrieben(), []);
  await taste(app);
  await pruefe('Der nächste Druck schließt das Übungsfenster', () => stand(app), offen(0));

  await uebung();
  await erledigt();
  await pruefe('Beide Fenster sind wieder offen', () => stand(app), offen(2));
  await app.tippe('Ja, speichern');
  await app.ruhe(900);
  const { fenster, eintraege } = await stand(app);
  await pruefe('Nach dem Speichern passt der Verlauf zu den offenen Fenstern', eintraege, fenster);
  for (let i = 0; i < fenster; i++) await taste(app);
  await pruefeVerlassen(app);
});

test('Druckansicht', async ({ oeffne }) => {
  const app = await oeffne({ nachbau: vorbereitet(), als: 'admin' });
  const druck = app.seite.locator('#print-view');
  const oeffneDruck = async () => {
    await app.tippeAufKarte('Bello01', 'Übungsplan drucken');
    await pruefe('Das PDF ist fertig', () => druck.locator('[data-pv="pdf"]').isEnabled(), true, 30_000); // früher schließen: siehe drucken.spec.js
  };
  await oeffneDruck();
  await pruefe('Die Druckansicht ist offen, mit einem Eintrag im Verlauf', async () => [await druck.count(), (await stand(app)).eintraege], [1, 1]);
  await taste(app);
  await pruefe('Die Taste schließt sie', async () => [await druck.count(), (await stand(app)).eintraege], [0, 0]);
  await oeffneDruck();
  await druck.locator('[data-pv="close"]').click();
  await pruefe('Der Knopf schließt sie auch', async () => [await druck.count(), (await stand(app)).eintraege], [0, 0]);
});

test('Ebenen der Befundung', async ({ oeffne }) => {
  const app = await oeffne({ nachbau: vorbereitet(), als: 'admin', vorseite: true });
  const ebene = async () => (await stand(app)).eintraege;
  await app.tippeAufKarte('Bello01', 'Befundung');
  await app.zeigt('Die Befundung ist offen', /Befundung · Bello01/);
  await pruefe('Übersicht: Ebene 1', ebene, 1);
  await app.tippe(/Neuer Befund/);
  await pruefe('Neuer Befund: Ebene 2', ebene, 2);
  await app.seite.locator('[aria-label="Hals"],[title="Hals"]').first().click();
  await app.zeigt('Die Auswahl für den Hals ist offen', /M\. splenius capitis/);
  await pruefe('Stelle am Körper: Ebene 3', ebene, 3);

  await taste(app);
  await pruefe('Die Taste schließt nur die Stelle', ebene, 2);
  await app.zeigtNicht('Die Auswahl ist zu', /M\. splenius capitis/);
  await app.tippe('Notizen');
  await app.seite.locator('textarea').first().fill('Zurück-Test');
  await taste(app);
  await app.zeigt('Die Taste schließt den Befund, der Entwurf steht in der Übersicht', /Entwurf vom/);
  await pruefe('Wieder Ebene 1', ebene, 1);

  await app.seite.locator('button[aria-label="Entwurf verwerfen"]').click();
  await pruefe('Rückfrage zum Verwerfen: Ebene 2', ebene, 2);
  await taste(app);
  await pruefe('Die Taste bricht das Verwerfen ab', ebene, 1);
  await app.zeigt('Der Entwurf ist noch da', /Entwurf vom/);
  await taste(app);
  await app.zeigt('Der letzte Druck führt zur Patientenliste', /Neuer Patient/);
  await pruefeVerlassen(app);
});

test('Nächste Schritte und Befundung im Wechsel', async ({ oeffne }) => {
  const app = await oeffne({ nachbau: vorbereitet(), als: 'admin', vorseite: true });
  await app.tippe('Patienten');
  await app.tippe('Neuer Patient');
  await app.fenster.getByPlaceholder('Bello', { exact: true }).fill('Wechsel');
  await app.tippe('Patient anlegen');
  await app.zeigt('Nach der Neuanlage erscheinen die nächsten Schritte', /Nächste Schritte für Wechsel/);
  await pruefe('mit einem Eintrag im Verlauf', () => stand(app), offen(1));
  await app.fenster.getByRole('button', { name: /Befund/ }).first().click();
  await app.zeigt('Von dort geht es in die Befundung', /Befundung · Wechsel/);
  await pruefe('Es bleibt bei einem Eintrag', () => stand(app), offen(0, 1));
  await taste(app);
  await app.zeigt('Die Taste führt zurück zu den nächsten Schritten', /Nächste Schritte für Wechsel/);
  await pruefe('wieder mit einem Eintrag', () => stand(app), offen(1));
  await taste(app);
  await pruefeVerlassen(app);
});

test('Scrollposition und Neuladen mit offenem Fenster', async ({ oeffne }) => {
  const app = await oeffne({ nachbau: vorbereitet(), als: 'admin' });
  const { seite } = app;
  const hoehe = () => seite.evaluate(() => Math.round(scrollY));
  // Ein Tipp auf einen sichtbaren Knopf, damit nicht schon der Test die Seite verschiebt
  const verlauf = () => seite.evaluate(() => [...document.querySelectorAll('button[title="Verlauf anzeigen"]')].find((k) => k.getBoundingClientRect().top > 200).click());
  await app.tippe('Patienten');
  await seite.evaluate(() => scrollTo(0, 900));
  await pruefe('Die Liste ist verschoben', hoehe, 900);
  await verlauf();
  await pruefe('Ein Fenster ist offen', () => stand(app), offen(1));
  await taste(app);
  await pruefe('Die Taste schließt es', () => stand(app), offen(0));
  await pruefe('Die Liste steht noch an derselben Stelle', hoehe, 900);
  await verlauf();
  await pruefe('Das Fenster ist wieder offen', () => stand(app), offen(1));
  await app.fenster.getByRole('button').first().click();
  await pruefe('Der Knopf schließt es', () => stand(app), offen(0));
  await pruefe('Die Liste steht immer noch an derselben Stelle', hoehe, 900);

  await seite.evaluate(() => scrollTo(0, 0));
  await app.tippe('Neuer Patient');
  await pruefe('Ein Fenster ist offen', () => stand(app), offen(1));
  await app.neuLaden();
  await pruefe('Nach dem Neuladen ist die App ohne Fenster da', async () => (await stand(app)).fenster, 0);
  await app.tippe('Praxis');
  await app.tippe('Patienten');
  await app.tippe('Neuer Patient');
  await pruefe('Das Fenster geht wieder auf', async () => (await stand(app)).fenster, 1);
  await taste(app);
  await pruefe('Die Taste schließt es, die App bleibt', async () => { const { fenster, app: da } = await stand(app); return [fenster, da]; }, [0, true]);
});

test('Schnelles Tippen', async ({ oeffne, browserName }) => {
  const app = await oeffne({ nachbau: vorbereitet(), als: 'admin', vorseite: true });
  await app.tippe('Vorschau');
  await app.seite.getByText(/^Übung F\d+/).first().click();
  await app.fenster.getByRole('button', { name: /Erledigt!|Zurücksetzen/ }).first().click();
  await pruefe('Zwei Fenster sind offen', () => stand(app), offen(2));
  // Safari führt von zwei Aufrufen im selben Augenblick nur einen aus, dort liegen 50 Millisekunden dazwischen
  await app.seite.evaluate((pause) => { history.back(); if (pause) setTimeout(() => history.back(), pause); else history.back(); }, browserName === 'webkit' ? 50 : 0);
  await pruefe('Zweimal schnell gedrückt schließt beide', () => stand(app), offen(0));

  await app.seite.evaluate(async () => {
    const pause = () => new Promise((weiter) => setTimeout(weiter, 20));
    for (let i = 0; i < 8; i++) {
      [...document.querySelectorAll('div')].find((d) => /^Übung F\d+/.test(d.innerText) && !d.children.length).click();
      await pause();
      document.querySelector('.sheet button')?.click();
      await pause();
    }
  });
  await app.ruhe(900);
  await pruefe('Achtmal schnell auf und zu lässt nichts übrig', () => stand(app), offen(0));
  await pruefeVerlassen(app);
});

test('Der Browser nimmt keinen Eintrag mehr an', async ({ oeffne }) => {
  const app = await oeffne({ nachbau: vorbereitet(), als: 'admin', vorseite: true });
  await app.tippe('Patienten');
  await app.seite.evaluate(() => { history.pushState = () => { throw new DOMException('Probe', 'SecurityError'); }; });
  await app.tippe('Neuer Patient');
  await pruefe('Ein Fenster öffnet sich trotzdem', () => stand(app), offen(1, 0));
  await app.fenster.getByRole('button').first().click();
  await app.ruhe(900);
  await bekannterFehler('Öffnet jemand in Safari mehr als 100 Fenster in zehn Sekunden, verlässt der Knopf zum Schließen die App. Von Hand ist das nicht zu schaffen', () => new URL(app.seite.url()).pathname !== VORSEITE);
});
