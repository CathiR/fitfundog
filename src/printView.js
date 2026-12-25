// Druck- bzw. PDF-Ansicht in der App (seit 103, PDF seit 104)
// In der iPhone-App vom Home-Bildschirm gibt es weder neue Fenster noch window.print().
// Deshalb erzeugt die App das PDF selbst (html2canvas + jsPDF, erst bei Bedarf geladen)
// und bietet es ueber das Teilen-Menue (iPhone: Drucken, In Dateien sichern, Mail) bzw.
// als Download (Mac/PC) an. Die Seite wird in A4-Breite gerendert, in der Vorschau auf
// die Bildschirmbreite verkleinert und beim PDF zwischen Zeilen/Abschnitten umbrochen.

import { openLayer } from "./backButton";
import { reportException } from "./errorLog";

const HOST_ID = "print-view";
const PAGE_W = 794; // A4-Breite in CSS-Pixeln (210 mm bei 96 dpi)
const PAGE_H = Math.round((PAGE_W * 297) / 210); // 1123
const TOP_CONT = 32; // oberer Rand ab Seite 2
const BOTTOM = 18; // unterer Rand ueber der Fusszeile
// Elemente, die beim Seitenumbruch nicht zerschnitten werden duerfen
const ATOMIC = "tr,img,svg,.header,.meta-row,.exercise,.step,.video-row,.txt,.figs,.fig,.section-label,.doc-title,.footer-divider,.footer-cols,.footer-col,.footer-note,.plan-header,h1,h2,h3,p,li";
let restore = null;

// Teilen-Menue nur auf Touch-Geraeten (iPhone/iPad/Android); am Computer wird heruntergeladen
const useShare = (file) => !!(window.matchMedia && window.matchMedia("(pointer: coarse)").matches && navigator.canShare && navigator.canShare({ files: [file] }));

export function closePrintView() {
  if (restore) { restore(); restore = null; }
}

const safeName = (t) => (t || "Dokument")
  .replace(/ä/g, "ae").replace(/ö/g, "oe").replace(/ü/g, "ue").replace(/Ä/g, "Ae").replace(/Ö/g, "Oe").replace(/Ü/g, "Ue").replace(/ß/g, "ss")
  .replace(/[^A-Za-z0-9 ._-]+/g, "-").replace(/\s+/g, " ").trim().slice(0, 80);

async function buildPdf(doc, title) {
  const [{ default: html2canvas }, { jsPDF }] = await Promise.all([import("html2canvas"), import("jspdf")]);
  const body = doc.body;
  // Wiederkehrende Fusszeile separat rendern und auf jede Seite setzen
  const pf = doc.querySelector(".print-footer");
  let footerCanvas = null, footerH = 0;
  if (pf) {
    pf.style.setProperty("display", "flex", "important");
    pf.style.setProperty("position", "static", "important");
    pf.style.setProperty("width", PAGE_W + "px", "important");
    footerCanvas = await html2canvas(pf, { scale: 2, useCORS: true, backgroundColor: "#ffffff", logging: false });
    footerH = Math.ceil(pf.getBoundingClientRect().height);
    pf.style.setProperty("display", "none", "important");
  }
  const total = Math.ceil(body.scrollHeight);
  // Umbruchstellen: keine Schnitte durch "atomare" Elemente
  const boxes = [...body.querySelectorAll(ATOMIC)]
    .map((el) => { const r = el.getBoundingClientRect(); return [r.top + doc.defaultView.scrollY, r.bottom + doc.defaultView.scrollY]; })
    .filter(([t, b]) => b - t > 0 && b - t < PAGE_H * 0.8);
  const pages = [];
  let start = 0;
  while (start < total - 2) {
    const avail = PAGE_H - footerH - BOTTOM - (pages.length ? TOP_CONT : 0);
    let cut = start + avail;
    if (cut < total) {
      let best = cut;
      for (const [t, b] of boxes) if (t < best && b > best && t > start + 40) best = t;
      cut = best;
    } else cut = total;
    pages.push([start, cut]);
    start = cut;
  }
  const canvas = await html2canvas(body, { scale: 2, useCORS: true, backgroundColor: "#ffffff", logging: false, windowWidth: PAGE_W, width: PAGE_W, height: total });
  const s = canvas.width / PAGE_W;
  const pdf = new jsPDF({ unit: "px", format: [PAGE_W, PAGE_H], orientation: "portrait", hotfixes: ["px_scaling"], compress: true });
  pages.forEach(([a, b], i) => {
    if (i) pdf.addPage([PAGE_W, PAGE_H], "portrait");
    const slice = document.createElement("canvas");
    slice.width = canvas.width; slice.height = Math.ceil((b - a) * s);
    const ctx = slice.getContext("2d");
    ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, slice.width, slice.height);
    ctx.drawImage(canvas, 0, Math.floor(a * s), canvas.width, slice.height, 0, 0, canvas.width, slice.height);
    pdf.addImage(slice.toDataURL("image/jpeg", 0.92), "JPEG", 0, i ? TOP_CONT : 0, PAGE_W, b - a);
    if (footerCanvas) pdf.addImage(footerCanvas.toDataURL("image/jpeg", 0.92), "JPEG", 0, PAGE_H - footerH, PAGE_W, footerH);
  });
  const blob = pdf.output("blob");
  return new File([blob], safeName(title) + ".pdf", { type: "application/pdf" });
}

