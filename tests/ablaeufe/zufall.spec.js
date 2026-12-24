// Zufällige Bedienung: Hunderte Schritte kreuz und quer durch die App, dabei darf sie nie abstürzen.
// Die Startzahl bestimmt den Weg. Mit derselben Zahl läuft er immer gleich ab, ein Absturz lässt sich also wiederholen.
import { PRAXEN } from '../hilfe/daten.js';
import { test } from '../hilfe/app.js';
import { pruefeAufAbsturz, zaehleOffenes } from '../hilfe/zufallsbedienung.js';

const SPRACHEN = { Deutsch: 'de-DE', Englisch: 'en-US', Spanisch: 'es-ES' };

for (const [praxis, startzahlen, befundungen] of [['fitfundog', [11, 12, 13], [14, 15]], ['animalbalance', [31, 32, 33], [34]]]) {
  for (const startzahl of startzahlen) test(`Praxis ${PRAXEN[praxis].name}, Weg ${startzahl}`, async ({ oeffne }) => {
    await pruefeAufAbsturz(await oeffne({ praxis, als: 'admin', vorher: zaehleOffenes }), startzahl, 700);
  });
  // In die Befundung kommt der Zufall selten von allein, deshalb fangen diese Wege dort an
  for (const startzahl of befundungen) test(`Praxis ${PRAXEN[praxis].name}, ab der Befundung, Weg ${startzahl}`, async ({ oeffne }) => {
    const app = await oeffne({ praxis, als: 'admin', vorher: zaehleOffenes });
    await app.tippeAufKarte(PRAXEN[praxis].tier + '01', 'Befundung');
    await pruefeAufAbsturz(app, startzahl, 500);
  });
}

// Besitzer mit wenigen, vielen und gar keinen Übungen
for (const [praxis, als, sprache, startzahl] of [
  ['fitfundog', 'besitzer 3', 'Deutsch', 21], ['fitfundog', 'besitzer 4', 'Englisch', 22], ['fitfundog', 'besitzer 8', 'Spanisch', 23],
  ['fitfundog', 'besitzer 19', 'Deutsch', 24], ['fitfundog', 'besitzer 23', 'Deutsch', 25],
  ['animalbalance', 'besitzer 3', 'Deutsch', 41], ['animalbalance', 'besitzer 1', 'Englisch', 42], ['animalbalance', 'besitzer 4', 'Spanisch', 43],
]) test(`${PRAXEN[praxis].name}, ${als} auf ${sprache}, Weg ${startzahl}`, async ({ oeffne }) => {
  await pruefeAufAbsturz(await oeffne({ praxis, als, sprache: SPRACHEN[sprache], vorher: zaehleOffenes }), startzahl, 700);
});
