// Baut die App so, wie Vercel es tut, aber mit der Adresse des Nachbaus statt der echten Datenbank
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { APPORDNER, APP_VERSION, BAUORDNER, SUPABASE_KEY, SUPABASE_URL } from './einstellungen.js';

console.log(`Baue Version ${APP_VERSION} für die Tests`);
const vite = path.join(APPORDNER, 'node_modules', 'vite', 'bin', 'vite.js');
const { status } = spawnSync(process.execPath, [vite, 'build', '--outDir', BAUORDNER, '--emptyOutDir', '--logLevel', 'warn'], {
  cwd: APPORDNER,
  stdio: 'inherit',
  env: { ...process.env, VITE_SUPABASE_URL: SUPABASE_URL, VITE_SUPABASE_PUBLISHABLE_KEY: SUPABASE_KEY },
});
process.exit(status ?? 1);
