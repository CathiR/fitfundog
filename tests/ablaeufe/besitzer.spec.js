// Ansicht der Besitzer: abhaken, Rückmeldung geben, Mobilitäts-Check ausfüllen, Sprache
import { Nachbau } from '../hilfe/supabase.js';
import { test, pruefe, bekannterFehler } from '../hilfe/app.js';

// Bello04 ohne bisherige Haken, alle Übungen gelten
function vorbereitet() {
  const nachbau = new Nachbau();
  nachbau.ohnePhasen();
  const alte = nachbau.hakenVon('Bello04');
  nachbau.db.exercise_logs = nachbau.db.exercise_logs.filter((l) => !alte.includes(l));
  return nachbau;
}

test('Abhaken und Haken entfernen', async ({ oeffne }) => {
  const nachbau = vorbereitet();
  for (const uebung of nachbau.uebungenVon('Bello04')) uebung.repeat_count = 3;
  const app = await oeffne({ nachbau, als: 'besitzer 4' });
  const kaestchen = app.seite.locator('.repeat-box');
  const haken = () => nachbau.hakenVon('Bello04').length;

  nachbau.verzoegerung = 250;
  await kaestchen.nth(0).dblclick();
  await app.ruhe(600);
  nachbau.verzoegerung = 0;
  await pruefe('Ein Doppeltipp speichert genau einen Haken', haken(), 1);
  await kaestchen.nth(1).click();
  await pruefe('Ein zweiter Haken ist gespeichert', haken, 2);
  await kaestchen.nth(3).click();
  await pruefe('Ein Haken bei einer anderen Übung auch', haken, 3);
  await app.ruhe();
  await kaestchen.nth(1).click();
  await pruefe('Entfernen löscht genau einen Haken', haken, 2);
  await app.neuLaden();
  await pruefe('Nach dem Neuladen stehen dieselben Haken da', () => app.gesetzteKaestchen.count(), 2);
});

test('Abhaken im Fenster einer Übung', async ({ oeffne }) => {
  const nachbau = vorbereitet();
  for (const uebung of nachbau.uebungenVon('Bello04')) uebung.repeat_count = 2;
  const app = await oeffne({ nachbau, als: 'besitzer 4' });
  const haken = () => nachbau.hakenVon('Bello04').length;
  const oeffneFenster = () => app.seite.getByText(/^Übung F\d+/).first().click();

  await oeffneFenster();
  const knopf = app.fenster.getByRole('button', { name: /^Erledigt!/ });
  await bekannterFehler('Im Fenster einer Übung steht vor dem ersten Haken schon „Erledigt! (1/2)“', async () => !(await knopf.innerText()).includes('(1/2)'));
  await knopf.click();
  await pruefe('Der Knopf setzt einen Haken', haken, 1);
  await pruefe('Das Fenster bleibt offen, bis alles erledigt ist', () => app.fenster.count(), 1);
  await app.ruhe();
  await knopf.click();
  await pruefe('Der zweite Haken ist gespeichert', haken, 2);
  await pruefe('Danach schließt sich das Fenster', () => app.fenster.count(), 0);
  await oeffneFenster();
  await app.tippe('Zurücksetzen');
  await pruefe('Zurücksetzen löscht beide Haken', haken, 0);
});

test('Rückmeldung zu einer Übung', async ({ oeffne }) => {
  const nachbau = vorbereitet();
  const vorher = nachbau.db.exercise_feedback.length;
  const app = await oeffne({ nachbau, als: 'besitzer 4' });
  const letzte = () => nachbau.db.exercise_feedback.at(-1);

  await app.knopf('Befund melden').first().click();
  await app.fenster.getByRole('button', { name: /^4/ }).click();
  await app.fenster.locator('textarea').fill('Lahmt etwas');
  await app.wechsleWegUndZurueck();
  await pruefe('Der Text übersteht den Wechsel in eine andere App', () => app.fenster.locator('textarea').inputValue(), 'Lahmt etwas');
  await app.tippe('Befund speichern');
  await pruefe('Die Rückmeldung ist gespeichert', () => nachbau.db.exercise_feedback.length, vorher + 1);
  await pruefe('mit Schmerzstufe, Text und Tier', [letzte().pain_level, letzte().comment, letzte().patient_id], [4, 'Lahmt etwas', nachbau.tier('Bello04').id]);

  await app.knopf('Befund melden').first().click();
  await app.fenster.getByRole('button', { name: /^2/ }).click();
  await app.tippe('Befund speichern');
  await pruefe('Eine zweite Meldung am selben Tag', () => letzte().pain_level, 2);
  await pruefe('korrigiert die erste', nachbau.db.exercise_feedback.length, vorher + 1);
});

test('Mobilitäts-Check ausfüllen', async ({ oeffne }) => {
  const nachbau = vorbereitet();
  nachbau.checkupFaellig('Bello04');
  const { id } = nachbau.tier('Bello04');
  const app = await oeffne({ nachbau, als: 'besitzer 4' });
  await app.tippe(/Jetzt ausfüllen/);
  await pruefe('Es sind 13 Fragen', await app.beantworte(1, 6), 13);
  await app.zeigt('Der Zwischenstand wird gezählt', /6 von 13/);
  await app.wechsleWegUndZurueck();
  await app.zeigt('Er übersteht den Wechsel in eine andere App', /6 von 13/);
  await app.beantworte(7, 13);
  await app.tippe('Absenden');
  await pruefe('Der Check-up ist einmal gespeichert, mit der richtigen Punktzahl', () => nachbau.db.outcome_surveys.filter((c) => c.patient_id === id).map((c) => c.total_score), [13]);
  await app.zeigtNicht('Die Aufforderung verschwindet danach', /Jetzt ausfüllen/);
});

test('Alle drei Sprachen', async ({ oeffne }) => {
  const app = await oeffne({ nachbau: vorbereitet(), als: 'besitzer 4' });
  for (const [sprache, muster] of [['en', /THIS WEEK/i], ['es', /ESTA SEMANA/i], ['de', /DIESE WOCHE/i]]) {
    await app.seite.evaluate((s) => localStorage.setItem('app_lang', s), sprache);
    await app.neuLaden();
    await app.zeigt(`Die Startseite erscheint auf ${sprache}`, muster);
    await app.zeigtNicht(`Auf ${sprache} fehlt kein Text`, /undefined|\[object|NaN|Invalid Date/);
  }
});

test('Gerät auf Englisch zeigt die App auf Englisch', async ({ oeffne }) => {
  const app = await oeffne({ nachbau: vorbereitet(), als: 'besitzer 4', sprache: 'en-GB' });
  await app.zeigt('Die Startseite erscheint auf Englisch', /THIS WEEK/i);
});
