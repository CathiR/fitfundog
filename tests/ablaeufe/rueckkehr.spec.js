// Rückkehr in die App: höchstens einmal pro Minute neu laden, Auswahl und Eingaben bleiben stehen
import { Nachbau } from '../hilfe/supabase.js';
import { test, pruefe } from '../hilfe/app.js';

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
  const praxis = nachbau.praxis('fitfundog');
  nachbau.fuegeEin('push_subscriptions', { user_id: nachbau.konto('besitzer 4').id, practice_id: praxis.id, endpoint: 'https://push.example/1', p256dh: 'x', auth: 'x', reminder_time: '18:30:00' });
  // Der Browser im Test kennt keine Push-Nachrichten, deshalb eine nachgebaute Anmeldung
  const app = await oeffne({
    nachbau, als: 'besitzer 4', vorher: () => {
      const anmeldung = { endpoint: 'https://push.example/1', getKey: () => new ArrayBuffer(8), unsubscribe: async () => true };
      const dienst = { pushManager: { getSubscription: async () => anmeldung, subscribe: async () => anmeldung }, active: {}, addEventListener() {} };
      Object.defineProperty(navigator, 'serviceWorker', { configurable: true, value: { ready: Promise.resolve(dienst), register: async () => dienst, addEventListener() {}, getRegistration: async () => dienst } });
      window.PushManager = function () {};
    },
  });
  await pruefe('Der Stand wird beim Server erfragt', () => nachbau.gezaehlt('GET', 'push_subscriptions') >= 1);
  await app.tippe('Profil');
  await app.zeigt('Das Profil zeigt die Erinnerungen als eingeschaltet', /Erinnerungen deaktivieren|Erinnerungen ausschalten|18:30/);
});
