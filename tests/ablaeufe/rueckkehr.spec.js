// Rückkehr in die App: höchstens einmal pro Minute neu laden, Auswahl und Eingaben bleiben stehen
import { Nachbau } from '../hilfe/supabase.js';
import { test, pruefe, mitPush } from '../hilfe/app.js';

const MINUTE = 61_000;
async function kehreNachEinerMinuteZurueck(app) {
  await app.vergeht(MINUTE);
  await app.wechsleWegUndZurueck();
}

test('Besitzer mit zwei Tieren kehrt zurück', async ({ oeffne }) => {
  const app = await oeffne({ als: 'besitzer 1' });
  const { nachbau } = app;
  await pruefe('Der Start lädt genau einmal', nachbau.geladen(), 1);
  await app.wechsleWegUndZurueck();
  await app.wechsleWegUndZurueck();
  await app.ruhe(1000);
  await pruefe('Zwei schnelle Wechsel laden nicht neu', nachbau.geladen(), 1);

  const auswahl = app.seite.locator('select').first();
  const { id } = nachbau.tier('Bello02');
  await auswahl.selectOption(id);
  await kehreNachEinerMinuteZurueck(app);
  await pruefe('Nach mehr als einer Minute lädt die Rückkehr neu', () => nachbau.geladen(), 2);
  await pruefe('Das gewählte Tier bleibt gewählt', () => auswahl.inputValue(), id);

  nachbau.tier('Bello02').name = 'Neuername';
  await kehreNachEinerMinuteZurueck(app);
  await pruefe('Änderungen der Praxis erscheinen nach der Rückkehr', async () => (await auswahl.locator('option').allInnerTexts()).some((t) => t.includes('Neuername')));
});

test('Ungespeicherte Praxis-Einstellungen überstehen die Rückkehr', async ({ oeffne }) => {
  const app = await oeffne({ als: 'admin' });
  const { nachbau, seite } = app;
  const praxis = nachbau.praxis('fitfundog');
  const oeffneEinstellungen = async () => {
    await app.tippe('Admin');
    await seite.getByText('App-Einstellungen').first().waitFor();
    if (!await app.knopf('Einstellungen speichern').count()) await seite.getByText('App-Einstellungen').first().click(); // steht er schon offen, klappt ein Tipp ihn zu
    await app.knopf('Einstellungen speichern').waitFor();
  };
  await oeffneEinstellungen();
  const werte = await seite.locator('input:visible').evaluateAll((felder) => felder.map((f) => f.value));
  const name = seite.locator('input:visible').nth(werte.indexOf('Fit Fun Dog'));
  await name.fill('Fit Fun Dog Entwurf');

  const vorher = nachbau.geladen();
  await kehreNachEinerMinuteZurueck(app);
  await pruefe('Die Rückkehr lädt neu', () => nachbau.geladen(), vorher + 1);
  await pruefe('Der ungespeicherte Praxisname bleibt stehen', await name.inputValue(), 'Fit Fun Dog Entwurf');

  await app.tippe('Einstellungen speichern');
  await pruefe('Speichern schreibt den Praxisnamen', () => praxis.practice_name, 'Fit Fun Dog Entwurf');
  praxis.practice_name = 'Vom Server';
  await kehreNachEinerMinuteZurueck(app);
  await pruefe('Nach dem Speichern gelten wieder die Daten vom Server', () => name.inputValue(), 'Vom Server');

  await name.fill('Nur getippt');
  await app.abmelden();
  await app.zeigtNicht('Die Anmeldeseite zeigt den ungespeicherten Namen nicht', /Nur getippt/);
  await pruefe('Der Titel der Seite auch nicht', (await seite.title()).includes('Nur getippt'), false);
  await app.anmelden('admin-ffd@example.org');
  await oeffneEinstellungen();
  const danach = await seite.locator('input:visible').evaluateAll((felder) => felder.map((f) => f.value));
  await pruefe('Nach neuer Anmeldung steht der gespeicherte Name im Formular', [danach.includes('Vom Server'), danach.includes('Nur getippt')], [true, false]);
});

test('Ungespeicherte Mail-Vorlage übersteht die Rückkehr', async ({ oeffne }) => {
  const app = await oeffne({ als: 'admin' });
  const { nachbau, seite } = app;
  await app.tippe('Admin');
  await seite.getByText('Plan-Mail Vorlage').first().click();
  const betreff = seite.locator('input[placeholder="Betreff..."]');
  const text = seite.locator('textarea[placeholder="Mailtext..."]');
  await text.fill('Mein Entwurf');
  await kehreNachEinerMinuteZurueck(app);
  await pruefe('Der ungespeicherte Mailtext bleibt stehen', await text.inputValue(), 'Mein Entwurf');

  await app.tippe('Vorlage speichern');
  const vorlage = nachbau.db.settings.find((z) => z.key === 'plan_mail_template');
  await pruefe('Speichern schreibt den Mailtext', () => JSON.parse(vorlage.value).body, 'Mein Entwurf');
  vorlage.value = JSON.stringify({ subject: 'Neu', body: 'Vom Server' });
  await kehreNachEinerMinuteZurueck(app);
  await pruefe('Danach gelten wieder die Daten vom Server', async () => [await betreff.inputValue(), await text.inputValue()], ['Neu', 'Vom Server']);
});

