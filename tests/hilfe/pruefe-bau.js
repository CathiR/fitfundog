// Prüft die App so, wie Vercel sie baut (Ordner dist): richtige Version, richtiger Schlüssel, nichts Geheimes.
// Aufruf im Hauptordner des Repos: npm run build && node tests/hilfe/pruefe-bau.js
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { APPORDNER, APP_VERSION } from './einstellungen.js';

const DIST = path.join(APPORDNER, 'dist');
// Geheime Schlüssel von Supabase, Vercel und GitHub sowie die alten Supabase-Schlüssel, die Anfang 2027 abgeschaltet werden
const VERBOTEN = /sb_secret_\w{8,}|eyJ[\w-]{20,}\.[\w-]{20,}|\bvc[pk]_\w{16,}|\bgh[pousr]_\w{20,}|github_pat_\w{20,}|-----BEGIN [A-Z ]*PRIVATE KEY/g;

const lies = (ordner, datei) => fs.readFileSync(path.join(ordner, datei), 'utf8');
const { VITE_SUPABASE_URL: adresse, VITE_SUPABASE_PUBLISHABLE_KEY: schluessel } = Object.fromEntries(lies(APPORDNER, '.env').matchAll(/^(\w+)=(.*)$/gm).map(([, name, wert]) => [name, wert.trim()]));
const seite = lies(DIST, 'index.html');
const verlinkt = [...seite.matchAll(/(?:src|href)="\/([^"?]+)/g)].map(([, datei]) => datei);
const programm = verlinkt.filter((datei) => datei.endsWith('.js')).map((datei) => lies(DIST, datei)).join('\n');
const texte = [...fs.readdirSync(DIST, { recursive: true }).filter((d) => /\.(html|js|css|json|webmanifest)$/.test(d)).map((d) => path.join(DIST, d)),
  ...execFileSync('git', ['ls-files', '-z'], { cwd: APPORDNER, encoding: 'utf8' }).split('\0').filter((d) => /\.(jsx?|ts|json|html|css|md|sql|ya?ml|toml|txt)$|(^|\/)\.env/.test(d)).map((d) => path.join(APPORDNER, d))];
// Nur Datei und Anfang nennen, denn die Ausgabe ist öffentlich
const funde = texte.filter((d) => fs.existsSync(d)).flatMap((d) => (fs.readFileSync(d, 'utf8').match(VERBOTEN) || []).map((f) => `${path.relative(APPORDNER, d)}: ${f.slice(0, 6)}…`));

const pruefungen = [
  ['Die Versionsnummer hat die richtige Form', /^\d{4}-\d{2}-\d{2}-\d{3}$/.test(APP_VERSION)],
  ['Die gebaute App trägt diese Versionsnummer', programm.includes(APP_VERSION)],
  ['Alle verlinkten Dateien sind da', verlinkt.length > 0 && verlinkt.every((datei) => fs.existsSync(path.join(DIST, datei)))],
  ['Beide Praxen haben ihre Angaben für den Startbildschirm', ['manifest.json', 'manifest-animalbalance.json'].every((datei) => JSON.parse(lies(DIST, datei)).name)],
  ['Die App spricht die Datenbank aus .env an', programm.includes(adresse) && seite.includes(adresse)],
  ['Sie benutzt den neuen öffentlichen Schlüssel', /^sb_publishable_/.test(schluessel) && programm.includes(schluessel) && seite.includes(schluessel)],
  [`Weder in der App noch im Repo steht ein geheimer oder alter Schlüssel${funde.length ? ` (${funde.join(', ')})` : ''}`, !funde.length],
];

const text = [pruefungen.every(([, gut]) => gut) ? '## Alles in Ordnung' : '## Nicht in Ordnung', `Version ${APP_VERSION}`, '', ...pruefungen.map(([satz, gut]) => `- ${gut ? 'in Ordnung' : 'FEHLER'}: ${satz}`), ''].join('\n');
console.log(text);
if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, text);
process.exitCode = pruefungen.every(([, gut]) => gut) ? 0 : 1;
