import { Component } from "react";
import { reportError } from "./errorLog";

// Fehlerseite (seit 110): Bricht die Anzeige ab, erscheint ein Hinweis statt einer weissen Seite.
// Bewusst ohne Bausteine und Farben aus App.jsx, damit sie auch dann funktioniert, wenn dort der Fehler steckt.
const TEXT = {
  de: { title: "Da ist etwas schiefgelaufen", text: "Diese Seite konnte nicht angezeigt werden. Gespeicherte Daten sind nicht verloren. Der Fehler wird automatisch gemeldet.", button: "Neu laden" },
  en: { title: "Something went wrong", text: "This page could not be displayed. Saved data is not lost. The error is reported automatically.", button: "Reload" },
  es: { title: "Algo ha salido mal", text: "No se pudo mostrar esta página. Los datos guardados no se han perdido. El error se comunica automáticamente.", button: "Volver a cargar" },
};
const textFor = () => {
  let lang = "";
  try { lang = localStorage.getItem("app_lang") || ""; } catch { /* Speicher gesperrt */ }
  return TEXT[lang] || TEXT[(navigator.language || "").slice(0, 2).toLowerCase()] || TEXT.de;
};

export default class ErrorBoundary extends Component {
  state = { failed: false };

  static getDerivedStateFromError() { return { failed: true }; }

  componentDidCatch(error, info) {
    const name = error?.name && error.name !== "Error" ? error.name + ": " : "";
    reportError({ kind: "anzeige", message: name + (error?.message || String(error)), detail: (error?.stack || "").slice(0, 1100) + "\n--\n" + (info?.componentStack || "").trim() });
  }

  render() {
    if (!this.state.failed) return this.props.children;
    const t = textFor();
    return (
      <div role="alert" style={{ minHeight: "100vh", background: "#F2F6F6", color: "#102828", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 14, padding: 24, textAlign: "center" }}>
        <svg width="46" height="46" viewBox="0 0 24 24" fill="none" stroke="#102828" strokeWidth="1.6" strokeLinecap="round" aria-hidden="true"><circle cx="12" cy="12" r="10" /><line x1="12" y1="7.5" x2="12" y2="13" /><line x1="12" y1="16.5" x2="12.01" y2="16.5" /></svg>
        <div style={{ fontFamily: "'Playfair Display',serif", fontSize: 20, fontWeight: 700 }}>{t.title}</div>
        <div style={{ fontFamily: "'DM Sans',sans-serif", fontSize: 14, lineHeight: 1.5, maxWidth: 320 }}>{t.text}</div>
        <button type="button" onClick={() => window.location.reload()} style={{ marginTop: 6, minHeight: 46, padding: "0 24px", borderRadius: 12, border: "none", background: "#102828", color: "white", fontFamily: "'DM Sans',sans-serif", fontWeight: 700, fontSize: 15, cursor: "pointer" }}>{t.button}</button>
      </div>
    );
  }
}
