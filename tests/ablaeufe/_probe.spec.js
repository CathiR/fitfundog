// Nur für die Fehlersuche, wird danach wieder entfernt
import { PRAXEN } from '../hilfe/daten.js';
import { test } from '../hilfe/app.js';

test('PROBE Video entfernen', async ({ oeffne }, info) => {
  const app = await oeffne({ als: 'admin' });
  const { seite, nachbau } = app;
  const vorlage = nachbau.db.exercise_templates.find((v) => v.practice_id === PRAXEN.fitfundog.id && /exercise-videos/.test(v.video_url) && !v.title.startsWith('000'));
  await app.tippe('Übungen');
  await seite.getByPlaceholder(/suche/i).first().fill(vorlage.title);
  await seite.evaluate(() => {
    window.spur = [];
    const lage = () => {
      const k = [...document.querySelectorAll('.sheet button')].find((b) => b.textContent.trim() === 'Entfernen'), v = document.querySelector('.sheet video');
      return `Knopf ${k ? Math.round(k.getBoundingClientRect().top) : '-'} Video ${v ? `${Math.round(v.getBoundingClientRect().height)} hoch, ${v.videoWidth}x${v.videoHeight}, bereit ${v.readyState}, Fehler ${v.error?.code || 0}` : '-'}`;
    };
    for (const art of ['mousedown', 'mouseup', 'click']) addEventListener(art, (e) => window.spur.push(`${Math.round(performance.now())} ${art} auf ${e.target.tagName} „${(e.target.textContent || '').slice(0, 15)}“ bei ${Math.round(e.clientY)} | ${lage()}`), true);
    let letzte = '';
    const schau = () => { const l = lage(); if (l !== letzte) { window.spur.push(`${Math.round(performance.now())} ${l}`); letzte = l; } requestAnimationFrame(schau); };
    schau();
  });
  await seite.locator('.card', { hasText: vorlage.title }).locator('.iBtn:not([title])').first().click();
  await app.zeigt('Die Vorlage ist zum Bearbeiten offen', /Übung bearbeiten/);
  await app.fenster.getByRole('button', { name: 'Entfernen' }).last().click();
  const da = await seite.getByText(/Video entfernt/).first().waitFor({ timeout: 1500 }).then(() => true, () => false);
  console.log(`PROBE ${info.repeatEachIndex} ${da ? 'gut' : 'VERLOREN'} :: ${(await seite.evaluate(() => window.spur)).join(' ## ')}`);
});

test('PROBE Grenze', async ({ oeffne }) => {
  const app = await oeffne({ als: 'admin' });
  console.log('PROBE Grenze: ' + await app.seite.evaluate(() => { let n = 0; try { for (; n < 500; n++) history.pushState({}, ''); return 'keine'; } catch (e) { return `${n}: ${e.name} ${e.message}`; } }));
});
