// Bedienung der App in den Tests: öffnen, antippen, lesen, prüfen
import { test as grundlage, expect } from '@playwright/test';
import { appAdresse } from './einstellungen.js';
import { TESTZEIT } from './daten.js';
import { Nachbau, TESTFEHLER } from './supabase.js';

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1';
export const VORSEITE = '/favicon.svg';
// Der Browser im Test kennt keine Push-Nachrichten, deshalb eine nachgebaute Anmeldung für dieses Gerät: oeffne({ vorher: mitPush })
export function mitPush() {
  const anmeldung = { endpoint: 'https://push.example/1', getKey: () => new ArrayBuffer(8), unsubscribe: async () => true };
  const dienst = { pushManager: { getSubscription: async () => anmeldung, subscribe: async () => anmeldung }, active: {}, addEventListener() {} };
  Object.defineProperty(navigator, 'serviceWorker', { configurable: true, value: { ready: Promise.resolve(dienst), register: async () => dienst, addEventListener() {}, getRegistration: async () => dienst } });
  window.PushManager = function () {};
}
const warte = (ms) => new Promise((fertig) => setTimeout(fertig, ms));
const weich = expect.configure({ soft: true });

// Fremde Server, von denen die App von sich aus Bilder lädt: QR-Codes im Druck und die Symbole der Praxis
const ERLAUBTE_BILDER = ['api.qrserver.com', 'tkgwdmntglzfeulpgfpw.supabase.co'];

// Prüft einen Satz. Bei einem Fehler läuft der Test weiter, damit am Ende alle Abweichungen auf einmal zu sehen sind.
// wert = fertiger Wert oder eine Funktion, die so lange gefragt wird, bis sie passt, geduld = Millisekunden bis zum Aufgeben
export async function pruefe(satz, wert, erwartet = true, geduld = 8000) {
  if (typeof wert === 'function') await weich.poll(wert, { message: satz, timeout: geduld }).toEqual(erwartet);
  else weich(wert, satz).toEqual(erwartet);
}

// Bekannter Fehler der App, der noch offen ist: Er macht den Test nicht rot, steht aber in jeder Zusammenfassung.
// Sobald er behoben ist, wird der Test rot, damit die Markierung entfernt wird.
export async function bekannterFehler(satz, bedingung) {
  const behoben = await bedingung();
  if (!behoben) test.info().annotations.push({ type: 'Bekannter Fehler', description: satz });
  weich(behoben, `Bekannter Fehler ist behoben, bitte die Markierung im Test entfernen: ${satz}`).toBe(false);
}

export class App {
  constructor({ kontext, seite, nachbau, praxis }) {
    Object.assign(this, { kontext, seite, nachbau, praxis });
    this.programmfehler = [];
    this.fremde = [];
    this.fehlerseiteErwartet = false;
    this.letzteAktion = Date.now();
  }

  // ── Lesen ──
  get fenster() { return this.seite.locator('.sheet'); }
  get offeneKaestchen() { return this.seite.locator('.repeat-box').filter({ hasNot: this.seite.locator('svg') }); }
  get gesetzteKaestchen() { return this.seite.locator('.repeat-box').filter({ has: this.seite.locator('svg') }); }
  text() { return this.seite.evaluate(() => document.body.innerText.replace(/\n+/g, ' | ')); }
  // Alle sichtbaren Knöpfe mit genau diesem Namen
  knopf(name) { return this.seite.getByRole('button', { name, exact: typeof name === 'string' }).filter({ visible: true }); }
  async zeigt(satz, muster) { await weich.poll(() => this.text(), { message: satz }).toMatch(muster); }
  // Erst warten, bis alles geladen ist, sonst fiele eine verspätete Anzeige nicht auf
  async zeigtNicht(satz, muster) {
    await this.ruhe();
    await weich.poll(() => this.text(), { message: satz, timeout: 3000 }).not.toMatch(muster);
  }
  // Weiße Seite oder Fehlerseite?
  kaputt() {
    return this.seite.evaluate(() => {
      const wurzel = document.getElementById('root');
      return !wurzel?.children.length || !document.body.innerText.trim() || !!wurzel.querySelector(':scope > [role="alert"]');
    });
  }

