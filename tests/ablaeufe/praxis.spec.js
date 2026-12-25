// Tägliche Arbeit in der Praxis: Patienten anlegen und löschen, Übungen und Pläne zuweisen, Vorlagen ändern
import { PRAXEN, PRAXISNAMEN } from '../hilfe/daten.js';
import { Nachbau } from '../hilfe/supabase.js';
import { test, pruefe } from '../hilfe/app.js';

for (const praxis of PRAXISNAMEN) {
  test(`Neuer Patient mit Login, ${PRAXEN[praxis].name}`, async ({ oeffne }) => {
    const nachbau = new Nachbau();
    const vorher = nachbau.db.patients.length;
    const app = await oeffne({ nachbau, praxis, als: 'admin' });
    const feld = (platzhalter) => app.fenster.getByPlaceholder(platzhalter, { exact: true });
    await app.tippe('Patienten');
    await app.tippe('Neuer Patient');
    await feld('Bello').fill('Testhund');
    await feld('Familie Müller').fill('Familie Test');
    await feld('besitzer@email.de').fill('neu@example.org');
    await feld('Mind. 6 Zeichen').fill('Startpasswort1');
    await app.wechsleWegUndZurueck();
    await pruefe('Die Eingaben überstehen den Wechsel in eine andere App', async () => [await feld('Bello').inputValue(), await feld('besitzer@email.de').inputValue()], ['Testhund', 'neu@example.org']);
    await app.tippe('Patient anlegen');
    await app.zeigt('Danach erscheinen die nächsten Schritte', /Nächste Schritte für Testhund/);
    const konto = nachbau.konten.find((k) => k.email === 'neu@example.org');
    const tier = nachbau.tier('Testhund');
    await pruefe('Es gibt genau ein neues Tier', nachbau.db.patients.length, vorher + 1);
    await pruefe('Es gehört zu dieser Praxis und zum neuen Login, der Mobilitäts-Check ist an', [tier.practice_id, tier.user_id, tier.survey_type], [PRAXEN[praxis].id, konto.id, 'mobility']);
    await pruefe('Das Konto ist der Praxis genau einmal zugeordnet', nachbau.db.user_invitations.filter((e) => e.user_id === konto.id).map((e) => e.practice_id), [PRAXEN[praxis].id]);

    const handy = await oeffne({ nachbau, praxis });
    await handy.anmelden('neu@example.org', 'Startpasswort1');
    await handy.zeigt('Der neue Besitzer kann sich auf seinem Handy anmelden', /Familie Test/);
  });
}

test('Login für ein vorhandenes Tier nachtragen', async ({ oeffne }) => {
  const nachbau = new Nachbau();
  const app = await oeffne({ nachbau, als: 'admin' });
  await app.tippe('Patienten');
  await app.seite.getByPlaceholder('Patient, Besitzer oder Rasse suchen...').fill('Bello17');
  await app.zeigt('Bello17 hat noch kein Login', /Bello17[\s\S]*Kein Login/);
  const knoepfe = app.seite.locator('.card:has(.iBtn) .iBtn:not([title])');
  await knoepfe.nth(await knoepfe.count() - 2).click();
  await app.zeigt('Das Tier lässt sich bearbeiten', /Patient bearbeiten/);
  await app.tippe('Neu anlegen');
  const speichern = app.fenster.getByRole('button', { name: /speichern/i }).last();
  await pruefe('Ohne Email und Passwort ist Speichern gesperrt', () => speichern.isDisabled());
  await app.zeigt('Die App nennt beides', /Es fehlt noch: Email, Passwort \(mind\. 6 Zeichen\)/);
  await app.fenster.getByPlaceholder('besitzer@email.de').fill('neu17@example.org');
  await app.fenster.getByPlaceholder('Mind. 6 Zeichen').fill('Startpasswort1');
  await speichern.click();
  await pruefe('Das neue Konto gehört zum Tier', () => nachbau.konten.find((k) => k.id === nachbau.tier('Bello17').user_id)?.email, 'neu17@example.org');
  await app.ruhe();
});

