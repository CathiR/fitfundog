// Datum: Jahreswechsel, Wochenwechsel, Zeitumstellung und der heutige Tag
import { TESTZEIT, tagText } from '../hilfe/daten.js';
import { Nachbau } from '../hilfe/supabase.js';
import { test, pruefe } from '../hilfe/app.js';

const TAG = 86_400_000;
// Mittwoch der Woche, die n Wochen vor diesem Tag liegt
function mittwochVor(wochen, tag) {
  const mittag = new Date(tag + 'T12:00:00Z');
  return new Date(mittag.getTime() - ((mittag.getUTCDay() + 6) % 7 - 2 + 7 * wochen) * TAG).toISOString().slice(0, 10);
}

// Bello03 hat zwei Übungen, die in jeder der letzten sechs Wochen erledigt wurden, in dieser Woche noch nicht
function vorbereitet(jetzt) {
  const nachbau = new Nachbau({ jetzt, tiere: 5 });
  const { db } = nachbau;
  const uebungen = nachbau.uebungenVon('Bello03');
  const zwei = uebungen.slice(0, 2);
  db.exercises = db.exercises.filter((u) => !uebungen.includes(u) || zwei.includes(u));
  db.exercise_logs = [];
  for (const uebung of zwei) {
    Object.assign(uebung, { active_from: null, active_until: null, repeat_count: 1, created_at: new Date(jetzt.getTime() - 90 * TAG).toISOString().replace('Z', '') });
    for (let woche = 1; woche <= 6; woche++) nachbau.fuegeEin('exercise_logs', { exercise_id: uebung.id, done_date: mittwochVor(woche, tagText(jetzt)), done: true });
  }
  return nachbau;
}

const stand = async (app) => (await app.text()).match(/DIESE WOCHE \| [^|]* \| (\d+) \| ([^|]+) \| WOCHEN-STREAK \| (\d+|—)/)?.slice(1).map((t) => t.trim());

for (const [name, zeit] of [
  ['Donnerstag, 31. Dezember, 23:30 Uhr', '2026-12-31T22:30:00Z'],
  ['Freitag, 1. Januar, 0:30 Uhr', '2026-12-31T23:30:00Z'],
  ['Sonntag, 3. Januar, 23:55 Uhr', '2027-01-03T22:55:00Z'],
  ['Montag, 4. Januar, 0:05 Uhr', '2027-01-03T23:05:00Z'],
  ['Sonntag, 28. März, 3:30 Uhr nach der Umstellung auf Sommerzeit', '2027-03-28T01:30:00Z'],
  ['Montag, 29. März, 0:30 Uhr in der Sommerzeit', '2027-03-28T22:30:00Z'],
  ['Sonntag, 31. Oktober, 2:30 Uhr nach der Umstellung auf Winterzeit', '2027-10-31T01:30:00Z'],
  ['Dienstag, 29. Februar in einem Schaltjahr', '2028-02-29T11:00:00Z'],
  ['Heute', null],
]) test(name, async ({ oeffne }) => {
  const jetzt = zeit ? new Date(zeit) : new Date();
  const nachbau = vorbereitet(jetzt);
  const app = await oeffne({ jetzt, nachbau, als: 'besitzer 3' });
  await pruefe('Diese Woche ist noch nichts erledigt, die Serie zählt sechs Wochen', () => stand(app), ['0', 'von 2 Übungen', '6']);
  const heute = tagText(nachbau.uhr());
  const vorher = nachbau.db.exercise_logs.length;
  await app.offeneKaestchen.first().click();
  await pruefe('Der erste Haken ist gespeichert', () => nachbau.db.exercise_logs.length, vorher + 1);
  await app.ruhe();
  await app.offeneKaestchen.first().click();
  await pruefe('Beide Haken tragen das Datum von heute', () => nachbau.db.exercise_logs.slice(vorher).map((l) => l.done_date), [heute, heute]);
  await pruefe('Die Woche ist geschafft, die Serie zählt sieben Wochen', () => stand(app), ['2', 'Alle erledigt!', '7']);
});

test('Die App bleibt über Mitternacht am Sonntag offen', async ({ oeffne }) => {
  const jetzt = new Date('2027-03-14T22:50:00Z'); // Sonntag, 23:50 Uhr
  const nachbau = vorbereitet(jetzt);
  const app = await oeffne({ jetzt, nachbau, als: 'besitzer 3' });
  await app.offeneKaestchen.first().click();
  await pruefe('Am Sonntag ist eine Übung erledigt', async () => (await stand(app))?.[0], '1');
  await app.vergeht(20 * 60_000);
  await app.wechsleWegUndZurueck();
  await pruefe('Am Montag beginnt die Woche bei null, und die Serie ist unterbrochen', () => stand(app), ['0', 'von 2 Übungen', '—']);
  await app.offeneKaestchen.first().click();
  await pruefe('Ein neuer Haken zählt für Montag', () => nachbau.db.exercise_logs.at(-1).done_date, '2027-03-15');
});

test('Übung mit Zeitraum', async ({ oeffne }) => {
  const nachbau = vorbereitet(TESTZEIT);
  const [erste, zweite] = nachbau.uebungenVon('Bello03');
  erste.active_until = '2027-03-10'; // letzter Tag ist heute
  zweite.active_from = '2027-03-11'; // beginnt morgen
  const app = await oeffne({ nachbau, als: 'besitzer 3' });
  await pruefe('Heute zählt nur die erste Übung', async () => (await stand(app))?.slice(0, 2), ['0', 'von 1 Übungen']);
  await app.zeigt('Die zweite trägt ihren Beginn', /ab 11\.0?3\./);
  await app.vergeht(24 * 3_600_000);
  await app.wechsleWegUndZurueck();
  await app.zeigt('Morgen ist die Phase der ersten beendet', /Phase beendet/);
  await app.zeigtNicht('und die zweite hat begonnen', /ab 11\.0?3\./);
});
