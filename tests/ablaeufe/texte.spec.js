// Texte der App, ohne Browser geprüft
import fs from 'node:fs';
import path from 'node:path';
import { APPORDNER } from '../hilfe/einstellungen.js';
import { test, pruefe } from '../hilfe/app.js';

const dateien = (ordner) => fs.readdirSync(path.join(APPORDNER, ordner), { recursive: true, withFileTypes: true }).filter((d) => d.isFile() && /\.(jsx?|html|json|css)$/.test(d.name)).map((d) => path.join(d.parentPath, d.name));

test('Das Wort „Gassi“ steht nirgends in der App', async () => {
  const treffer = [path.join(APPORDNER, 'index.html'), ...dateien('src'), ...dateien('public')].filter((datei) => /gassi/i.test(fs.readFileSync(datei, 'utf8')));
  await pruefe('Es heißt „Spaziergang“, „Runde“ oder „rausgehen“', treffer.map((datei) => path.relative(APPORDNER, datei)), []);
});
