// Tägliche Arbeit in der Praxis: Patienten anlegen und löschen, Übungen und Pläne zuweisen, Vorlagen ändern
import { PRAXEN, PRAXISNAMEN } from '../hilfe/daten.js';
import { Nachbau } from '../hilfe/supabase.js';
import { test, pruefe, bekannterFehler } from '../hilfe/app.js';

// Der bekannte Fehler nach jedem neuen Login: Die App trägt das Konto ein zweites Mal ein, die Datenbank lehnt das ab
const DOPPELTER_EINTRAG = /409: 23505 .*user_invitations_pkey/;
async function pruefeNeuesLogin(app) {
  app.erwarte(DOPPELTER_EINTRAG);
  await bekannterFehler('Nach jedem neuen Login steht „409 … user_invitations_pkey“ im Fehlerprotokoll (harmlos)', () => !app.meldungen().some((m) => DOPPELTER_EINTRAG.test(m)));
}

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
    await pruefeNeuesLogin(app);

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
  await app.fenster.getByPlaceholder('besitzer@email.de').fill('neu17@example.org');
  await app.fenster.getByPlaceholder('Mind. 6 Zeichen').fill('Startpasswort1');
  await app.fenster.getByRole('button', { name: /speichern/i }).last().click();
  await pruefe('Das neue Konto gehört zum Tier', () => nachbau.konten.find((k) => k.id === nachbau.tier('Bello17').user_id)?.email, 'neu17@example.org');
  await app.ruhe();
  await pruefeNeuesLogin(app);
});

test('Email ohne Passwort beim Anlegen', async ({ oeffne }) => {
  const app = await oeffne({ als: 'admin' });
  await app.tippe('Patienten');
  await app.tippe('Neuer Patient');
  await app.fenster.getByPlaceholder('Bello', { exact: true }).fill('Ohnepasswort');
  await app.fenster.getByPlaceholder('besitzer@email.de').fill('neu@example.org');
  await app.tippe('Patient anlegen');
  await app.ruhe(600);
  await bekannterFehler('Neuer Patient mit Email, aber ohne Passwort: Er wird ohne Login angelegt, und es gibt keinen Hinweis', async () => {
    const tier = app.nachbau.tier('Ohnepasswort');
    return !tier || !!tier.user_id || /Passwort (fehlt|eingeben)|ohne Login angelegt/.test(await app.text());
  });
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