test('Haken während der Aktualisierung geht nicht verloren', async ({ oeffne }) => {
  const app = await oeffne({ als: 'besitzer 4' });
  const { nachbau, seite } = app;
  const kaestchen = seite.locator('.repeat-box').first();
  const vorher = nachbau.db.exercise_logs.length;
  await app.vergeht(MINUTE);
  nachbau.verzoegerung = 700;
  const angefragt = seite.waitForRequest(/exercise_logs/);
  await app.wechsleWegUndZurueck({ warten: false });
  await angefragt;
  await kaestchen.click();
  await app.ruhe(1000);
  nachbau.verzoegerung = 0;
  await pruefe('Der Haken ist einmal gespeichert', nachbau.db.exercise_logs.length, vorher + 1);
  await pruefe('Der Haken ist zu sehen', () => kaestchen.locator('svg').count(), 1);

  const geladen = nachbau.geladen();
  await app.wechsleWegUndZurueck();
  await pruefe('Die nächste Rückkehr holt die verworfene Aktualisierung nach', () => nachbau.geladen(), geladen + 1);
  await pruefe('Der Haken ist auch danach zu sehen', () => kaestchen.locator('svg').count(), 1);
});

test('Neue Woche: Die Rückkehr lädt genau einmal', async ({ oeffne }) => {
  const app = await oeffne({ als: 'besitzer 4', jetzt: new Date('2026-12-27T20:00:00Z') }); // Sonntagabend
  const vorher = app.nachbau.geladen();
  await app.vergeht(6 * 3600_000);
  await app.wechsleWegUndZurueck();
  await app.ruhe(1000);
  await pruefe('Montagfrüh wird genau einmal geladen', app.nachbau.geladen(), vorher + 1);
});

test('Push-Anmeldung dieses Geräts wird beim Start geprüft', async ({ oeffne }) => {
  const nachbau = new Nachbau();
  nachbau.meldePushAn('besitzer 4');
  const app = await oeffne({ nachbau, als: 'besitzer 4', vorher: mitPush });
  await pruefe('Der Stand wird beim Server erfragt', () => nachbau.gezaehlt('GET', 'push_subscriptions') >= 1);
  await app.tippe('Profil');
  await app.zeigt('Das Profil zeigt die Erinnerungen als eingeschaltet', /Erinnerungen deaktivieren/);
});

const roterPunkt = (app) => app.seite.locator('button[aria-label="Neuigkeiten"] > span').count();

test('Neuigkeiten erscheinen auch bei der Rückkehr', async ({ oeffne }) => {
  const app = await oeffne({ als: 'besitzer 4' });
  const { nachbau } = app;
  await pruefe('Eine ungelesene Neuigkeit hat einen roten Punkt', () => roterPunkt(app), 1);
  await app.tippe('Neuigkeiten');
  await app.zeigt('Sie lässt sich öffnen', /Text der Neuigkeit/);
  await app.fenster.getByRole('button').first().click();
  await pruefe('Danach ist der Punkt weg', () => roterPunkt(app), 0);

  await app.vergeht(MINUTE);
  nachbau.fuegeEin('practice_news', { practice_id: nachbau.praxis('fitfundog').id, title: 'Urlaub', body: 'Die Praxis ist zu.', push: false });
  await app.wechsleWegUndZurueck();
  await pruefe('Eine neue Meldung der Praxis ist nach der Rückkehr zu sehen', () => roterPunkt(app), 1);
  await app.tippe('Neuigkeiten');
  await app.zeigt('Sie steht im Fenster', /Urlaub/);
});

test('Gelesene Neuigkeiten bleiben gelesen, auch während einer Aktualisierung', async ({ oeffne }) => {
  const app = await oeffne({ als: 'besitzer 4' });
  const { nachbau, seite } = app;
  await pruefe('Eine ungelesene Neuigkeit hat einen roten Punkt', () => roterPunkt(app), 1);
  await app.vergeht(MINUTE);
  nachbau.verzoegerung = 700;
  const angefragt = seite.waitForRequest(/news_seen/);
  await app.wechsleWegUndZurueck({ warten: false });
  await angefragt;
  await app.tippe('Neuigkeiten');
  await app.ruhe(1000);
  nachbau.verzoegerung = 0;
  await pruefe('Der Punkt kommt nicht zurück', await roterPunkt(app), 0);
});
