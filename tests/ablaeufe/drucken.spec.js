// Drucken: Druckansicht und PDF für Übungspläne, Behandlungspläne und Befunde
import fs from 'node:fs';
import path from 'node:path';
import { APPORDNER } from '../hilfe/einstellungen.js';
import { Nachbau } from '../hilfe/supabase.js';
import { test, pruefe } from '../hilfe/app.js';

const A4 = 1123; // Höhe einer Seite in Punkten, die App rechnet das PDF in doppelter Größe
const IPHONE_GRENZE = 16_777_216; // größtes Bild in Bildpunkten, das iPhones bis iOS 17 verarbeiten

// Textmenge wie in echten Plänen, jede Übung mit einem großen Bild
function vorbereitet(uebungenJeTier) {
  const nachbau = new Nachbau({ tiere: 6, uebungenJeTier });
  nachbau.ohnePhasen();
  nachbau.bild = fs.readFileSync(path.join(APPORDNER, 'public/favicon.png'));
  nachbau.db.exercises.forEach((u, i) => Object.assign(u, {
    description: 'Kurze Beschreibung der Übung mit etwa achtzig Zeichen, wie sie dort üblich ist.',
    instructions: Array.from({ length: 8 }, (_, k) => `Schritt ${k + 1} ruhig ausführen und den Hund dabei gerade stehen lassen`.slice(0, 50 + k)),
    image_url: `http://mock.localhost:4999/storage/v1/object/public/exercise-images/d${i}.png`,
  }));
  return nachbau;
}

const druck = (app) => app.seite.locator('#print-view');
const pdfKnopf = (app) => druck(app).locator('[data-pv="pdf"]');
const blatt = (app) => app.seite.evaluate(() => {
  const { body } = document.querySelector('[data-pv="frame"]').contentDocument;
  return { hoehe: body.scrollHeight, uebungen: body.querySelectorAll('.exercise').length, text: body.innerText.replace(/\u00a0/g, ' ') };
});

// Wartet auf das PDF, lädt es herunter und sieht hinein
async function pruefePdf(app, name) {
  await pruefe('Das PDF ist fertig', () => pdfKnopf(app).isEnabled(), true, 30_000);
  const seite = await blatt(app);
  await pruefe('Es passt auch auf älteren iPhones in den Speicher', 2 * 794 * 2 * seite.hoehe < IPHONE_GRENZE);
  const [datei] = await Promise.all([app.seite.waitForEvent('download'), pdfKnopf(app).click()]);
  const inhalt = fs.readFileSync(await datei.path(), 'latin1');
  const seiten = (inhalt.match(/\/Type \/Page\b/g) || []).length;
  const noetig = Math.ceil(seite.hoehe / A4);
  await pruefe('Die Datei hat den richtigen Namen', datei.suggestedFilename().replaceAll('_', ' '), name); // die Technik von Safari macht unter Linux aus Leerzeichen Unterstriche
  await pruefe('Sie ist ein PDF mit Bildern', [inhalt.startsWith('%PDF-'), inhalt.includes('/Subtype /Image')], [true, true]);
  await pruefe('Sie hat so viele Seiten wie nötig', seiten >= noetig && seiten <= noetig + 1);
  return seite;
}

