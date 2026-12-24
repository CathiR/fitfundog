// Anmelden, Abmelden, Konto wechseln und Passwörter
import { APP_VERSION } from '../hilfe/einstellungen.js';
import { PRAXEN, PRAXISNAMEN } from '../hilfe/daten.js';
import { Nachbau } from '../hilfe/supabase.js';
import { test, pruefe, bekannterFehler } from '../hilfe/app.js';

const neuesPasswort = (app) => app.seite.locator('input[autocomplete="new-password"]');
async function speicherePasswort(app, passwort, wiederholung = passwort) {
  await neuesPasswort(app).nth(0).fill(passwort);
  await neuesPasswort(app).nth(1).fill(wiederholung);
  await app.tippe(/speichern/i);
  await app.ruhe();
}

for (const praxis of PRAXISNAMEN) {
  test(`Admin meldet sich an, ${PRAXEN[praxis].name}`, async ({ oeffne }) => {
    const app = await oeffne({ praxis });
    await app.zeigt('Die Anmeldeseite nennt die Version der App', new RegExp('v' + APP_VERSION));
    await app.anmelden(PRAXEN[praxis].admin, 'falsch');
    await app.zeigt('Ein falsches Passwort wird als solches gemeldet', /Bitte Email und Passwort prüfen/);
    await app.anmelden(PRAXEN[praxis].admin);
    await app.zeigt('Nach der Anmeldung erscheint der Bereich Praxis', /Patienten/);
    await app.tippe('Patienten');
    await app.zeigt('Die Tiere der eigenen Praxis sind geladen', new RegExp(PRAXEN[praxis].tier + '0'));
    const andere = PRAXISNAMEN.find((p) => p !== praxis);
    await app.zeigtNicht('Tiere der anderen Praxis sind nicht zu sehen', new RegExp(PRAXEN[andere].tier));
  });

  test(`Gespeicherte Anmeldung gilt weiter, ${PRAXEN[praxis].name}`, async ({ oeffne }) => {
    const app = await oeffne({ praxis, als: 'besitzer 3' });
    await app.zeigt('Der Besitzer sieht sofort seine Übungen', /Familie Muster 3![\s\S]*Übung [FA]\d\d/);
  });

  test(`Link aus der Mail „Passwort vergessen“, ${PRAXEN[praxis].name}`, async ({ oeffne }) => {
    const nachbau = new Nachbau();
    const { access_token, refresh_token, expires_at } = nachbau.sitzung(nachbau.konto('besitzer 4', praxis));
    const app = await oeffne({ praxis, nachbau, pfad: `/#access_token=${access_token}&refresh_token=${refresh_token}&expires_in=3600&expires_at=${expires_at}&token_type=bearer&type=recovery` });
    await pruefe('Die Seite für ein neues Passwort erscheint', () => neuesPasswort(app).count(), 2);
    await speicherePasswort(app, 'NeuesPasswort2');
    await pruefe('Danach erscheint die Anmeldung', () => app.seite.locator('input[type=email]').count(), 1);
    await app.anmelden(nachbau.konto('besitzer 4', praxis).email, 'NeuesPasswort2');
    await app.zeigt('Das neue Passwort gilt', new RegExp(PRAXEN[praxis].tier + '04'));
  });
}

test('Mehrere Konten nacheinander auf demselben Gerät', async ({ oeffne }) => {
  const app = await oeffne({ als: 'besitzer 3' });
  await app.zeigt('Besitzer 3 wird begrüßt', /Familie Muster 3!/);
  await app.abmelden();
  await pruefe('Nach dem Abmelden erscheint die Anmeldung', () => app.seite.locator('input[type=password]').count(), 1);
  await app.zeigtNicht('Dort steht nichts mehr von Besitzer 3', /Bello03|Muster 3/);

  await app.anmelden('besitzerf4@example.org');
  await app.zeigt('Besitzer 4 sieht sein Tier', /Bello04/);
  await app.zeigtNicht('Besitzer 4 sieht nichts von Besitzer 3', /Bello03|Muster 3\b/);
  await app.tippe('Profil');
  await app.zeigt('Das Profil gehört zu Besitzer 4', /Profil \| Familie Muster 4 \|/);
  await app.zeigtNicht('Im Profil steht nichts von Besitzer 3', /Bello03|besitzerf3/);

  await app.abmelden();
  await app.anmelden(PRAXEN.fitfundog.admin);
  await app.zeigt('Die Praxis sieht ihre Bereiche', /Praxis[\s\S]*Admin/);
  await app.tippe('Zuweisen');
  await app.seite.getByText('Bello06').first().click();
  await app.zeigt('In der Praxis ist Bello06 ausgewählt', /Bello06/);

  await app.abmelden();
  await app.anmelden('besitzerf5@example.org');
  await app.zeigt('Besitzer 5 sieht sein Tier', /Bello05/);
  await app.zeigtNicht('Besitzer 5 sieht weder Praxisbereiche noch fremde Tiere', /Bello06|Praxis \||Patienten/);
});

test('Pflicht zum neuen Passwort bei der ersten Anmeldung', async ({ oeffne }) => {
  const nachbau = new Nachbau();
  const konto = nachbau.konto('besitzer 4');
  konto.user_metadata.must_change_password = true;
  const app = await oeffne({ nachbau });
  await app.anmelden(konto.email);
  await pruefe('Vor der App erscheint die Seite für ein neues Passwort', () => neuesPasswort(app).count(), 2);
  await speicherePasswort(app, 'abc');
  await app.zeigt('Ein zu kurzes Passwort wird abgelehnt', /mindestens 6 Zeichen/);
  await speicherePasswort(app, 'NeuesPasswort1', 'NeuesPasswort2');
  await app.zeigt('Zwei verschiedene Eingaben werden abgelehnt', /stimmen nicht überein/);
  await speicherePasswort(app, konto.email);
  await app.zeigt('Die eigene Email wird als Passwort abgelehnt', /nicht deiner Email-Adresse/);
  await speicherePasswort(app, 'richtig');
  await app.zeigt('Das bisherige Passwort wird abgelehnt', /muss sich vom bisherigen unterscheiden/);
  await app.zeigtNicht('Bis hierhin bleibt die App zu', /Bello04/);
  await speicherePasswort(app, 'NeuesPasswort1');
  await app.zeigt('Mit einem gültigen Passwort öffnet sich die App', /Bello04/);
  await pruefe('Die Pflicht ist aufgehoben', konto.user_metadata.must_change_password, false);
});

test('Abmelden ohne Netz', async ({ oeffne }) => {
  const app = await oeffne({ als: 'besitzer 4' });
  app.nachbau.stoere('POST', 'logout', { art: 'netz' });
  await app.abmelden();
  await bekannterFehler('Abmelden ohne Netz tut nichts und gibt keinen Hinweis', async () => (await app.seite.locator('input[type=email]').count()) === 1 || /konnte nicht|Verbindung|erneut/i.test(await app.text()));
});
