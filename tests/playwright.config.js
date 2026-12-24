import { defineConfig } from '@playwright/test';
import { PORT } from './hilfe/einstellungen.js';

const aufGithub = !!process.env.GITHUB_ACTIONS;
const ZUFALL = /(zufall|lueckenhafte-daten)\.spec\.js$/; // Hunderte zufällige Schritte je Test, dauert länger
const SAFARI = { browserName: 'webkit' }; // die Technik von Safari, meldet sich als iPhone (hilfe/app.js)

export default defineConfig({
  testDir: 'ablaeufe',
  outputDir: 'ergebnisse',
  fullyParallel: true,
  forbidOnly: aufGithub,
  retries: aufGithub ? 1 : 0,
  workers: Number(process.env.TEST_ARBEITER) || 4,
  timeout: 90_000,
  expect: { timeout: 8_000 },
  reporter: [['list'], ['./hilfe/bericht.js']],
  use: { trace: aufGithub ? 'on-first-retry' : 'off' },
  webServer: { command: 'node hilfe/server.js', port: PORT, reuseExistingServer: !aufGithub },
  projects: [
    { name: 'chrome', testIgnore: ZUFALL, use: { browserName: 'chromium' } },
    { name: 'zufall', testMatch: ZUFALL, use: { browserName: 'chromium' } },
    { name: 'safari', testIgnore: ZUFALL, use: SAFARI },
    { name: 'zufall-safari', testMatch: /zufall\.spec\.js$/, use: SAFARI },
  ],
});