for (const [praxis, anzahl] of [['fitfundog', 2], ['fitfundog', 4], ['fitfundog', 5], ['fitfundog', 6], ['fitfundog', 7], ['fitfundog', 8], ['fitfundog', 9], ['fitfundog', 11], ['animalbalance', 5]]) {
  test(`Übungsplan mit ${anzahl} Übungen, ${praxis}`, async ({ oeffne }) => {
    const app = await oeffne({ nachbau: vorbereitet(anzahl), praxis, als: 'admin' });
    const tier = praxis === 'fitfundog' ? 'Bello01' : 'Abby01';
    await app.tippeAufKarte(tier, 'Übungsplan drucken');
    const { uebungen, text } = await pruefePdf(app, `Uebungsplan ${tier}.pdf`);
    await pruefe('Alle Übungen stehen auf dem Plan', uebungen, anzahl);
    await pruefe('Kein Text fehlt', /undefined|\[object|NaN|Invalid Date/.test(text), false);
    if (praxis === 'animalbalance') await pruefe('Der Plan nennt die eigene Praxis und nicht Fit Fun Dog', [/balance\.example\.org/.test(text), /FUN\s+DOG|fit-?fun-?dog/i.test(text)], [true, false]);
  });
}

for (const [sprache, name, muster] of [['en', 'Exercise Plan Bello01.pdf', /S T E P\s+B Y\s+S T E P/], ['es', 'Plan de ejercicios Bello01.pdf', /P A S O\s+A\s+P A S O/]]) {
  test(`Übungsplan in einer anderen Sprache: ${sprache}`, async ({ oeffne }) => {
    const app = await oeffne({ nachbau: vorbereitet(3), als: 'admin', speicher: { app_lang: sprache } });
    await app.tippeAufKarte('Bello01', 'Übungsplan drucken');
    const { text } = await pruefePdf(app, name);
    await pruefe('Die Überschriften sind übersetzt', muster.test(text));
    await pruefe('Keine ist deutsch geblieben', /Ü ?B ?U ?N ?G|S C H R I T T|T E R M I N|pro Woche|Video zur Übung/.test(text), false);
  });
}

test('Pläne einer Praxis ohne Webseite und Mailadresse', async ({ oeffne }) => {
  const nachbau = vorbereitet(2);
  Object.assign(nachbau.praxis('animalbalance'), { website_url: null, contact_email: null, contact_phone: null, booking_url: null, app_url: null, logo_url: null, logo_dark_url: null });
  const app = await oeffne({ nachbau, praxis: 'animalbalance', als: 'admin' });
  await app.tippeAufKarte('Abby01', 'Übungsplan drucken');
  const uebungsplan = await pruefePdf(app, 'Uebungsplan Abby01.pdf');
  await pruefe('Auf dem Übungsplan fehlt kein Text', /undefined|null/.test(uebungsplan.text), false);
  await druck(app).locator('[data-pv="close"]').click();
  await app.tippe('Pläne');
  await app.seite.locator('button[title="Plan drucken"]').first().click();
  const behandlungsplan = await pruefePdf(app, 'Behandlungsplan- Plan 1.pdf');
  await pruefe('Auf dem Behandlungsplan auch nicht', /undefined|null/.test(behandlungsplan.text), false);
});

test('Behandlungsplan drucken', async ({ oeffne }) => {
  const app = await oeffne({ nachbau: vorbereitet(3), als: 'admin' });
  await app.tippe('Pläne');
  await app.seite.locator('button[title="Plan drucken"]').first().click();
  const { uebungen } = await pruefePdf(app, 'Behandlungsplan- Plan 1.pdf');
  await pruefe('Alle vier Übungen des Plans stehen darauf', uebungen, 4);
});

test('Befund drucken', async ({ oeffne }) => {
  const nachbau = new Nachbau();
  const app = await oeffne({ nachbau, als: 'admin' });
  await app.tippeAufKarte('Bello06', 'Befundung');
  await app.tippe(/Befund vom/);
  await app.tippe('Bericht');
  await app.tippe('PDF erstellen');
  const { text } = await pruefePdf(app, `Befund Bello06 ${nachbau.db.assessments[0].assessed_on.split('-').reverse().join('.')}.pdf`);
  await pruefe('Darauf stehen das Tier und die Texte', [/Befund für Bello06/.test(text), /Empfehlung/i.test(text)], [true, true]);
});

test('Auf dem Handy öffnet sich das Teilen-Menü', async ({ oeffne }) => {
  const app = await oeffne({
    nachbau: vorbereitet(2), als: 'admin',
    vorher: () => {
      Object.defineProperty(navigator, 'canShare', { configurable: true, value: () => true });
      Object.defineProperty(navigator, 'share', { configurable: true, value: async ({ files }) => { window.geteilt = `${files[0].name} ${files[0].type}`; } });
    },
  });
  await app.tippeAufKarte('Bello01', 'Übungsplan drucken');
  await pruefe('Das PDF ist fertig', () => pdfKnopf(app).isEnabled(), true, 30_000);
  await pruefe('Der Knopf heißt dort anders', () => pdfKnopf(app).innerText(), 'PDF teilen / drucken');
  await pdfKnopf(app).click();
  await pruefe('Geteilt wird die PDF-Datei', () => app.seite.evaluate(() => window.geteilt), 'Uebungsplan Bello01.pdf application/pdf');
});

test('Druckansicht schließen, während das PDF entsteht', async ({ oeffne }) => {
  // Das Programm für das PDF kommt erst an, wenn die Ansicht schon wieder zu ist
  let angefragt = false, liefere;
  const freigabe = new Promise((fertig) => { liefere = fertig; });
  const app = await oeffne({
    nachbau: vorbereitet(2), als: 'admin',
    stoere: (kontext) => kontext.route('**/assets/html2canvas*', async (route) => { angefragt = true; await freigabe; await route.continue(); }),
  });
  await app.tippeAufKarte('Bello01', 'Übungsplan drucken');
  await pruefe('Das PDF ist in Arbeit', () => angefragt);
  await druck(app).locator('[data-pv="close"]').click();
  liefere();
  await app.ruhe(3000);
  await pruefe('Die Druckansicht bleibt zu', await druck(app).count(), 0);
  await pruefe('Im Fehlerprotokoll steht nichts', app.meldungen(), []);
});