export function openPrintView(html, { title } = {}) {
  closePrintView();
  const docTitle = title || (html.match(/<title>([^<]*)<\/title>/i) || [])[1] || document.title;

  const host = document.createElement("div");
  host.id = HOST_ID;
  host.setAttribute("role", "dialog");
  host.setAttribute("aria-label", docTitle);
  host.style.cssText = "position:fixed;inset:0;z-index:2147483000;background:#eef3f3;overflow:auto;-webkit-overflow-scrolling:touch;font-family:'DM Sans',sans-serif";
  host.innerHTML = `
<div style="position:sticky;top:0;z-index:5;display:flex;gap:8px;align-items:center;padding:calc(10px + env(safe-area-inset-top)) 14px 10px;background:#1E4A4B">
  <button type="button" data-pv="pdf" disabled style="flex:1;min-height:44px;padding:0 16px;border-radius:10px;border:none;font:700 15px 'DM Sans',sans-serif;background:#fff;color:#1E4A4B;opacity:.6">PDF wird erstellt …</button>
  <button type="button" data-pv="close" style="min-height:44px;padding:0 16px;border-radius:10px;border:1.5px solid rgba(255,255,255,.6);font:700 15px 'DM Sans',sans-serif;background:transparent;color:#fff">Schließen</button>
</div>
<div data-pv="hint" style="font-size:12px;color:#3D6060;text-align:center;padding:8px 14px 0"></div>
<div style="padding:10px 8px 40px"><div data-pv="frame-wrap" style="margin:0 auto;background:#fff;box-shadow:0 2px 16px rgba(0,0,0,.08);overflow:hidden">
  <iframe data-pv="frame" title="${docTitle.replace(/"/g, "&quot;")}" style="display:block;border:0;width:${PAGE_W}px;height:${PAGE_H}px;transform-origin:0 0"></iframe>
</div></div>`;
  document.body.appendChild(host);

  const prevOverflow = document.body.style.overflow;
  document.body.style.overflow = "hidden";
  const btn = host.querySelector('[data-pv="pdf"]');
  const hint = host.querySelector('[data-pv="hint"]');
  const wrap = host.querySelector('[data-pv="frame-wrap"]');
  const frame = host.querySelector('[data-pv="frame"]');
  let alive = true, file = null;

  const fit = () => {
    const d = frame.contentDocument;
    const h = d && d.body ? Math.max(PAGE_H, Math.ceil(d.body.scrollHeight)) : PAGE_H;
    frame.style.height = h + "px";
    const scale = Math.min(1, (host.clientWidth - 16) / PAGE_W);
    frame.style.transform = `scale(${scale})`;
    wrap.style.width = PAGE_W * scale + "px";
    wrap.style.height = h * scale + "px";
  };
  window.addEventListener("resize", fit);

  // Druck-HTML im Frame: feste A4-Breite, wiederkehrende Fusszeile nur im PDF (dort pro Seite)
  frame.srcdoc = html.replace("</head>", `<style>html,body{width:${PAGE_W}px!important;margin:0!important;overflow:hidden!important}.print-footer{display:none!important}</style></head>`);
  frame.addEventListener("load", async () => {
    const d = frame.contentDocument;
    try { await d.fonts?.ready; } catch { /* egal */ }
    await Promise.all([...d.images].map((im) => (im.complete ? 0 : new Promise((r) => { im.onload = im.onerror = r; }))));
    if (!alive) return;
    fit();
    try {
      file = await buildPdf(d, docTitle);
      if (!alive) return;
      const canShare = useShare(file);
      btn.textContent = canShare ? "PDF teilen / drucken" : "PDF herunterladen";
      hint.textContent = canShare ? "Im Teilen-Menü: Drucken, In Dateien sichern oder per Mail senden." : "Das PDF wird gespeichert und kann dann geöffnet und gedruckt werden.";
      btn.disabled = false; btn.style.opacity = "1";
      fit();
    } catch (e) {
      if (!alive) return; // Ansicht schon geschlossen, dann scheitert das PDF ohne Folgen (seit 112)
      reportException("pdf", e, "PDF-Ansicht");
      btn.textContent = "PDF konnte nicht erstellt werden";
      hint.textContent = "Bitte erneut versuchen. Fehler: " + (e?.message || e);
    }
  }, { once: true });

  btn.addEventListener("click", async () => {
    if (!file) return;
    if (useShare(file)) {
      try { await navigator.share({ files: [file], title: docTitle }); } catch { /* abgebrochen */ }
      return;
    }
    const url = URL.createObjectURL(file);
    const a = document.createElement("a");
    a.href = url; a.download = file.name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  });
  host.querySelector('[data-pv="close"]').addEventListener("click", () => closePrintView());
  const onKey = (e) => { if (e.key === "Escape") closePrintView(); };
  document.addEventListener("keydown", onKey);
  const removeLayer = openLayer(() => closePrintView()); // Zurueck-Taste (seit 110)

  restore = () => {
    alive = false;
    removeLayer();
    window.removeEventListener("resize", fit);
    document.removeEventListener("keydown", onKey);
    host.remove();
    document.body.style.overflow = prevOverflow;
  };
}
