// Schmale Bildschirme: Ältere und kleine iPhones mit vergrößerter Anzeige sind nur 320 Punkte breit
import { Nachbau } from '../hilfe/supabase.js';
import { test, pruefe, bekannterFehler } from '../hilfe/app.js';

const SCHMAL = { breite: 320, hoehe: 640 };
const LANGER_NAME = 'Prinzessin Leonie von der Alm';

function vorbereitet() {
  const nachbau = new Nachbau();
  const bello = nachbau.tier('Bello04');
  nachbau.ohnePhasen();
  nachbau.checkupFaellig('Bello04');
  nachbau.fuegeEin('patient_education', { patient_id: bello.id, sheet_id: nachbau.db.education_sheets[2].id });
  bello.name = LANGER_NAME;
  return nachbau;
}

// Der Reiter "Wissen" ist ein bekannter Fehler, siehe unten
const passt = (app, name) => pruefe(`${name}: Nichts ragt seitlich heraus`, async () => (await app.ragtHeraus()).filter((n) => n !== 'Wissen'), []);
const schliesse = (app) => app.fenster.last().getByRole('button').first().click();

for (const [sprache, melden, checkup, neuigkeiten] of [['de', 'Befund melden', /Jetzt ausfüllen/, 'Neuigkeiten'], ['en', 'Report symptom', /Start now/, 'News'], ['es', 'Reportar síntoma', /Empezar/, 'Novedades']]) {
  test(`Seiten und Fenster der Besitzer: ${sprache}`, async ({ oeffne }) => {
    const nachbau = vorbereitet();
    nachbau.uebungenVon(LANGER_NAME).forEach((uebung, i) => { uebung.repeat_count = 6 - i; });
    const app = await oeffne({ ...SCHMAL, nachbau, als: 'besitzer 4', speicher: { app_lang: sprache } });
    await passt(app, 'Startseite');
    await app.seite.locator('.ex-card').first().getByText(/^(Übung|Exercise|Ejercicio) /).click();
    await passt(app, 'Übung');
    await schliesse(app);
    await app.tippe(melden);
    await passt(app, 'Rückmeldung');
    await schliesse(app);
    await app.tippe(checkup);
    await passt(app, 'Mobilitäts-Check');
    await schliesse(app);
    await app.tippe(neuigkeiten);
    await passt(app, 'Neuigkeiten');
    await schliesse(app);
    const reiter = app.seite.locator('.nav-tab');
    await reiter.nth(1).click();
    await passt(app, 'Profil');
    await reiter.nth(2).click();
    const unterreiter = app.seite.locator('button:has(> span)').filter({ visible: true });
    await pruefe('Der Bereich Info hat vier Unterreiter', () => unterreiter.count(), 4);
    for (let i = 0; i < 4; i++) {
      await unterreiter.nth(i).click();
      await app.ruhe();
      await passt(app, `Info, Unterreiter ${i + 1}`);
    }
  });
}

test('Anmeldung und Passwort vergessen', async ({ oeffne }) => {
  const app = await oeffne(SCHMAL);
  await passt(app, 'Anmeldung');
  await app.seite.getByText(/Passwort vergessen/).click();
  await passt(app, 'Passwort vergessen');
});

test('Hinweise auf Ladefehler', async ({ oeffne }) => {
  const nachbau = vorbereitet();
  nachbau.stoere('GET', 'exercise_logs');
  nachbau.stoere('GET', '/settings');
  const besitzer = await oeffne({ ...SCHMAL, nachbau, als: 'besitzer 4', speicher: { app_lang: 'es' } });
  await besitzer.zeigt('Der Hinweis erscheint auf Spanisch', /No se pudieron|no se han podido|datos/i);
  await passt(besitzer, 'Besitzer');
  const praxis = await oeffne({ ...SCHMAL, nachbau, praxis: 'animalbalance', als: 'admin' });
  await praxis.zeigt('Der Hinweis erscheint auch in der Praxis', /konnten nicht geladen werden/);
  await passt(praxis, 'Praxis');
});

