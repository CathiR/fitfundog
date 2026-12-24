// Fehlende und ungewöhnliche Angaben dürfen die App nie abstürzen lassen. Drei Teile, jeweils mit zufälliger Bedienung:
// jede Spalte, die in der Datenbank leer sein darf, einmal überall leer, dann ungewöhnliche Werte, dann beides gemischt.
import { PRAXEN } from '../hilfe/daten.js';
import { Nachbau } from '../hilfe/supabase.js';
import { TABELLEN } from '../hilfe/tabellen.js';
import { wuerfel } from '../hilfe/zufall.js';
import { test, bekannterFehler } from '../hilfe/app.js';
import { pruefeAufAbsturz, zaehleOffenes } from '../hilfe/zufallsbedienung.js';

const KANN_LEER_SEIN = Object.entries(TABELLEN).flatMap(([tabelle, { spalten, pflicht }]) => spalten.filter((s) => s !== 'id' && !pflicht.includes(s)).map((spalte) => [tabelle, spalte]));
const UNGEWOEHNLICH = [
  ['exercises', 'title', ''], ['exercises', 'instructions', []], ['exercises', 'instructions', ['']], ['exercises', 'categories', []], ['exercises', 'repeat_count', 0], ['exercises', 'repeat_count', 50],
  ['exercises', 'difficulty', 'Unbekannt'], ['exercises', 'video_url', 'kein Link'], ['exercise_templates', 'title', 'Ü"<b>x</b>\''], ['patients', 'name', ''], ['patients', 'age', 'ca. 3 Jahre'],
  ['patients', 'birth_date', '2030-01-01'], ['patients', 'survey_type', 'anderer'], ['outcome_surveys', 'answers', []], ['outcome_surveys', 'total_score', 99], ['education_sheets', 'key_points', []],
];
// Nur diese Tabellen sieht auch ein Besitzer
const FUER_BESITZER = ['practice_settings', 'patients', 'exercises', 'exercise_logs', 'exercise_feedback', 'outcome_surveys', 'education_sheets', 'practice_news'];
const ROLLEN = { Praxis: 'admin', Besitzer: 'besitzer 3' };

for (const rolle of ['Praxis', 'Besitzer']) {
  for (const [tabelle, spalte, wert = null] of [...KANN_LEER_SEIN, ...UNGEWOEHNLICH]) {
    if (rolle === 'Besitzer' && !FUER_BESITZER.includes(tabelle)) continue;
    test(`${rolle}: ${tabelle}.${spalte} ist ${wert === null ? 'leer' : JSON.stringify(wert)}`, async ({ oeffne }) => {
      const nachbau = new Nachbau({ tiere: 16 });
      for (const zeile of nachbau.db[tabelle]) zeile[spalte] = wert;
      const app = await oeffne({ nachbau, als: ROLLEN[rolle], sprache: { en: 'en-US', es: 'es-ES' }[spalte.match(/_(en|es)$/)?.[1]] || 'de-DE', vorher: zaehleOffenes });
      await pruefeAufAbsturz(app, 9, 230);
    });
  }
}

// Gemischt: Jede Angabe fehlt mit 35 Prozent Wahrscheinlichkeit, jeder ungewöhnliche Wert kommt mit 12 Prozent vor
for (const [praxis, rolle, startzahlen] of [['fitfundog', 'Praxis', [51, 52, 53, 54, 55, 56]], ['fitfundog', 'Besitzer', [61, 62, 63, 64, 65, 66]], ['animalbalance', 'Praxis', [71, 72, 73]], ['animalbalance', 'Besitzer', [81, 82, 83]]]) {
  for (const startzahl of startzahlen) test(`${PRAXEN[praxis].name}, ${rolle}: lückenhafte Daten ${startzahl}`, async ({ oeffne }) => {
    const nachbau = new Nachbau({ tiere: 14 });
    const als = ROLLEN[rolle];
    const { id: eigenes } = nachbau.konto(als, praxis);
    const zahl = wuerfel(startzahl);
    for (const [tabelle, spalte] of KANN_LEER_SEIN) for (const zeile of nachbau.db[tabelle]) if (zahl() < 0.35 && zeile[spalte] !== eigenes) zeile[spalte] = null;
    for (const [tabelle, spalte, wert] of UNGEWOEHNLICH) for (const zeile of nachbau.db[tabelle]) if (zahl() < 0.12) zeile[spalte] = wert;
    const app = await oeffne({ praxis, nachbau, als, sprache: ['de-DE', 'en-US', 'es-ES'][startzahl % 3], vorher: zaehleOffenes });
    await pruefeAufAbsturz(app, startzahl, 450);
  });
}

// Die Spalten mit den übersetzten Schritten nehmen auch einfachen Text an. Der Bestand ist in Ordnung.
test('Besitzer: Übersetzte Schritte sind keine Liste', async ({ oeffne }) => {
  const nachbau = new Nachbau();
  nachbau.ohnePhasen();
  for (const uebung of nachbau.db.exercises) uebung.instructions_en = 'kein Array';
  const app = await oeffne({ nachbau, als: 'besitzer 3', sprache: 'en-US' });
  app.fehlerseiteErwartet = true;
  app.erwarte(/map is not a function/);
  await app.seite.getByText(/^Exercise \d+/).first().click();
  await app.ruhe();
  await bekannterFehler('Sind die übersetzten Schritte einer Übung keine Liste, stürzt ihr Fenster ab', async () => !await app.kaputt());
});
