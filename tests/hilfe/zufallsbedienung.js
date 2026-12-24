// Bedient die App zufällig: antippen, auswählen, eintippen, zurückgehen, in eine andere App wechseln.
// Dieselbe Startzahl ergibt immer denselben Weg, ein Fehler lässt sich also wiederholen.
// Dafür steht die Uhr: Jeder Schritt wartet, bis alles beantwortet ist, danach geht es ein Zwanzigstel einer Sekunde weiter.
import { pruefe } from './app.js';
import { wuerfel } from './zufall.js';

const SPAETER = '« vier Sekunden später »';
const warte = (ms) => new Promise((fertig) => setTimeout(fertig, ms));

// Abmelden und Konto löschen beenden den Durchlauf und haben eigene Tests
const AUSGENOMMEN = 'abmelden|log out|cerrar ses|Konto löschen|delete account|eliminar cuenta';
const EINGABEN = {
  date: ['2027-03-15', '2020-02-29', '', '2027-01-04'], time: ['09:00', ''], color: ['#aa3311'], number: ['-1', '0', '1', '3', '7', '10'],
  text: ['Be', '', 'üß <b>x</b> "\'', 'x@example.org', 'Lange Eingabe '.repeat(12), '#12', '(['],
};

// Läuft vor dem Start der App und zählt, was noch unterwegs ist: Anfragen, Antworten und Schritte im Verlauf des Browsers
export function zaehleOffenes() {
  window.offenes = 0;
  window.eintraege = 0; // im Verlauf neu angelegt
  const zaehle = (tue) => async function (...angaben) {
    window.offenes++;
    try { return await tue.apply(this, angaben); } finally { window.offenes--; }
  };
  window.fetch = zaehle(window.fetch);
  for (const lies of ['text', 'json', 'blob', 'arrayBuffer']) Response.prototype[lies] = zaehle(Response.prototype[lies]);
  if (navigator.locks) navigator.locks.request = zaehle(navigator.locks.request); // damit stimmt sich die Anmeldung zwischen mehreren Tabs ab
  const trageEin = history.pushState.bind(history);
  history.pushState = (...angaben) => { window.eintraege++; trageEin(...angaben); };
  const gehe = history.go.bind(history);
  history.go = (schritte) => {
    window.offenes++;
    addEventListener('popstate', () => { window.offenes--; }, { once: true });
    gehe(schritte);
  };
}

// Läuft in der Seite und stellt window.zufallsschritt bereit
function richteEin({ ausgenommen, eingaben, spaeter }) {
  window.open = () => null;
  window.confirm = () => true;
  window.alert = window.print = () => {};
  // Ohne Bewegung steht jedes Fenster sofort an seinem Platz
  const stil = document.head.appendChild(document.createElement('style'));
  stil.textContent = '*, *::before, *::after { animation: none !important; transition: none !important; }';
  // Links bleiben ohne Wirkung, sonst würde die App verlassen
  document.addEventListener('click', (e) => { if (e.target.closest?.('a[href]')) e.preventDefault(); }, true);

  const tabu = new RegExp(ausgenommen, 'i');
  const bedient = new Set();
  const eines = (liste, zufall) => liste[Math.floor(zufall * liste.length)];
  const reagiertAuf = (el) => el[Object.keys(el).find((k) => k.startsWith('__reactProps$'))] || {};
  const sichtbar = (el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden'; };
  // Lässt sich das Element antippen, oder liegt etwas darüber?
  const erreichbar = (el) => {
    el.scrollIntoView({ block: 'center' });
    const { x, y, width, height } = el.getBoundingClientRect();
    return el.contains(document.elementFromPoint(x + width / 2, y + height / 2));
  };
  const name = (el, text = el.textContent) => String(el.title || el.getAttribute('aria-label') || (text || el.placeholder || '').slice(0, 200).trim().replace(/\s+/g, ' ').slice(0, 40) || el.getAttribute('class') || el.tagName);
  // Wert so setzen, dass React es wie eine Eingabe von Hand bemerkt
  const setze = (el, wert) => {
    const art = { TEXTAREA: HTMLTextAreaElement, SELECT: HTMLSelectElement }[el.tagName] || HTMLInputElement;
    Object.getOwnPropertyDescriptor(art.prototype, 'value').set.call(el, wert);
    for (const ereignis of ['input', 'change']) el.dispatchEvent(new Event(ereignis, { bubbles: true }));
  };
  const bediene = ([wurf, nurNeues, welches, wert]) => {
    // Die Zurück-Taste nur, wenn ein Fenster offen ist, sonst verlässt sie die App
    if (wurf < 0.03 && history.state?.appLayer > 0) { history.go(-1); return '« Zurück-Taste »'; }
    if (wurf > 0.98) {
      for (const zustand of ['hidden', 'visible']) {
        Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => zustand });
        document.dispatchEvent(new Event('visibilitychange', { bubbles: true }));
      }
      return '« andere App und zurück »';
    }
    if (wurf > 0.95) return spaeter;
    const namen = new Map();
    for (const el of document.querySelectorAll('#root > div *:not(.sheet), #print-view button')) {
      const r = reagiertAuf(el);
      if ((r.onClick || r.onChange || r.onSubmit || el.closest('#print-view')) && !el.disabled && sichtbar(el) && !tabu.test(name(el))) namen.set(el, name(el));
    }
    // Meistens etwas Neues, damit der Durchlauf in alle Ecken kommt. Das X eines Fensters hat keinen Namen und gilt
    // immer als neu, so geht es weiter, wenn im Fenster alles probiert ist. Was verdeckt ist, scheidet aus.
    const neu = (el) => !bedient.has(namen.get(el)) || (el.closest('.sheet') && !el.textContent && el.tagName === 'BUTTON');
    let el;
    while (namen.size && !el) {
      const alle = [...namen.keys()], neue = alle.filter(neu);
      el = eines(neue.length && nurNeues < 0.7 ? neue : alle, welches);
      if (!erreichbar(el)) { namen.delete(el); el = null; }
    }
    if (!el) return '« nichts zu bedienen »';
    bedient.add(namen.get(el));
    const lesbar = name(el, el.innerText);
    if (el.tagName === 'SELECT') setze(el, eines([...el.options], wert).value);
    else if (reagiertAuf(el).onChange && ['INPUT', 'TEXTAREA'].includes(el.tagName) && !['file', 'checkbox'].includes(el.type)) setze(el, eines(eingaben[el.type] || eingaben.text, wert));
    else el.click();
    return lesbar;
  };
  // Wartet, bis nichts mehr unterwegs ist und alles angezeigt wird. Geht auch bei stehender Uhr.
  const lasseVor = () => new Promise((fertig) => { const { port1, port2 } = new MessageChannel(); port1.onmessage = fertig; port2.postMessage(0); });
  const beruhige = window.beruhige = async () => { for (let still = 0; still < 12; still++) { if (window.offenes) still = 0; await lasseVor(); } };
  const kaputt = () => { const wurzel = document.getElementById('root'); return !wurzel?.children.length || !!wurzel.querySelector(':scope > [role="alert"]'); };
  // Ein Schritt. Ergebnis: was bedient wurde und wie viele Einträge es im Verlauf schon gab, oder null, wenn die App abgestürzt ist
  window.zufallsschritt = async (wuerfe) => {
    await beruhige();
    if (kaputt()) return null;
    const bedientes = bediene(wuerfe);
    await beruhige();
    return { bedientes, eintraege: window.eintraege };
  };
}

