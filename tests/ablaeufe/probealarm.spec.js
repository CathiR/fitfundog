// Nur für den Probealarm, wird danach wieder entfernt
import { test, pruefe } from '../hilfe/app.js';

test('Dieser Fehler ist Absicht', async ({ oeffne }) => {
  const app = await oeffne({ als: 'besitzer 4' });
  await pruefe('Probealarm: Hier schlägt eine Prüfung absichtlich fehl', await app.offeneKaestchen.count() > 0, false);
});
