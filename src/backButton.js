import { useEffect, useRef } from "react";

// Zurueck-Taste (seit 110)
// Schliesst immer das oberste Fenster, statt die App zu verlassen (Android-Taste, Wischgeste, Browser).
// Jedes offene Fenster meldet sich hier an, das zuletzt geoeffnete liegt oben. Pro Fenster steht ein Eintrag im
// Browserverlauf: Die Taste verbraucht ihn und schliesst das Fenster. Wird ein Fenster ueber X geschlossen, nimmt
// sync() den Eintrag wieder heraus, sonst liefe die naechste Betaetigung der Taste ins Leere.
// Ein Eintrag je Fenster ist noetig: Chrome ueberspringt Eintraege, die ohne Antippen nachgeschoben werden.

const layers = [];
let depth = Number(window.history.state?.appLayer) || 0; // Eintraege, die gerade von uns im Verlauf liegen
let ownMove = null; // laeuft gerade ein selbst ausgeloestes Zurueck? Dessen popstate gehoert nicht der Person
let timer = null;

// Sonst springt die Seite beim Schliessen an die Stelle, die der Browser zum Eintrag gemerkt hat
try { window.history.scrollRestoration = "manual"; } catch { /* alter Browser */ }

function sync() {
  timer = null;
  if (ownMove) return; // erst abwarten, danach laeuft sync noch einmal
  try {
    // depth erst nach dem Eintrag erhöhen: Lehnt der Browser ihn ab, ginge "Schließen" sonst einen Schritt zu weit zurück (seit 112)
    while (depth < layers.length) { window.history.pushState({ appLayer: depth + 1 }, ""); depth++; }
    if (depth > layers.length) {
      const back = layers.length - depth;
      ownMove = setTimeout(settle, 700); // falls der Browser kein popstate meldet
      window.history.go(back);
    }
  } catch { /* Verlauf gesperrt: Taste verhaelt sich wie ohne diese Datei */ }
}
const syncSoon = () => { if (timer === null) timer = setTimeout(sync, 0); };
function settle() {
  clearTimeout(ownMove);
  ownMove = null;
  depth = Number(window.history.state?.appLayer) || 0;
  syncSoon();
}

window.addEventListener("popstate", () => {
  if (ownMove) { settle(); return; }
  depth = Number(window.history.state?.appLayer) || 0;
  layers.slice(depth).reverse().forEach((l) => l.close());
  syncSoon();
});

// Meldet ein Fenster an, Rueckgabe = Abmelden
export function openLayer(close) {
  const layer = { close };
  layers.push(layer);
  syncSoon();
  return () => {
    const i = layers.indexOf(layer);
    if (i >= 0) layers.splice(i, 1);
    syncSoon();
  };
}

export function useBackLayer(open, close) {
  const latest = useRef(close);
  const isOpen = !!open;
  useEffect(() => { latest.current = close; });
  useEffect(() => (isOpen ? openLayer(() => latest.current()) : undefined), [isOpen]);
}
