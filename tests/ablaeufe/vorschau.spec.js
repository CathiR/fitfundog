// Vorschau in der Praxis: Was dort angetippt wird, landet wirklich beim Tier. Deshalb fragt die App vorher nach.
import { PRAXEN } from '../hilfe/daten.js';
import { Nachbau } from '../hilfe/supabase.js';
import { test, pruefe } from '../hilfe/app.js';

function vorbereitet(tier) {
  const nachbau = new Nachbau();
  nachbau.ohnePhasen();
  nachbau.checkupFaellig(tier);
  return nachbau;
}
const JA = 'Ja, speichern';

for (const [praxis, tier] of [['fitfundog', 'Bello01'], ['animalbalance', 'Abby01']]) {
  test(`Haken in der Vorschau, ${PRAXEN[praxis].name}`, async ({ oeffne }) => {
    const nachbau = vorbereitet(tier);
    const vorher = nachbau.hakenVon(tier).length;
    const app = await oeffne({ nachbau, praxis, als: 'admin' });
    await app.tippe('Vorschau');

    await app.offeneKaestchen.first().click();
    await app.zeigt('Ein Haken fragt erst nach', new RegExp(`Für ${tier} speichern\\?[\\s\\S]*wirklich bei`));
    await pruefe('Dabei ist noch nichts gespeichert', nachbau.geschrieben(), []);
    await app.tippe('Abbrechen');
    await app.ruhe(600);
    await pruefe('Abbrechen speichert nichts', nachbau.geschrieben(), []);
    await app.offeneKaestchen.first().click();
    await app.tippe(JA);
    await pruefe('Ja speichert genau einen Haken', () => nachbau.hakenVon(tier).length, vorher + 1);

    await app.gesetzteKaestchen.first().click();
    await app.knopf(JA).waitFor();
    await pruefe('Einen Haken entfernen fragt ebenfalls nach', nachbau.hakenVon(tier).length, vorher + 1);
    await app.tippe(JA);
    await pruefe('Ja entfernt ihn', () => nachbau.hakenVon(tier).length, vorher);

    await app.seite.getByText(/^Übung [FA]\d+/).first().click();
    const erledigt = app.fenster.getByRole('button', { name: /Erledigt!|Zurücksetzen/ }).first();
    await erledigt.click();
    await app.zeigt('Der Knopf im Übungsfenster fragt auch nach', /speichern\?/);
    await pruefe('und speichert noch nichts', nachbau.hakenVon(tier).length, vorher);
    await app.tippe('Abbrechen');
    await pruefe('Abbrechen lässt das Übungsfenster offen', () => app.fenster.count(), 1);
    await erledigt.click();
    await app.tippe(JA);
    await pruefe('Ja speichert auch hier', () => nachbau.hakenVon(tier).length !== vorher);
  });

  test(`Rückmeldung und Check-up in der Vorschau, ${PRAXEN[praxis].name}`, async ({ oeffne }) => {
    const nachbau = vorbereitet(tier);
    const { id } = nachbau.tier(tier);
    const meldungen = nachbau.db.exercise_feedback.length;
    const checkups = nachbau.db.outcome_surveys.length;
    const app = await oeffne({ nachbau, praxis, als: 'admin' });
    await app.tippe('Vorschau');

    await app.knopf('Befund melden').first().click();
    await app.fenster.getByRole('button', { name: /^4/ }).click();
    await app.fenster.locator('textarea').fill('Probe');
    await app.tippe('Befund speichern');
    await app.zeigt('Eine Rückmeldung fragt erst nach', /Diese Rückmeldung wird wirklich/);
    await pruefe('Dabei ist noch nichts gespeichert', nachbau.geschrieben(), []);
    await app.tippe('Abbrechen');
    await pruefe('Abbrechen behält die Eingabe', () => app.fenster.locator('textarea').inputValue(), 'Probe');
    await app.tippe('Befund speichern');
    await app.tippe(JA);
    await pruefe('Ja speichert eine Rückmeldung', () => nachbau.db.exercise_feedback.length, meldungen + 1);
    await pruefe('Sie gehört zum richtigen Tier', nachbau.db.exercise_feedback.at(-1).patient_id, id);
    await pruefe('Das Fenster ist zu', () => app.fenster.count(), 0);

    await app.tippe(/Jetzt ausfüllen/);
    await pruefe('Der Check-up hat 13 Fragen', await app.beantworte(), 13);
    await app.tippe('Absenden');
    await app.zeigt('Ein Check-up fragt erst nach', /Dieser Check-up wird wirklich/);
    await pruefe('Dabei ist noch nichts gespeichert', nachbau.db.outcome_surveys.length, checkups);
    await app.tippe(JA);
    await pruefe('Ja speichert einen Check-up', () => nachbau.db.outcome_surveys.length, checkups + 1);
    await pruefe('Er gehört zum richtigen Tier', nachbau.db.outcome_surveys.at(-1).patient_id, id);
  });
}

for (const [sprache, frage, ja] of [['en', 'Save for Bello01?', 'Yes, save'], ['es', '¿Guardar para Bello01?', 'Sí, guardar']]) {
  test(`Rückfrage auf ${sprache === 'en' ? 'Englisch' : 'Spanisch'}`, async ({ oeffne }) => {
    const nachbau = vorbereitet('Bello01');
    const app = await oeffne({ nachbau, als: 'admin', speicher: { app_lang: sprache } });
    await app.tippe('Vorschau');
    await app.offeneKaestchen.first().click();
    await pruefe('Die Frage steht in der gewählten Sprache da', async () => (await app.text()).includes(frage));
    await app.tippe(ja);
    await pruefe('Der Haken ist gespeichert', () => nachbau.geschrieben().length, 1);
  });
}

test('Besitzer haken ohne Rückfrage ab', async ({ oeffne }) => {
  const nachbau = vorbereitet('Bello04');
  const vorher = nachbau.hakenVon('Bello04').length;
  const app = await oeffne({ nachbau, als: 'besitzer 4' });
  await app.offeneKaestchen.first().click();
  await pruefe('Der Haken ist sofort gespeichert', () => nachbau.hakenVon('Bello04').length, vorher + 1);
  await app.zeigtNicht('Es erscheint keine Rückfrage', /speichern\?/);
});
