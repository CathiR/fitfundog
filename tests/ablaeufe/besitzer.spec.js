// Ansicht der Besitzer: abhaken, Rückmeldung geben, Mobilitäts-Check ausfüllen, Sprache
import { Nachbau } from '../hilfe/supabase.js';
import { test, pruefe, mitPush } from '../hilfe/app.js';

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
  await pruefe('Vor dem ersten Haken zählt der Knopf keinen', async () => (await knopf.innerText()).trim(), 'Erledigt! (0/2)');
  await knopf.click();
  await pruefe('Der Knopf setzt einen Haken', haken, 1);
  await pruefe('Danach zählt er einen', async () => (await knopf.innerText()).trim(), 'Erledigt! (1/2)');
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

test('Übung mit nur einem Haken je Woche', async ({ oeffne }) => {
  const nachbau = vorbereitet();
  for (const uebung of nachbau.uebungenVon('Bello04')) uebung.repeat_count = 1;
  const app = await oeffne({ nachbau, als: 'besitzer 4' });
  await app.seite.getByText(/^Übung F\d+/).first().click();
  await pruefe('Der Knopf zählt nicht mit', async () => (await app.fenster.getByRole('button', { name: /^Erledigt!/ }).innerText()).trim(), 'Erledigt!');
  await app.tippe(/^Erledigt!/);
  await pruefe('Der Haken ist gespeichert', () => nachbau.hakenVon('Bello04').length, 1);
});

for (const [sprache, kategorie, andere, keinTreffer, keineUebung] of [
  ['de', 'Kategorie', 'Koordination', /Keine Übung passt zum Filter/, /Noch keine Übungen zugewiesen/],
  ['en', 'Category', 'Coordination', /No exercise matches the filter/, /No exercises assigned yet/],
  ['es', 'Categoría', 'Coordinación', /Ningún ejercicio coincide con el filtro/, /Aún no hay ejercicios/],
]) {
  test(`Filter ohne Treffer: ${sprache}`, async ({ oeffne }) => {
    const nachbau = vorbereitet();
    for (const uebung of nachbau.uebungenVon('Bello04')) uebung.categories = ['Balance'];
    const app = await oeffne({ nachbau, als: 'besitzer 4', speicher: { app_lang: sprache } });
    await app.tippe(kategorie);
    await app.tippe(andere);
    await app.zeigt('Die App sagt, dass keine Übung passt', keinTreffer);
    await app.zeigtNicht('Es heißt nicht, es wären keine zugewiesen', keineUebung);
    await app.tippe(andere);
    await pruefe('Ohne Filter sind alle Übungen wieder da', () => app.seite.locator('.ex-card').count(), nachbau.uebungenVon('Bello04').length);
  });
}

test('Tier ohne Übungen', async ({ oeffne }) => {
  const app = await oeffne({ als: 'besitzer 23' });
  await app.zeigt('Hier sind wirklich keine Übungen zugewiesen', /Noch keine Übungen zugewiesen/);
});

test('Begrüßung ohne Besitzernamen', async ({ oeffne }) => {
  const app = await oeffne({ als: 'besitzer 19' });
  await app.zeigt('Die Begrüßung kommt ohne Namen aus', /Guten Morgen!/);
  await app.zeigtNicht('Es bleibt kein Komma übrig', /Guten Morgen,/);
});

test('Balken der Wochen-Serie', async ({ oeffne }) => {
  const nachbau = vorbereitet();
  const uebungen = nachbau.uebungenVon('Bello04');
  for (const uebung of uebungen) uebung.repeat_count = 1;
  const app = await oeffne({ nachbau, als: 'besitzer 4' });
  // Die Kachel besteht aus Überschrift, Zahl und acht Balken
  const helle = () => app.seite.getByText('Wochen-Streak', { exact: true }).locator('xpath=../..').evaluate((kachel) => [...kachel.lastElementChild.children].filter((b) => getComputedStyle(b).backgroundColor === 'rgba(255, 255, 255, 0.75)').length);
  await pruefe('Ohne geschaffte Woche ist kein Balken hell', helle, 0);
  for (const uebung of uebungen) nachbau.fuegeEin('exercise_logs', { exercise_id: uebung.id, done_date: '2027-03-10', done: true });
  await app.neuLaden();
  await pruefe('Nach der ersten geschafften Woche ist einer hell', helle, 1);
});

