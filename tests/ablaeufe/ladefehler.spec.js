// Ladefehler: Fehlt ein Teil der Daten, sagt die App das, statt leere Listen oder falsche Zahlen zu zeigen
import { Nachbau } from '../hilfe/supabase.js';
import { test, pruefe } from '../hilfe/app.js';

const FEHLT = /Einige Daten konnten nicht geladen werden\./;
const VERALTET = /Die Daten konnten nicht aktualisiert werden\. Du siehst den letzten Stand\./;
const STOERUNG = /Verbindung gestört/;
const HAKEN_DER_WOCHE = /\/exercise_logs\?select=\*/;
const ALLE_HAKEN = /\/exercise_logs\?select=exercise_id,done_date/;
// Diese Sätze wären nach einem Ladefehler falsch
const LEER = /Noch keine Übungsvorlagen|Noch keine Behandlungspläne|Noch keine Merkblätter|Noch keine eigenen|Noch keine Beiträge|Keine Übungsvorlagen|Noch kein Feedback/;

function mitStoerung(...stoerung) {
  const nachbau = new Nachbau();
  nachbau.ohnePhasen();
  return { nachbau, behebe: nachbau.stoere(...stoerung) };
}
async function erneutVersuchen(app, knopf = 'Erneut versuchen') {
  await app.tippe(knopf);
  await app.ruhe();
}
// Die Reiter der Praxis stehen oben, weiter unten kann ein Knopf gleich heißen
async function reiter(app, name) {
  await app.knopf(name).first().click();
  if (name === 'Wissen') await app.tippe('Bibliothek');
}

// Jede Abfrage der Praxis: was fehlt, welche Anfrage, in welchem Reiter der Hinweis geprüft wird, was dort nicht stehen darf
for (const [was, methode, ende, wo, falsch] of [
  ['Haken dieser Woche', 'GET', HAKEN_DER_WOCHE, 'Zuweisen'],
  ['Haken der letzten Monate', 'GET', ALLE_HAKEN, 'Patienten', /Auffälligkeiten/],
  ['Email-Adressen', 'POST', 'get_user_emails', 'Patienten'],
  ['Rückmeldungen', 'GET', 'exercise_feedback', 'Patienten', /Auffälligkeiten/],
  ['Check-ups', 'GET', 'outcome_surveys', 'Patienten'],
  ['Merkblätter', 'GET', 'education_sheets', 'Patienten', /Kein Merkblatt/],
  ['Zuweisungen der Merkblätter', 'GET', 'patient_education', 'Patienten', /Kein Merkblatt/],
  ['Behandlungspläne', 'GET', 'plan_templates', 'Pläne'],
  ['Übungen der Pläne', 'GET', 'plan_template_exercises', 'Pläne'],
  ['Übungsvorlagen', 'GET', 'exercise_templates', 'Übungen'],
  ['Mail-Vorlagen', 'GET', 'settings', 'Patienten'],
  ['Befunde', 'GET', 'assessments', 'Patienten', /Kein Befund/],
]) test(`In der Praxis fehlen: ${was}`, async ({ oeffne }) => {
  const { nachbau, behebe } = mitStoerung(methode, ende);
  const app = await oeffne({ nachbau, als: 'admin' });
  await app.tippe('Praxis');
  const leer = [];
  for (const name of ['Patienten', 'Übungen', 'Pläne', 'Zuweisen', 'Wissen']) {
    await reiter(app, name);
    await app.ruhe(80);
    const treffer = (await app.text()).match(LEER);
    if (treffer) leer.push(`${name}: ${treffer[0]}`);
  }
  await pruefe('In keinem Reiter steht, es gebe noch nichts', leer, []);
  await reiter(app, wo);
  await app.zeigt('Ein Hinweis sagt, dass Daten fehlen', FEHLT);
  if (falsch) await app.zeigtNicht('Aus den fehlenden Daten folgt keine falsche Aussage', falsch);

  await erneutVersuchen(app);
  await app.zeigt('Bleibt die Störung, bleibt auch der Hinweis', FEHLT);
  behebe();
  await erneutVersuchen(app);
  await app.zeigtNicht('Nach der Störung lädt „Erneut versuchen“ alles nach', /Einige Daten|Die Daten konnten nicht|Konnte nicht geladen werden/);
});

test('In der Praxis fehlen: Symbole', async ({ oeffne }) => {
  const { nachbau } = mitStoerung('GET', 'practice_icons');
  const app = await oeffne({ nachbau, als: 'admin' });
  await app.zeigtNicht('Fehlende Symbole sind keinen Hinweis wert', FEHLT);
});

