// Gemeinsame Angaben für Bau, Server, Nachbau und Tests
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const TESTORDNER = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const APPORDNER = path.resolve(TESTORDNER, '..');
export const BAUORDNER = process.env.TEST_BAU ? path.resolve(process.env.TEST_BAU) : path.join(TESTORDNER, 'gebaut');

export const PORT = Number(process.env.TEST_PORT) || 4998; // hier liegt die gebaute App
export const SUPABASE_URL = 'http://mock.localhost:4999'; // hier antwortet der Nachbau, es gibt keinen echten Server
export const SUPABASE_KEY = 'sb_publishable_test';

// Die Praxis erkennt die App am Namen in der Adresse
export const appAdresse = (praxis) => `http://${praxis}.localhost:${PORT}`;

export const APP_VERSION = fs.readFileSync(path.join(APPORDNER, 'src/App.jsx'), 'utf8').match(/APP_VERSION\s*=\s*"([^"]+)"/)[1];