// Gibt zurück, ob die App abgestürzt ist und welche Bedienelemente der Reihe nach dran waren
async function bedieneZufaellig(app, startzahl, schritte) {
  const { seite, nachbau } = app;
  const zufall = wuerfel(startzahl);
  const weg = [];
  const eintraege = []; // wann sie im Verlauf entstanden sind
  const safari = seite.context().browser().browserType().name() === 'webkit';
  nachbau.haltUhrAn();
  nachbau.versatz += 1000;
  await seite.clock.pauseAt(nachbau.uhr());
  await seite.evaluate(richteEin, { ausgenommen: AUSGENOMMEN, eingaben: EINGABEN, spaeter: SPAETER });
  while (weg.length < schritte) {
    const schritt = await seite.evaluate((wuerfe) => window.zufallsschritt(wuerfe), Array.from({ length: 4 }, zufall));
    if (!schritt) break;
    const { bedientes } = schritt;
    weg.push(bedientes);
    // Safari nimmt in zehn Sekunden höchstens 100 neue Einträge an. So viele Fenster öffnet keine Person, also wartet der Test.
    while (eintraege.length < schritt.eintraege) eintraege.push(Date.now());
    const pause = eintraege.at(-90) + 10_500 - Date.now();
    if (safari && pause > 0) await warte(pause);
    // Vier Sekunden vergehen in kleinen Stücken, damit der Browser mitkommt. Danach sind Meldungen wieder verschwunden.
    for (const ms of bedientes === SPAETER ? Array(8).fill(500) : [50]) {
      nachbau.versatz += ms;
      await seite.clock.runFor(ms);
      if (ms > 50) await seite.evaluate(() => window.beruhige());
    }
  }
  nachbau.lassUhrWeiterlaufen();
  await seite.clock.resume();
  app.letzteAktion = Date.now();
  return { abgestuerzt: await app.kaputt(), weg };
}

// Bedient die App und prüft, dass sie nicht abstürzt. Sonst nennt die Meldung die letzten Schritte davor.
export async function pruefeAufAbsturz(app, startzahl, schritte) {
  // Schließt sich die Druckansicht, während das PDF entsteht, oder ist gerade eine unvollständige Farbe eingetragen,
  // steht das im Fehlerprotokoll. Für die Person bleibt es ohne Folgen, das PDF selbst prüft drucken.spec.js
  app.erwarte(/^PDF-Ansicht: /);
  const { abgestuerzt, weg } = await bedieneZufaellig(app, startzahl, schritte);
  await pruefe(`Nach ${schritte} zufälligen Schritten läuft die App noch`, abgestuerzt ? `Absturz nach: ${weg.slice(-10).join(' > ')}` : 'ja', 'ja');
}