test('Neuer Patient: Angaben zum Login fehlen', async ({ oeffne }) => {
  const app = await oeffne({ als: 'admin' });
  const { nachbau } = app;
  const vorher = nachbau.db.patients.length;
  const feld = (platzhalter) => app.fenster.getByPlaceholder(platzhalter, { exact: true });
  // Ist Speichern gesperrt, und was fehlt laut App noch?
  const stand = async () => [await app.knopf('Patient anlegen').last().isDisabled(), (await app.text()).match(/Es fehlt noch: ([^|]*)/)?.[1].trim() ?? ''];
  await app.tippe('Patienten');
  await app.tippe('Neuer Patient');
  await app.zeigt('Der Tipp zum Passwort steht ohne Symbol da', /\| Tipp: Email als initiales Passwort verwenden/);
  await pruefe('Ohne Namen', stand, [true, 'Name des Hundes']);
  await feld('Bello').fill('Testhund');
  await pruefe('Ganz ohne Login geht es', stand, [false, '']);
  await feld('besitzer@email.de').fill('neu@example.org');
  await pruefe('Nur mit Email fehlt das Passwort', stand, [true, 'Passwort (mind. 6 Zeichen)']);
  await feld('Mind. 6 Zeichen').fill('12345');
  await pruefe('Fünf Zeichen sind zu kurz', stand, [true, 'Passwort (mind. 6 Zeichen)']);
  await feld('Mind. 6 Zeichen').fill('Startpasswort1');
  await feld('besitzer@email.de').fill('');
  await pruefe('Nur mit Passwort fehlt die Email', stand, [true, 'Email']);
  await app.tippe('Bestehend');
  await pruefe('Ein bestehendes Login muss ausgewählt sein', stand, [true, 'Bestehendes Login']);
  await app.tippe('Kein Login');
  await pruefe('„Kein Login“ geht immer', stand, [false, '']);
  await app.tippe('Neu');
  await feld('besitzer@email.de').fill('neu@example.org');
  await pruefe('Mit Email und Passwort ist alles da', stand, [false, '']);
  await app.tippe('Patient anlegen');
  await pruefe('Das Tier hat sein Login', () => nachbau.konten.find((k) => k.id === nachbau.tier('Testhund')?.user_id)?.email, 'neu@example.org');
  await pruefe('Angelegt ist genau ein Tier', nachbau.db.patients.length, vorher + 1);
});

test('Einzelne Übung zuweisen, auch ohne Netz', async ({ oeffne }) => {
  const app = await oeffne({ als: 'admin' });
  const { nachbau } = app;
  const vorher = nachbau.uebungenVon('Bello07').length;
  const waehle = async (nummer, dauer) => {
    await app.tippe('Übung zuweisen');
    await app.fenster.locator('.tmpl-row').nth(nummer).click();
    await app.fenster.locator('input:not([type=date])').first().fill(dauer);
    await app.tippe('Übung zuweisen');
  };
  await app.tippe('Zuweisen');
  await app.seite.getByPlaceholder(/Name, Besitzer/).fill('Bello07');
  await app.seite.getByText('Bello07').last().click();
  await waehle(2, '5 Min');
  await pruefe('Die Übung ist zugewiesen', () => nachbau.uebungenVon('Bello07').length, vorher + 1);
  await pruefe('Das Fenster ist zu', () => app.fenster.count(), 0);

  const behebe = nachbau.stoere('POST', 'exercises', { art: 'netz' });
  await waehle(3, '6 Min');
  await app.zeigt('Ohne Netz kommt eine Fehlermeldung', /Fehler/);
  await pruefe('Die Eingaben bleiben stehen', async () => [await app.fenster.locator('.tmpl-row').count() > 0, await app.fenster.locator('input:not([type=date])').first().inputValue()], [true, '6 Min']);
  await pruefe('Gespeichert ist dabei nichts', nachbau.uebungenVon('Bello07').length, vorher + 1);
  behebe();
  await app.fenster.getByRole('button', { name: 'Übung zuweisen', exact: true }).click();
  await pruefe('Ein zweiter Versuch gelingt', () => nachbau.uebungenVon('Bello07').length, vorher + 2);
});

test('Behandlungsplan zuweisen', async ({ oeffne }) => {
  const app = await oeffne({ als: 'admin' });
  const { nachbau } = app;
  const vorher = nachbau.uebungenVon('Bello08').length;
  await app.tippe('Zuweisen');
  await app.tippe('Behandlungsplan');
  await app.seite.getByPlaceholder(/Name, Besitzer/).fill('Bello08');
  await app.seite.getByText('Bello08').last().click();
  await app.seite.getByText('Plan 1', { exact: true }).first().click();
  nachbau.verzoegerung = 250;
  await app.knopf(/\d+ Übung(en)? zuweisen/).first().dblclick();
  await app.ruhe(600);
  await pruefe('Ein Doppeltipp weist die vier Übungen des Plans genau einmal zu', nachbau.uebungenVon('Bello08').length, vorher + 4);
  await app.zeigt('Danach bietet die App die Mail an den Besitzer an', /Mail öffnen/);
});

