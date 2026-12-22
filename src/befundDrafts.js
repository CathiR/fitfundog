// Entwuerfe der Befundung auf dem Geraet (seit 110)
// Jede Aenderung liegt bis zum Speichern im Browserspeicher, damit Reiterwechsel, Neuladen oder ein Anruf nichts kosten.
// Ein Eintrag je Tier: befund_draft_<Tier-ID> = { <Befund-ID>: { at, open, draft } }
//   at = letzte Aenderung, open = Bearbeitung war zuletzt offen, draft.isNew = noch nie gespeichert
// Beim Abmelden loescht App.jsx alle Entwuerfe (nach Hinweis), beim Loeschen eines Tieres dessen Entwuerfe.

const PREFIX = "befund_draft_";
export const DRAFT_TEXTS = ["anamnese", "palpation", "bewegung", "empfehlung", "internal_notes"];

export const todayStr = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
const text = (v) => (typeof v === "string" ? v : "");

// Kennung entsteht schon in der App: Wird das Speichern wiederholt, trifft es denselben Befund statt einen zweiten anzulegen
const newId = () => {
  if (window.crypto?.randomUUID) return window.crypto.randomUUID();
  const b = window.crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 15) | 64; b[8] = (b[8] & 63) | 128;
  const h = [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
  return [h.slice(0, 8), h.slice(8, 12), h.slice(12, 16), h.slice(16, 20), h.slice(20)].join("-");
};

// Einheitliche Form fuer Befunde aus der Datenbank und aus dem Browserspeicher, unbrauchbare Felder werden ersetzt
export function toDraft(a, id = a?.id) {
  const d = { id, isNew: a?.isNew === true, assessed_on: /^\d{4}-\d{2}-\d{2}$/.test(a?.assessed_on || "") ? a.assessed_on : todayStr() };
  DRAFT_TEXTS.forEach((k) => { d[k] = text(a?.[k]); });
  d.findings = (Array.isArray(a?.findings) ? a.findings : [])
    .filter((f) => f && f.region && f.structure && f.finding_type)
    .map((f) => ({ layer: text(f.layer), side: text(f.side), region: text(f.region), structure: text(f.structure), finding_type: text(f.finding_type), severity: Math.min(3, Math.max(1, Math.round(Number(f.severity)) || 1)), note: text(f.note) }));
  return d;
}
export const emptyDraft = () => toDraft({ isNew: true }, newId());
export const sameDraft = (a, b) => JSON.stringify(toDraft({ ...a, isNew: false })) === JSON.stringify(toDraft({ ...b, isNew: false }));

export function readDrafts(patientId) {
  const out = {};
  try {
    const raw = JSON.parse(localStorage.getItem(PREFIX + patientId) || "{}");
    for (const [id, e] of Object.entries(raw || {})) {
      if (e?.draft && typeof e.draft === "object") out[id] = { at: Number(e.at) || 0, open: e.open === true, draft: toDraft(e.draft, id) };
    }
  } catch { /* Speicher gesperrt oder Eintrag unlesbar: wie kein Entwurf */ }
  return out;
}

// false = Browserspeicher gesperrt oder voll, dann fragt die Befundung beim Schliessen wie frueher nach
function writeDrafts(patientId, drafts) {
  try {
    if (Object.keys(drafts).length) localStorage.setItem(PREFIX + patientId, JSON.stringify(drafts));
    else localStorage.removeItem(PREFIX + patientId);
    return true;
  } catch { return false; }
}
export const storeDraft = (patientId, draft, open) => {
  const old = readDrafts(patientId);
  return writeDrafts(patientId, { ...old, [draft.id]: { at: Date.now(), open, draft } });
};
export const setDraftOpen = (patientId, id, open) => {
  const old = readDrafts(patientId);
  if (old[id]) writeDrafts(patientId, { ...old, [id]: { ...old[id], open } });
};
export const dropDraft = (patientId, id) => {
  const rest = readDrafts(patientId);
  delete rest[id];
  writeDrafts(patientId, rest);
};

// Tiere mit Entwuerfen, fuer Patientenkarte und Abmelden
export function draftPatientIds() {
  try { return Object.keys(localStorage).filter((k) => k.startsWith(PREFIX)).map((k) => k.slice(PREFIX.length)); } catch { return []; }
}
export const dropPatientDrafts = (patientId) => { writeDrafts(patientId, {}); };
export const dropAllDrafts = () => { draftPatientIds().forEach(dropPatientDrafts); };