test('Beim Besitzer fehlen: Haken dieser Woche', async ({ oeffne }) => {
  const { nachbau, behebe } = mitStoerung('GET', HAKEN_DER_WOCHE);
  const app = await oeffne({ nachbau, als: 'besitzer 4' });
  await app.zeigt('Ein Hinweis sagt, dass Daten fehlen', FEHLT);
  await app.zeigt('Statt einer Zahl steht ein Strich', /DIESE WOCHE \|[^|]*\| – \|/);
  await app.seite.locator('.repeat-box').first().click();
  await app.zeigt('Abhaken ist gesperrt, mit Begründung', /Die Haken sind noch nicht geladen/);
  await app.seite.getByText(/^Übung F\d+/).first().click();
  await app.fenster.getByRole('button', { name: /Erledigt!/ }).first().click();
  await app.ruhe(600);
  await pruefe('Auch im Fenster der Übung wird nichts gespeichert', nachbau.geschrieben(), []);
  await app.fenster.getByRole('button').first().click();

  behebe();
  await erneutVersuchen(app);
  await app.zeigtNicht('Danach ist der Hinweis weg', FEHLT);
  const vorher = nachbau.db.exercise_logs.length;
  await app.offeneKaestchen.first().click();
  await pruefe('und Abhaken geht wieder', () => nachbau.db.exercise_logs.length, vorher + 1);
});

for (const [was, ende, falsch] of [
  ['Haken der letzten Monate', ALLE_HAKEN, /Noch kein Streak/],
  ['Rückmeldungen', 'exercise_feedback'],
  ['Check-ups', 'outcome_surveys', /Jetzt ausfüllen/],
  ['Merkblätter', 'education_sheets'],
  ['Zuweisungen der Merkblätter', 'patient_education'],
]) test(`Beim Besitzer fehlen: ${was}`, async ({ oeffne }) => {
  const { nachbau, behebe } = mitStoerung('GET', ende);
  nachbau.checkupFaellig('Bello04');
  const app = await oeffne({ nachbau, als: 'besitzer 4' });
  await app.zeigt('Ein Hinweis sagt, dass Daten fehlen', FEHLT);
  if (falsch) await app.zeigtNicht('Aus den fehlenden Daten folgt keine falsche Aussage', falsch);
  behebe();
  await erneutVersuchen(app);
  await app.zeigtNicht('„Erneut versuchen“ lädt sie nach', FEHLT);
  await app.zeigt('Der fällige Check-up steht da', /Jetzt ausfüllen/);
});

test('Beim Besitzer fehlen: Neuigkeiten', async ({ oeffne }) => {
  const { nachbau, behebe } = mitStoerung('GET', 'practice_news');
  const app = await oeffne({ nachbau, als: 'besitzer 4' });
  const glocke = app.seite.locator('button[aria-label="Neuigkeiten"]');
  await app.zeigt('Ein Hinweis sagt, dass Daten fehlen', FEHLT);
  await glocke.click();
  await app.zeigt('Im Fenster steht, dass sie nicht geladen sind', /Konnte nicht geladen werden/);
  await app.fenster.getByRole('button').first().click();
  behebe();
  await erneutVersuchen(app);
  await app.zeigtNicht('„Erneut versuchen“ lädt sie nach', FEHLT);
  await glocke.click();
  await app.zeigt('Die Neuigkeit ist da', /Text der Neuigkeit/);
});

test('Daten nur für die Praxis fehlen', async ({ oeffne }) => {
  const { nachbau } = mitStoerung('GET', 'exercise_templates');
  nachbau.stoere('POST', 'get_user_emails');
  const app = await oeffne({ nachbau, als: 'besitzer 4' });
  await app.zeigt('Der Besitzer sieht seine Übungen', /DIESE WOCHE[\s\S]*Übung F\d\d/);
  await app.zeigtNicht('Er bekommt keinen Hinweis, ihm fehlt nichts', FEHLT);
});

for (const [sprache, satz, knopf] of [['en', /Some data could not be loaded\./, 'Try again'], ['es', /Algunos datos no se pudieron cargar\./, 'Reintentar']]) {
  test(`Hinweis in der Sprache des Besitzers: ${sprache}`, async ({ oeffne }) => {
    const { nachbau, behebe } = mitStoerung('GET', HAKEN_DER_WOCHE);
    const app = await oeffne({ nachbau, als: 'besitzer 4', speicher: { app_lang: sprache } });
    await app.zeigt('Der Hinweis ist übersetzt', satz);
    behebe();
    await erneutVersuchen(app, knopf);
    await app.zeigtNicht('Nach dem Nachladen ist er weg', satz);
  });
}