test('Patient löschen', async ({ oeffne }) => {
  const app = await oeffne({ als: 'admin' });
  const { nachbau } = app;
  const { id, user_id } = nachbau.tier('Bello09');
  await app.tippe('Patienten');
  await app.seite.getByPlaceholder('Patient, Besitzer oder Rasse suchen...').fill('Bello09');
  await app.seite.locator('.card .iBtn').last().click();
  await app.zeigt('Die App fragt erst nach und nennt das Tier', /Patient löschen\?[\s\S]*Bello09 und alle Übungen werden dauerhaft gelöscht/);
  await pruefe('Dabei ist noch nichts gelöscht', nachbau.geschrieben(), []);
  await app.fenster.getByRole('button', { name: /löschen/i }).last().click();
  await pruefe('Das Tier ist gelöscht', () => nachbau.db.patients.some((t) => t.id === id), false);
  await pruefe('Seine Übungen auch', () => nachbau.db.exercises.some((u) => u.patient_id === id), false);
  await pruefe('Sein Login auch', () => nachbau.konten.some((k) => k.id === user_id), false);
});

test('Ein Login für zwei Tiere bleibt, wenn eines gelöscht wird', async ({ oeffne }) => {
  const app = await oeffne({ als: 'admin' });
  const { nachbau } = app;
  const { id, user_id } = nachbau.tier('Bello02');
  await app.tippe('Patienten');
  await app.seite.getByPlaceholder('Patient, Besitzer oder Rasse suchen...').fill('Bello02');
  await app.seite.locator('.card .iBtn').last().click();
  await app.fenster.getByRole('button', { name: /löschen/i }).last().click();
  await pruefe('Das eine Tier ist gelöscht', () => nachbau.db.patients.some((t) => t.id === id), false);
  await app.ruhe(600);
  await pruefe('Das Login des anderen Tiers bleibt', nachbau.konten.some((k) => k.id === user_id), true);
});

test('Video aus einer Übungsvorlage entfernen', async ({ oeffne }) => {
  const app = await oeffne({ als: 'admin' });
  const { nachbau } = app;
  const vorlage = nachbau.db.exercise_templates.find((v) => v.practice_id === PRAXEN.fitfundog.id && /exercise-videos/.test(v.video_url) && !v.title.startsWith('000'));
  const video = vorlage.video_url;
  const dateien = () => nachbau.geschrieben().filter((a) => a.includes('/storage/'));
  const entferne = async () => {
    await app.seite.locator('.card', { hasText: vorlage.title }).locator('.iBtn:not([title])').first().click();
    await app.zeigt('Die Vorlage ist zum Bearbeiten offen', /Übung bearbeiten/);
    await app.fenster.getByRole('button', { name: 'Entfernen' }).last().click();
  };
  await app.tippe('Übungen');
  await app.seite.getByPlaceholder(/suche/i).first().fill(vorlage.title);
  await entferne();
  await app.zeigt('Die App sagt, dass es erst mit dem Speichern gilt', /Video entfernt\. Wirksam nach dem Speichern/);
  await app.fenster.getByRole('button').first().click();
  await pruefe('Das Fenster ist zu', () => app.fenster.count(), 0);
  await pruefe('Wer ohne Speichern schließt, behält das Video', vorlage.video_url, video);
  await entferne();
  await app.fenster.getByRole('button', { name: /speichern/i }).last().click();
  await pruefe('Nach dem Speichern ist die Vorlage ohne Video', () => vorlage.video_url || null, null);
  await app.ruhe();
  await pruefe('Die Datei bleibt liegen, andere Übungen nutzen sie noch', dateien(), []);
});

// Öffnet eine Übungsvorlage zum Bearbeiten
async function bearbeiteVorlage(app, titel) {
  await app.tippe('Übungen');
  await app.seite.getByPlaceholder(/suche/i).first().fill(titel);
  await app.seite.locator('.card', { hasText: titel }).locator('.iBtn:not([title])').first().click();
  await app.zeigt('Die Vorlage ist zum Bearbeiten offen', /Übung bearbeiten/);
  await pruefe('Das erste Feld ist der Titel', () => app.fenster.locator('input').first().inputValue(), titel);
}
const speichereVorlage = (app) => app.fenster.getByRole('button', { name: /speichern/i }).last().click();
const NICHT_UEBERALL = /gespeichert, aber noch nicht überall übernommen/;

test('Übungsvorlage nur teilweise gespeichert', async ({ oeffne }) => {
  const app = await oeffne({ als: 'admin' });
  const { nachbau } = app;
  const vorlage = nachbau.db.exercise_templates.find((v) => v.practice_id === PRAXEN.fitfundog.id && !v.is_starter && !v.title.startsWith('000') && nachbau.db.exercises.some((u) => u.template_id === v.id));
  const alt = vorlage.title;
  const zugewiesen = nachbau.db.exercises.filter((u) => u.template_id === vorlage.id);
  const titel = () => [...new Set(zugewiesen.map((u) => u.title))];
  await bearbeiteVorlage(app, alt);
  await app.fenster.locator('input').first().fill('Neuer Titel');
  const behebe = nachbau.stoere('PATCH', 'exercises');
  await speichereVorlage(app);
  await app.zeigt('Die App sagt, dass noch etwas fehlt', NICHT_UEBERALL);
  await app.zeigtNicht('Es heißt nicht, alles wäre erledigt', /Übung gespeichert/);
  await pruefe('Das Fenster bleibt offen', await app.fenster.count(), 1);
  await pruefe('Die zugewiesenen Übungen haben noch den alten Titel', titel(), [alt]);
  behebe();
  await speichereVorlage(app);
  await pruefe('Noch einmal speichern holt es nach', titel, ['Neuer Titel']);
  await pruefe('Dann schließt sich das Fenster', () => app.fenster.count(), 0);
});

