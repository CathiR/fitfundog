// Druckansicht in der App (seit 103)
// Frueher wurde fuer den Druck ein neues Fenster geoeffnet (window.open). Das geht in der
// iPhone-App vom Home-Bildschirm nicht. Jetzt erscheint die Druckansicht als Vollbild in der
// App; "Drucken / PDF" ruft window.print() fuer die aktuelle Seite auf, die App selbst wird
// dabei per Druck-CSS ausgeblendet. Der Inhalt liegt in einem Shadow-Root, damit sich die
// Styles von Druckseite und App nicht gegenseitig beeinflussen.

const HOST_ID = "print-view";
const GLOBAL_STYLE_ID = "print-view-global";
let restore = null;

export function closePrintView() {
  if (restore) { restore(); restore = null; }
}

export function openPrintView(html, { title } = {}) {
  closePrintView();
  const parsed = new DOMParser().parseFromString(html, "text/html");
  const css = [...parsed.querySelectorAll("style")]
    .map((s) => s.textContent)
    .join("\n")
    // body-Regeln der Druckseite auf den Seiten-Container umlenken
    .replace(/(^|[}\s,])body(?=\s*[{,])/g, "$1.pv-page");
  const bodyHtml = parsed.body.innerHTML;
  const docTitle = title || parsed.title || document.title;

  const globalStyle = document.createElement("style");
  globalStyle.id = GLOBAL_STYLE_ID;
  globalStyle.textContent =
    `@media print{body>*:not(#${HOST_ID}){display:none!important}` +
    `html,body{height:auto!important;overflow:visible!important;background:#fff!important}` +
    `#${HOST_ID}{position:static!important;overflow:visible!important;height:auto!important;background:#fff!important}}` +
    `@page{margin:0.8cm}`;
  document.head.appendChild(globalStyle);

  const host = document.createElement("div");
  host.id = HOST_ID;
  host.setAttribute("role", "dialog");
  host.setAttribute("aria-label", docTitle);
  host.style.cssText = "position:fixed;inset:0;z-index:2147483000;background:#eef3f3;overflow:auto;-webkit-overflow-scrolling:touch";
  const root = host.attachShadow({ mode: "open" });
  root.innerHTML = `
<style>
.pv-bar{position:sticky;top:0;z-index:5;display:flex;gap:8px;align-items:center;padding:calc(10px + env(safe-area-inset-top)) 14px 10px;background:#1E4A4B;font-family:"DM Sans",sans-serif}
.pv-bar button{min-height:44px;padding:0 16px;border-radius:10px;border:none;font-family:inherit;font-size:15px;font-weight:700;cursor:pointer}
.pv-print{background:#fff;color:#1E4A4B;flex:1}
.pv-close{background:transparent;color:#fff;border:1.5px solid rgba(255,255,255,.6)!important}
.pv-hint{font-family:"DM Sans",sans-serif;font-size:12px;color:#3D6060;text-align:center;padding:8px 14px 0}
.pv-wrap{padding:12px 8px 40px}
.pv-page{max-width:820px;margin:0 auto;background:#fff;box-shadow:0 2px 16px rgba(0,0,0,.08)}
${css}
@media print{.pv-bar,.pv-hint{display:none!important}.pv-wrap{padding:0}.pv-page{max-width:none;box-shadow:none;margin:0}}
</style>
<div class="pv-bar">
  <button class="pv-print" type="button">Drucken / PDF</button>
  <button class="pv-close" type="button">Schließen</button>
</div>
<div class="pv-hint">Als PDF speichern: im Druckdialog "Als PDF sichern" wählen bzw. am iPhone über "Teilen" sichern.</div>
<div class="pv-wrap"><div class="pv-page">${bodyHtml}</div></div>`;
  document.body.appendChild(host);

  const prevTitle = document.title;
  const prevOverflow = document.body.style.overflow;
  document.title = docTitle; // wird beim Speichern als PDF oft als Dateiname genutzt
  document.body.style.overflow = "hidden";

  const onKey = (e) => { if (e.key === "Escape") closePrintView(); };
  document.addEventListener("keydown", onKey);
  root.querySelector(".pv-close").addEventListener("click", () => closePrintView());
  // overflow:hidden am body gilt nur am Bildschirm: das Druck-CSS oben setzt es mit !important zurueck
  root.querySelector(".pv-print").addEventListener("click", () => { window.print(); });

  restore = () => {
    document.removeEventListener("keydown", onKey);
    host.remove();
    globalStyle.remove();
    document.title = prevTitle;
    document.body.style.overflow = prevOverflow;
  };
}