test('Hinweis bei Animal Balance', async ({ oeffne }) => {
  const { nachbau, behebe } = mitStoerung('GET', 'exercise_templates');
  const app = await oeffne({ nachbau, als: 'admin', praxis: 'animalbalance' });
  await reiter(app, 'Übungen');
  await app.zeigt('Der Hinweis steht da', FEHLT);
  await app.zeigt('Die Liste sagt, dass sie nicht geladen ist', /Konnte nicht geladen werden/);
  behebe();
  await erneutVersuchen(app);
  await app.zeigt('Danach sind die Übungen da', /Übung A01/);
});

for (const [was, ende] of [['Nebenabfrage', HAKEN_DER_WOCHE], ['Hauptabfrage', 'patients']]) {
  test(`Störung erst im laufenden Betrieb: ${was}`, async ({ oeffne }) => {
    const app = await oeffne({ als: 'besitzer 4' });
    const { nachbau } = app;
    const zahlen = (await app.text()).match(/DIESE WOCHE.*WOCHEN-STREAK \| [^|]+/)?.[0];
    await pruefe('Vor der Störung stehen Zahlen da', /von \d+ Übungen/.test(zahlen));
    const behebe = nachbau.stoere('GET', ende);
    await app.vergeht(61_000);
    await app.wechsleWegUndZurueck();
    await app.zeigt('Ein Hinweis sagt, dass der letzte Stand zu sehen ist', VERALTET);
    await pruefe('Dieselben Zahlen stehen noch da', async () => (await app.text()).includes(zahlen));
    const geladen = nachbau.geladen();
    await app.wechsleWegUndZurueck();
    await pruefe('Die nächste Rückkehr versucht es sofort wieder', () => nachbau.geladen() > geladen);
    behebe();
    await erneutVersuchen(app);
    await app.zeigtNicht('Nach der Störung ist der Hinweis weg', VERALTET);
  });
}

test('Die App kommt gar nicht erst an ihre Daten', async ({ oeffne }) => {
  const { nachbau, behebe } = mitStoerung('GET', 'patients');
  const app = await oeffne({ nachbau, als: 'besitzer 4' });
  await app.zeigt('Statt leerer Listen erscheint eine Seite mit Erklärung', STOERUNG);
  await app.zeigtNicht('Zahlen stehen dort nicht', /DIESE WOCHE/);
  behebe();
  await erneutVersuchen(app);
  await app.zeigt('„Erneut versuchen“ startet die App', /DIESE WOCHE/);
});

test('Zweites Konto auf demselben Gerät, Übungen lassen sich nicht laden', async ({ oeffne }) => {
  const app = await oeffne({ als: 'besitzer 4' });
  await app.zeigt('Konto 1 sieht sein Tier', /Bello04/);
  await app.abmelden();
  const behebe = app.nachbau.stoere('GET', 'exercises');
  await app.anmelden('besitzerf5@example.org');
  await app.zeigt('Konto 2 bekommt die Seite mit Erklärung', STOERUNG);
  await app.zeigtNicht('Vom vorigen Konto ist nichts zu sehen', /Bello04|Familie Muster 4/);
  behebe();
  await erneutVersuchen(app);
  await app.zeigt('Danach sieht Konto 2 sein Tier', /Bello05/);
  await app.zeigtNicht('und nur seins', /Bello04/);
});

test('Zweites Konto auf demselben Gerät, nur die Haken fehlen', async ({ oeffne }) => {
  const app = await oeffne({ als: 'besitzer 4' });
  await app.abmelden();
  app.nachbau.stoere('GET', HAKEN_DER_WOCHE);
  await app.anmelden('besitzerf5@example.org');
  await app.zeigt('Der Hinweis sagt „fehlt“ und nicht „letzter Stand“', FEHLT);
  await app.zeigt('Konto 2 sieht sein Tier', /Bello05/);
  await app.zeigtNicht('und keins vom vorigen Konto', /Bello04/);
});

test('Die Anmeldung läuft bei offenem Fenster ab', async ({ oeffne }) => {
  const app = await oeffne({ als: 'admin' });
  await app.tippe('Patienten');
  await app.tippe('Neuer Patient');
  await pruefe('Ein Fenster ist offen', () => app.fenster.count(), 1);
  await app.anmeldungLaeuftAb();
  await app.zeigt('Die Anmeldeseite erscheint', /Willkommen zurück/);
  await pruefe('ohne das Fenster', () => app.fenster.count(), 0);
  await app.anmelden('besitzerf4@example.org');
  await app.zeigt('Das nächste Konto sieht seine Übungen', /DIESE WOCHE/);
  await app.zeigtNicht('und nichts aus der Praxis', /Praxis \|/);
  await pruefe('Kein Fenster und kein Eintrag im Verlauf bleibt vom vorigen Konto', async () => [await app.fenster.count(), await app.seite.evaluate(() => Number(history.state?.appLayer) || 0)], [0, 0]);
});
