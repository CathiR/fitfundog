// Kleiner Webserver für die gebaute App. Fehlende Dateien meldet er mit 404, wie Vercel.
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { BAUORDNER, PORT } from './einstellungen.js';

const ARTEN = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.woff2': 'font/woff2' };

if (!fs.existsSync(path.join(BAUORDNER, 'index.html'))) {
  console.error('Die App ist noch nicht gebaut. Bitte zuerst im Ordner tests ausführen: npm run bauen');
  process.exit(1);
}

http.createServer((anfrage, antwort) => {
  const pfad = decodeURIComponent(anfrage.url.split('?')[0]);
  const datei = path.join(BAUORDNER, pfad === '/' ? 'index.html' : pfad);
  if (!datei.startsWith(BAUORDNER + path.sep) || !fs.existsSync(datei) || !fs.statSync(datei).isFile()) {
    antwort.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
    return antwort.end('Nicht gefunden');
  }
  antwort.writeHead(200, { 'content-type': ARTEN[path.extname(datei)] || 'application/octet-stream' });
  fs.createReadStream(datei).pipe(antwort);
}).listen(PORT);