  // Was seitlich aus dem Bildschirm oder aus einem Fenster ragt. Bereiche mit gewolltem Bildlauf zählen nicht.
  ragtHeraus() {
    return this.seite.evaluate((breite) => {
      const name = (el) => (el.innerText || el.placeholder || el.getAttribute('class') || el.tagName).trim().split('\n')[0].slice(0, 40);
      const imBildlauf = (el) => { for (let v = el.parentElement; v; v = v.parentElement) if (getComputedStyle(v).overflowX !== 'visible') return true; return false; };
      const zuBreit = (el) => { const r = el.getBoundingClientRect(); return r.width > 0 && (r.right > breite + 1 || r.left < -1) && !imBildlauf(el); };
      const einzelne = [...document.querySelectorAll('body *')].filter((el) => zuBreit(el) && !zuBreit(el.parentElement));
      const fenster = [...document.querySelectorAll('.sheet')].filter((el) => el.scrollWidth > el.clientWidth + 1);
      return [...new Set([...einzelne.map(name), ...fenster.map((el) => `Inhalt von „${name(el)}“`)])];
    }, this.seite.viewportSize().width);
  }
  // Eingabefelder mit Schrift unter 16 Punkten: Beim Antippen vergrößert das iPhone dann die ganze Seite. Die kompakten Datumsfelder haben bewusst 14.
  zuKleineFelder() {
    return this.seite.evaluate(() => [...document.querySelectorAll('input, textarea, select')]
      .filter((el) => el.getClientRects().length && !['checkbox', 'radio', 'color', 'file'].includes(el.type))
      .map((el) => [el, parseFloat(getComputedStyle(el).fontSize)])
      .filter(([el, groesse]) => groesse < 16 && !(el.type === 'date' && groesse === 14))
      .map(([el, groesse]) => `${el.placeholder || el.getAttribute('aria-label') || el.type}: ${groesse} Punkte`));
  }