test('Rückfrage in der Vorschau mit einem langen Tiernamen', async ({ oeffne }) => {
  const app = await oeffne({ ...SCHMAL, nachbau: vorbereitet(), als: 'admin', speicher: { app_lang: 'es' } });
  await app.tippe('Vorschau');
  await passt(app, 'Vorschau');
  await app.offeneKaestchen.first().click();
  await app.zeigt('Die Rückfrage nennt das Tier', new RegExp(LANGER_NAME));
  await passt(app, 'Rückfrage');
});

test('Befundung mit Entwurf', async ({ oeffne }) => {
  const app = await oeffne({ ...SCHMAL, nachbau: vorbereitet(), als: 'admin' });
  const zurueck = (name) => app.seite.locator(`button[aria-label="${name}"]`).click();
  await app.tippeAufKarte(LANGER_NAME, 'Befundung');
  await app.tippe(/Neuer Befund/);
  for (const reiter of ['Befund', 'Verlauf', 'Notizen', 'Bericht']) {
    await app.tippe(reiter);
    await passt(app, `Befundung, ${reiter}`);
  }
  await app.tippe('Notizen');
  await app.seite.locator('textarea').first().fill('Probe');
  await zurueck('Zurück zur Übersicht');
  await app.zeigt('Der Entwurf steht in der Übersicht', /Noch nicht gespeichert/);
  await passt(app, 'Übersicht mit Entwurf');
  await app.tippe(/Weiter bearbeiten/);
  await passt(app, 'Wieder geöffneter Entwurf');
  await app.tippe('Verwerfen');
  await passt(app, 'Rückfrage zum Verwerfen');
  await app.tippe('Abbrechen');
  await zurueck('Zurück zur Übersicht');
  await zurueck('Zurück');
  await app.zeigt('Die Patientenkarte ist markiert', /Befund nicht gespeichert/);
  await passt(app, 'Patientenkarte');
  await zurueck('Abmelden');
  await app.zeigt('Beim Abmelden kommt eine Warnung', /Nicht gespeicherte Befundung/);
  await passt(app, 'Rückfrage beim Abmelden');
});

test('Reiter im Bereich Praxis', async ({ oeffne }) => {
  for (const breite of [360, 320]) {
    const app = await oeffne({ als: 'admin', breite, hoehe: 640 });
    await bekannterFehler(`Bei ${breite} Punkten Breite ragt im Bereich „Praxis“ der Reiter „Wissen“ aus dem Bildschirm`, async () => !(await app.ragtHeraus()).includes('Wissen'));
  }
});

test('Übung mit sieben Kästchen', async ({ oeffne }) => {
  const nachbau = vorbereitet();
  for (const uebung of nachbau.uebungenVon(LANGER_NAME)) uebung.repeat_count = 7;
  for (const breite of [390, 375, 360, 320]) {
    const app = await oeffne({ nachbau, als: 'besitzer 4', breite, hoehe: 640 });
    await app.seite.getByText(/^Übung F\d+/).first().click();
    if (breite > 320) await passt(app, `${breite} Punkte`);
    else await bekannterFehler('Bei 320 Punkten Breite sind im Fenster einer Übung sieben Kästchen nebeneinander zu breit', async () => !(await app.ragtHeraus()).length);
  }
});

test('Tiernamen auf der Patientenkarte', async ({ oeffne }) => {
  const nachbau = new Nachbau({ tiere: 5 });
  ['Emma', 'Bella', 'Rocky', 'Paulchen'].forEach((name, i) => { nachbau.tier(`Bello0${i + 1}`).name = name; });
  const app = await oeffne({ nachbau, als: 'admin' });
  await app.tippe('Patienten');
  const ganz = (name) => app.seite.getByText(name, { exact: true }).evaluate((el) => el.scrollWidth <= el.clientWidth + 1);
  for (const name of ['Emma', 'Bella']) await pruefe(`„${name}“ ist ganz zu lesen`, await ganz(name));
  await bekannterFehler('Tiernamen ab etwa acht Buchstaben sind auf der Patientenkarte abgeschnitten', () => ganz('Paulchen'));
});