test('Neuigkeiten schließen nur über den Knopf', async ({ oeffne }) => {
  const app = await oeffne({ als: 'besitzer 4' });
  await app.tippe('Neuigkeiten');
  await app.zeigt('Das Fenster ist offen', /Text der Neuigkeit/);
  await app.seite.locator('.overlay').click({ position: { x: 20, y: 20 } });
  await app.ruhe(600);
  await pruefe('Ein Tipp daneben schließt es nicht', await app.fenster.count(), 1);
  await app.fenster.getByRole('button').first().click();
  await pruefe('Der Knopf schließt es', () => app.fenster.count(), 0);
});

test('Platz für ein Video', async ({ oeffne }) => {
  const app = await oeffne({ nachbau: vorbereitet(), als: 'besitzer 4' });
  await app.seite.getByText('Übung F33', { exact: true }).first().click();
  await pruefe('Er ist gleich da, auch ohne geladenes Video', () => app.fenster.locator('video').evaluate((v) => v.getBoundingClientRect().height), 300);
});

test('Erinnerungszeit ändern', async ({ oeffne }) => {
  const nachbau = vorbereitet();
  const anmeldung = nachbau.meldePushAn('besitzer 4');
  const app = await oeffne({ nachbau, als: 'besitzer 4', vorher: mitPush });
  await app.tippe('Profil');
  const zeit = app.seite.locator('input[type=time]');
  await pruefe('Die gespeicherte Zeit steht da', () => zeit.inputValue(), '18:30');
  await zeit.fill('');
  await app.ruhe(500);
  await pruefe('Ein geleertes Feld ändert nichts', [await zeit.inputValue(), anmeldung.reminder_time], ['18:30', '18:30:00']);
  const behebe = nachbau.stoere('PATCH', 'push_subscriptions');
  await zeit.fill('07:15');
  await app.zeigt('Klappt das Speichern nicht, sagt die App es', /konnte nicht gespeichert werden/);
  await pruefe('Sie zeigt wieder die Zeit, die noch gilt', () => zeit.inputValue(), '18:30');
  behebe();
  await zeit.fill('08:00');
  await pruefe('Sonst ist die neue Zeit gespeichert', () => anmeldung.reminder_time, '08:00');
  await pruefe('Sie bleibt stehen', () => zeit.inputValue(), '08:00');
});

test('Konto löschen', async ({ oeffne }) => {
  const nachbau = vorbereitet();
  const { id } = nachbau.konto('besitzer 4');
  nachbau.meldePushAn('besitzer 4');
  const stand = () => [nachbau.konten.some((k) => k.id === id), nachbau.db.push_subscriptions.some((p) => p.user_id === id)];
  const app = await oeffne({ nachbau, als: 'besitzer 4', vorher: mitPush });
  const behebe = nachbau.stoere('POST', 'delete-user');
  await app.tippe('Profil');
  await app.tippe('Konto löschen');
  await app.fenster.getByPlaceholder('LÖSCHEN').fill('LÖSCHEN');
  await app.tippe('Konto unwiderruflich löschen');
  await app.zeigt('Scheitert das Löschen, sagt die App es', /kann nicht automatisch gelöscht werden/);
  await pruefe('Konto und Erinnerungen sind dann noch da', stand(), [true, true]);
  behebe();
  await app.tippe('Konto unwiderruflich löschen');
  await pruefe('Sonst erscheint danach die Anmeldung', () => app.seite.locator('input[type=email]').count(), 1);
  await pruefe('Konto und Erinnerungen sind gelöscht', stand(), [false, false]);
});

test('Übersetzte Übungen und Merkblätter', async ({ oeffne }) => {
  const nachbau = vorbereitet();
  for (const uebung of nachbau.uebungenVon('Bello04')) Object.assign(uebung, { title_en: 'Slow walk', description_en: 'Text in English', instructions_en: ['First step', 'Second step'] });
  const blatt = nachbau.db.education_sheets[2];
  Object.assign(blatt, { title_en: 'Healthy joints', content_en: 'Content in English', key_points_en: ['First key point'] });
  nachbau.fuegeEin('patient_education', { patient_id: nachbau.tier('Bello04').id, sheet_id: blatt.id });
  const app = await oeffne({ nachbau, als: 'besitzer 4', speicher: { app_lang: 'en' } });
  await app.seite.getByText('Slow walk', { exact: true }).first().click();
  await app.zeigt('Beschreibung und Schritte der Übung sind übersetzt', /Text in English[\s\S]*First step[\s\S]*Second step/);
  await app.fenster.getByRole('button').first().click();
  await app.tippe('Info');
  await app.tippe('Knowledge');
  await app.seite.getByText('Healthy joints', { exact: true }).first().click();
  await app.zeigt('Kernpunkte und Text des Merkblatts auch', /First key point[\s\S]*Content in English/);
});