  // ── Bedienen ──
  // Tippt auf den obersten Knopf mit diesem Namen, also auf den im zuletzt geöffneten Fenster
  async tippe(name) {
    await this.knopf(name).last().click();
    this.letzteAktion = Date.now();
  }
  async anmelden(email, passwort = 'richtig') {
    await this.seite.locator('input[type=email]').fill(email);
    await this.seite.locator('input[type=password]').fill(passwort);
    await this.tippe('Anmelden');
    await this.ruhe();
  }
  async abmelden() {
    await this.seite.locator('button[aria-label="Abmelden"]').first().click();
    await this.seite.getByRole('button', { name: 'Abbrechen', exact: true }).last().waitFor();
    await this.tippe('Abmelden');
    await this.ruhe();
  }
  // Andere App nach vorne holen und zurückkehren, oder den Tab wechseln
  async wechsleWegUndZurueck({ warten = true } = {}) {
    await this.seite.evaluate(() => {
      for (const zustand of ['hidden', 'visible']) {
        Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => zustand });
        document.dispatchEvent(new Event('visibilitychange', { bubbles: true }));
      }
    });
    this.letzteAktion = Date.now();
    if (warten) await this.ruhe();
  }
  // Zeit vergehen lassen, bei der App und beim Server
  async vergeht(ms) {
    this.nachbau.versatz += ms;
    await this.seite.clock.fastForward(ms);
    this.letzteAktion = Date.now();
    await this.ruhe();
  }
  // Die gespeicherte Anmeldung ist abgelaufen und lässt sich nicht verlängern. Die App merkt es bei der Rückkehr.
  async anmeldungLaeuftAb() {
    this.erwarte(/Refresh Token Not Found/);
    await this.seite.evaluate(() => {
      const name = 'sb-mock-auth-token';
      const sitzung = JSON.parse(localStorage.getItem(name));
      localStorage.setItem(name, JSON.stringify({ ...sitzung, expires_at: Math.floor(Date.now() / 1000) - 10, refresh_token: 'ungültig' }));
    });
    await this.wechsleWegUndZurueck();
  }
  async neuLaden() {
    await this.seite.reload();
    this.letzteAktion = Date.now();
    await this.ruhe();
  }
  // Öffnet Praxis > Patienten und tippt auf der Karte eines Tiers auf einen Knopf, zum Beispiel "Befundung"
  async tippeAufKarte(tier, knopf) {
    await this.tippe(/^(Praxis|Practice|Clínica)$/);
    await this.tippe('Patienten');
    const titel = `button[title="${knopf}"]`;
    await this.seite.locator('div', { hasText: tier, has: this.seite.locator(titel) }).last().locator(titel).click();
    this.letzteAktion = Date.now();
    await this.ruhe();
  }
  // Beantwortet im Mobilitäts-Check die Fragen "von" bis "bis" mit der zweiten Stufe, das gibt je einen Punkt
  async beantworte(von = 1, bis = 13) {
    const fragen = this.seite.locator('.sheet div:has(> button:nth-child(5):last-child)');
    for (let i = von; i <= bis; i++) await fragen.nth(i - 1).locator('button').nth(1).click();
    return fragen.count();
  }
  // Wartet, bis die App eine Weile nichts mehr vom Server will. Soll etwas ausbleiben, länger warten: ruhe(1000)
  async ruhe(ms = 250) {
    for (const ende = Date.now() + 20_000; Date.now() < ende; await warte(40)) {
      if (!this.nachbau.offen && Date.now() - Math.max(this.nachbau.letzteAntwort, this.letzteAktion) > ms) return;
    }
    throw new Error('Die App fragt den Server ohne Ende ab, zuletzt: ' + this.nachbau.anfragen.slice(-5).map((a) => `${a.methode} ${a.pfad}`).join(', '));
  }

  // ── Fehler ──
  // Meldungen, die ein Test absichtlich auslöst, zum Beispiel erwarte(/Probe/)
  erwarte(...muster) { this.nachbau.erwartet.push(...muster); }
  istErwartet(meldung) { return this.nachbau.erwartet.some((muster) => muster.test(meldung)); }
  meldungen() { return this.nachbau.protokoll.map((e) => e.message); }
  unerwarteteMeldungen() {
    const netzGestoert = this.nachbau.gestoert.has('netz') || this.nachbau.gestoert.has('verloren');
    return this.nachbau.protokoll
      .filter((e) => !e.message?.includes(TESTFEHLER) && !(netzGestoert && /Keine Antwort|Failed to fetch|Load failed|NetworkError/.test(e.message)) && !this.istErwartet(e.message))
      .map((e) => `${e.kind}: ${e.message}`);
  }
  // Läuft nach jedem Test für jede geöffnete App
  async endkontrolle() {
    if (!this.seite.isClosed()) {
      await this.ruhe();
      if (!this.fehlerseiteErwartet && new URL(this.seite.url()).pathname === '/') await pruefe('Am Ende steht weder eine weiße Seite noch die Fehlerseite da', await this.kaputt(), false);
    }
    await pruefe('Kein Programmfehler', this.programmfehler.filter((f) => !this.istErwartet(f)), []);
    await pruefe('Kein unerwarteter Eintrag im Fehlerprotokoll', this.unerwarteteMeldungen(), []);
    await pruefe('Alle Anfragen tragen den richtigen Schlüssel', this.nachbau.falscheSchluessel, []);
    await pruefe('Alle Anfragen sind dem Nachbau bekannt', this.nachbau.unbekannt, []);
    await pruefe('Keine Verbindung zu fremden Servern', this.fremde, []);
  }
}

// Die gestellte Uhr von Playwright fängt Fehler in Zeitgebern ab, sie fielen in den Tests also nicht auf.
// Läuft auf jeder Seite nach dem Stellen der Uhr und meldet solche Fehler wieder so, wie der Browser es sonst tut.
function meldeFehlerInZeitgebern() {
  for (const name of ['setTimeout', 'setInterval', 'requestAnimationFrame', 'requestIdleCallback']) {
    const gestellt = window[name];
    if (gestellt) window[name] = (aufgabe, ...rest) => gestellt.call(window, typeof aufgabe !== 'function' ? aufgabe : (...werte) => { try { aufgabe(...werte); } catch (fehler) { window.reportError(fehler); } }, ...rest);
  }
}