test('Übung aus dem Grundstock nur teilweise in die andere Praxis übernommen', async ({ oeffne }) => {
  const nachbau = new Nachbau();
  const aus = (praxis) => nachbau.db.exercise_templates.find((v) => v.practice_id === PRAXEN[praxis].id && v.is_starter && !v.title.startsWith('000'));
  const [eigene, andere] = [aus('fitfundog'), aus('animalbalance')];
  const alt = andere.title = eigene.title;
  const app = await oeffne({ nachbau, als: 'admin' });
  await bearbeiteVorlage(app, alt);
  await app.fenster.locator('input').first().fill('Neuer Titel');
  await app.fenster.getByText('Auch Startübungen anderer Praxen aktualisieren').click();
  const behebe = nachbau.stoere('PATCH', new RegExp(`exercises\\?template_id=eq\\.${andere.id}`));
  await speichereVorlage(app);
  await app.zeigt('Die App sagt, dass noch etwas fehlt', NICHT_UEBERALL);
  await pruefe('Die Vorlage der anderen Praxis ist noch die alte, sonst fände der zweite Versuch sie nicht', andere.title, alt);
  behebe();
  await speichereVorlage(app);
  await pruefe('Noch einmal speichern holt es nach', () => andere.title, 'Neuer Titel');
  await pruefe('Dann schließt sich das Fenster', () => app.fenster.count(), 0);
});

test('Vorlage löschen: Hinweis auf Behandlungspläne', async ({ oeffne }) => {
  const app = await oeffne({ als: 'admin' });
  await app.tippe('Übungen');
  for (const [titel, hinweis] of [['Übung F02', /aus 1 Behandlungsplan entfernt/], ['Übung F04', /aus 2 Behandlungsplänen entfernt/]]) {
    await app.seite.getByPlaceholder(/suche/i).first().fill(titel);
    await app.seite.locator('.card', { hasText: titel }).locator('.iBtn').last().click();
    await app.zeigt(`${titel}: Der Hinweis nennt die Zahl der Pläne`, hinweis);
    await app.tippe('Abbrechen');
  }
});

test('Verlauf: Eine verspätete Antwort landet nicht beim falschen Tier', async ({ oeffne }) => {
  const nachbau = new Nachbau();
  for (const name of ['Bello03', 'Bello05']) nachbau.fuegeEin('exercise_feedback', { exercise_id: nachbau.uebungenVon(name)[0].id, patient_id: nachbau.tier(name).id, pain_level: 2, comment: `Meldung von ${name}` });
  const app = await oeffne({ nachbau, als: 'admin' });
  const oeffneVerlauf = (name) => app.seite.locator('.card', { hasText: name }).locator('button[title="Verlauf anzeigen"]').click();
  await app.tippe('Patienten');
  nachbau.verzoegerung = 800;
  await oeffneVerlauf('Bello03');
  await app.fenster.getByRole('button').first().click();
  nachbau.verzoegerung = 0;
  await oeffneVerlauf('Bello05');
  await app.zeigt('Der Verlauf von Bello05 ist da', /Meldung von Bello05/);
  await app.ruhe(1000);
  await app.zeigt('Er bleibt stehen', /Meldung von Bello05/);
  await app.zeigtNicht('Von Bello03 ist nichts zu sehen', /Meldung von Bello03/);
});

test('Platz für Videos in der Praxis', async ({ oeffne }) => {
  const app = await oeffne({ als: 'admin' });
  const hoehe = () => app.fenster.locator('video').evaluate((v) => v.getBoundingClientRect().height);
  await app.tippe('Übungen');
  await app.seite.getByPlaceholder(/suche/i).first().fill('Übung F11');
  await app.seite.getByText('Übung F11', { exact: true }).click();
  await pruefe('Ansicht der Vorlage', hoehe, 260);
  await app.fenster.getByRole('button').first().click();
  await app.seite.locator('.card', { hasText: 'Übung F11' }).locator('.iBtn:not([title])').first().click();
  await pruefe('Vorlage bearbeiten', hoehe, 200);
});
