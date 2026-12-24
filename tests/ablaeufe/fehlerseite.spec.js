// Wenn etwas schiefgeht: Fehlerseite statt weißer Seite, Notfallseite beim Start und das Fehlerprotokoll
import { APP_VERSION } from '../hilfe/einstellungen.js';
import { Nachbau } from '../hilfe/supabase.js';
import { test, pruefe } from '../hilfe/app.js';

// Nichts davon darf im Fehlerprotokoll landen: Mail-Adressen, Tier- und Besitzernamen, Kennungen.
// Ein @ allein genügt nicht, Safari schreibt Programmstellen als name@http://…
const PERSOENLICH = /(?:@|%40)[\w-]+\.|Bello|Abby|Muster|[0-9a-f]{8}-[0-9a-f]{4}-/i;
const eintraege = (app, art) => app.nachbau.protokoll.filter((e) => !art || e.kind === art);
const persoenliches = (liste) => JSON.stringify(liste).match(PERSOENLICH)?.[0] ?? '';
const warteschlange = (app) => app.seite.evaluate(() => JSON.parse(localStorage.getItem('app_error_queue') || '[]').length);
const hakeAb = (app) => app.offeneKaestchen.first().click();

for (const [sprache, titel, knopf] of [['de', 'Da ist etwas schiefgelaufen', 'Neu laden'], ['en', 'Something went wrong', 'Reload'], ['es', 'Algo ha salido mal', 'Volver a cargar']]) {
  test(`Fehlerseite im laufenden Betrieb: ${sprache}`, async ({ oeffne }) => {
    // Ein Feld aus der Datenbank enthält etwas, das sich nicht anzeigen lässt
    const nachbau = new Nachbau();
    nachbau.uebungenVon('Bello04').forEach((u) => { u.duration = { kaputt: 'Familie Muster 4' }; });
    const app = await oeffne({ nachbau, als: 'besitzer 4', speicher: { app_lang: sprache } });
    app.fehlerseiteErwartet = true;
    app.erwarte(/Minified React error #31/);
    await app.zeigt('Statt einer weißen Seite erscheint eine Erklärung', new RegExp(titel));
    await pruefe('mit einem Knopf zum Neuladen', () => app.knopf(knopf).count(), 1);
    const [eintrag, ...weitere] = eintraege(app, 'anzeige');
    await pruefe('Im Protokoll steht genau ein Eintrag mit Version und Praxis', [eintrag?.version, eintrag?.practice, weitere.length], [APP_VERSION, 'fitfundog', 0]);
    await pruefe('Er enthält nichts Persönliches', persoenliches(eintraege(app)), '');

    nachbau.db.exercises.forEach((u) => { if (typeof u.duration === 'object') u.duration = '5 Min'; });
    app.fehlerseiteErwartet = false;
    await app.tippe(knopf);
    await pruefe('Neu laden: Die App läuft wieder, sobald der Grund behoben ist', () => app.seite.locator('.repeat-box').count().then((n) => n > 0));
  });
}

// Die Programmdatei fehlt, zum Beispiel weil der Empfang mitten im Laden abreißt
const PROGRAMMDATEI = '**/assets/index-*.js';
for (const [sprache, praxis, titel, knopf] of [['de-DE', 'fitfundog', 'Die App konnte nicht geladen werden', 'Neu laden'], ['en-GB', 'animalbalance', 'The app could not be loaded', 'Reload'], ['es-ES', 'fitfundog', 'No se pudo cargar la aplicación', 'Volver a cargar']]) {
  test(`Notfallseite beim Start: ${sprache}`, async ({ oeffne }) => {
    const app = await oeffne({ sprache, praxis, stoere: (kontext) => kontext.route(PROGRAMMDATEI, (route) => route.abort()) });
    app.fehlerseiteErwartet = true;
    app.erwarte(/App-Datei nicht geladen/);
    await app.zeigt('Statt einer weißen Seite erscheint eine Erklärung', new RegExp(titel));
    await pruefe('mit einem Knopf zum Neuladen', () => app.knopf(knopf).count(), 1);
    await pruefe('Der Fehler steht einmal im Protokoll', () => eintraege(app).map((e) => [e.kind, e.practice, /^App-Datei nicht geladen: \/assets\//.test(e.message)]), [['start', praxis, true]]);

    await app.kontext.unroute(PROGRAMMDATEI);
    app.fehlerseiteErwartet = false;
    await app.tippe(knopf);
    await pruefe('Neu laden startet die App', () => app.seite.locator('input[type=password]').count(), 1);
  });
}

for (const [was, antwort, muster] of [
  ['ein zu alter Browser', { status: 200, contentType: 'text/javascript', body: 'throw new Error("zu alter Browser");' }, /zu alter Browser/],
  ['eine veraltete Seite nach einer neuen Version', { status: 404, contentType: 'text/plain', body: '' }, /App-Datei nicht geladen/],
  ['eine Seite statt der Programmdatei', { status: 200, contentType: 'text/html', body: '<!doctype html><html></html>' }, /App-Datei nicht geladen/],
]) test(`Notfallseite beim Start: ${was}`, async ({ oeffne }) => {
  const app = await oeffne({ stoere: (kontext) => kontext.route(PROGRAMMDATEI, (route) => route.fulfill(antwort)) });
  app.fehlerseiteErwartet = true;
  app.erwarte(/zu alter Browser|App-Datei nicht geladen|not a valid JavaScript MIME type/);
  await app.zeigt('Statt einer weißen Seite erscheint eine Erklärung', /Die App konnte nicht geladen werden/);
  await pruefe('Der Grund steht im Protokoll', () => eintraege(app, 'start').map((e) => muster.test(e.message)), [true]);
});

test('Ein Fehler ohne Folgen für die Anzeige', async ({ oeffne }) => {
  const app = await oeffne({ als: 'besitzer 4' });
  app.erwarte(/Probe/);
  await app.seite.evaluate(() => {
    setTimeout(() => { throw new TypeError('Erste Probe bei besitzerf4@example.org'); }, 0);
    Promise.reject(new Error('Zweite Probe 44444444-0000-4000-8000-000000000001'));
  });
  await pruefe('Beide Fehler stehen mit der Version im Protokoll', () => eintraege(app, 'skript').map((e) => e.version), [APP_VERSION, APP_VERSION]);
  await pruefe('ohne Mail-Adresse und Kennung', persoenliches(eintraege(app)), '');
  await app.zeigt('Die App läuft weiter', /DIESE WOCHE/);
});

test('Derselbe Speicherfehler mehrmals hintereinander', async ({ oeffne }) => {
  const app = await oeffne({ als: 'besitzer 4' });
  app.erwarte(/logs_pkey/);
  app.nachbau.stoere('POST', 'exercise_logs', { status: 409, antwort: { code: '23505', message: 'duplicate key value violates unique constraint "logs_pkey" bei besitzerf4@example.org Wert "Bello04"', details: 'Key (id)=(44444444-0000-4000-8000-000000000001) Familie Muster' } });
  for (let i = 0; i < 4; i++) { await hakeAb(app); await app.ruhe(); }
  const liste = eintraege(app);
  await pruefe('Es gibt nur einen Eintrag', liste.map((e) => [e.kind, e.role, !!e.area]), [['speichern', 'besitzer', true]]);
  await pruefe('Er enthält nichts Persönliches', persoenliches(liste), '');
});

test('Ein falsches Passwort ist kein Fehler der App', async ({ oeffne }) => {
  const app = await oeffne();
  await app.anmelden('besitzerf4@example.org', 'falsch');
  await app.zeigt('Die Anmeldung wird abgelehnt', /Login fehlgeschlagen/);
  await app.ruhe(600);
  await pruefe('Im Protokoll steht nichts', eintraege(app), []);
});

test('Fehler ohne Netz', async ({ oeffne }) => {
  const app = await oeffne({ als: 'besitzer 4' });
  const { nachbau, seite } = app;
  await seite.evaluate(() => Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => false }));
  let behebe = nachbau.stoere('POST', 'exercise_logs', { art: 'netz' });
  await hakeAb(app);
  await app.ruhe(600);
  await pruefe('Ist das Gerät offline, wird nichts gemeldet und nichts aufgehoben', [eintraege(app).length, await warteschlange(app)], [0, 0]);
  behebe();

  await seite.evaluate(() => { delete navigator.onLine; });
  nachbau.stoere('POST', 'exercise_logs');
  behebe = nachbau.stoere('POST', 'log_app_error', { art: 'netz' });
  await hakeAb(app);
  await pruefe('Ist nur das Protokoll nicht erreichbar, wartet die Meldung auf dem Gerät', () => warteschlange(app), 1);
  await app.zeigt('Die App läuft weiter', /DIESE WOCHE/);
  behebe();

  await app.neuLaden();
  await app.vergeht(6000); // fünf Sekunden nach dem Start
  await pruefe('Beim nächsten Start wird sie nachgereicht', () => eintraege(app).map((e) => /^Nachgemeldet, aufgetreten /.test(e.detail)), [true]);
  await pruefe('Danach wartet nichts mehr', () => warteschlange(app), 0);
});

test('Sehr viele Fehler auf einmal', async ({ oeffne }) => {
  const app = await oeffne({ als: 'besitzer 4' });
  app.erwarte(/Fehler Nummer/);
  await app.seite.evaluate(() => { for (let i = 0; i < 60; i++) setTimeout(() => { throw new Error('Fehler Nummer ' + i); }, i * 5); });
  await app.ruhe(1000);
  await pruefe('Höchstens 20 Einträge je Start', eintraege(app).length, 20);
});