// oeffne() startet die App. Angaben, alle freiwillig:
//   praxis   "fitfundog" oder "animalbalance"
//   als      "admin" oder "besitzer 4", ohne Angabe erscheint die Anmeldung
//   nachbau  eigene Daten oder ein zweites Gerät am selben Server
//   jetzt    Uhrzeit der App, sprache = Sprache des Geräts, breite und hoehe = Bildschirm in Punkten
//   speicher Einträge im Speicher des Browsers, vorher = Skript vor dem Start der App, pfad = Teil hinter der Adresse
//   vorseite true = im selben Tab war vorher eine andere Seite offen, dorthin führt die Zurück-Taste
//   stoere   Funktion, die vor dem Start Dateien der App abfangen kann, siehe fehlerseite.spec.js
export const test = grundlage.extend({
  oeffne: async ({ browser }, benutze, info) => {
    const offen = [];
    await benutze(async ({ praxis = 'fitfundog', als, jetzt = TESTZEIT, nachbau = new Nachbau({ jetzt }), sprache = 'de-DE', breite = 390, hoehe = 844, speicher = {}, vorher, pfad = '/', vorseite = false, stoere } = {}) => {
      const adresse = appAdresse(praxis);
      if (als) speicher = { 'sb-mock-auth-token': JSON.stringify(nachbau.sitzung(nachbau.konto(als, praxis))), ...speicher };
      const kontext = await browser.newContext({
        viewport: { width: breite, height: hoehe }, isMobile: true, hasTouch: true, locale: sprache, timezoneId: 'Europe/Berlin', serviceWorkers: 'block',
        ...(browser.browserType().name() === 'webkit' && { userAgent: IPHONE }),
        ...(Object.keys(speicher).length && { storageState: { cookies: [], origins: [{ origin: adresse, localStorage: Object.entries(speicher).map(([name, value]) => ({ name, value })) }] } }),
      });
      const app = new App({ kontext, nachbau, praxis });
      await kontext.route('**/*', (route) => {
        const anfrage = route.request();
        const { hostname } = new URL(anfrage.url());
        if (hostname === 'mock.localhost') return nachbau.bediene(route);
        if (hostname.endsWith('.localhost') || anfrage.url().startsWith('blob:')) return route.continue(); // blob: Safari lädt so die Knöpfe unter einem Video
        if (anfrage.resourceType() === 'document') return route.fulfill({ contentType: 'text/html', body: 'Fremde Seite' });
        if (!ERLAUBTE_BILDER.includes(hostname)) app.fremde.push(anfrage.url());
        return anfrage.resourceType() === 'image' ? route.fulfill({ contentType: 'image/png', headers: { 'access-control-allow-origin': '*' }, body: nachbau.bild }) : route.abort();
      });
      if (vorher) await kontext.addInitScript(vorher);
      if (stoere) await stoere(kontext);
      app.seite = await kontext.newPage();
      app.seite.setDefaultTimeout(10_000);
      app.seite.on('pageerror', (fehler) => app.programmfehler.push(String(fehler.stack || fehler).split('\n').slice(0, 4).join(' | ')));
      await app.seite.clock.install({ time: nachbau.uhr() });
      await kontext.addInitScript(meldeFehlerInZeitgebern);
      offen.push(app);
      if (vorseite) await app.seite.goto(adresse + VORSEITE);
      await app.seite.goto(adresse + pfad);
      app.letzteAktion = Date.now();
      await app.ruhe();
      return app;
    });
    for (const app of offen) await app.endkontrolle();
    // Bei einem Fehler festhalten, was zuletzt zu sehen war
    for (const [i, { seite }] of offen.entries()) if (info.errors.length && !seite.isClosed()) {
      await info.attach(`Ansicht ${i + 1}`, { body: await seite.screenshot(), contentType: 'image/png' }).catch(() => {});
    }
    for (const { kontext } of offen) await kontext.close();
  },
});
