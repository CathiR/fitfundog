import { useState, useEffect } from "react";
import { supabase } from "./supabase";

// ── Befundung (seit 101) ──
// Nur fuer den Praxis-Admin. Besitzer sehen davon (noch) nichts: die Tabellen
// assessments / assessment_findings sind per RLS nur fuer den Admin lesbar.
// Grafiken: Skelett = Ellenberger/Baum/Dittrich, Anatomie des Hundes (1889, gemeinfrei),
// Fell-Umriss daraus abgeleitet, Muskeln schematisch nachgezeichnet. Koordinaten in % des Bildes (1000x779).

const IMG = { fell: "/befund/fell.webp", skelett: "/befund/skelett.webp", muskeln: "/befund/muskeln.webp" };
const IMG_RATIO = "1000 / 779";

const REGIONS = [
  { id: "kopf", name: "Kopf / Kiefer", x: 11, y: 18, muskeln: ["M. masseter", "M. temporalis"], skelett: ["Kiefergelenk", "Schädel"], fell: ["Haut / Fell Kopf"] },
  { id: "hals", name: "Hals", x: 23, y: 24, muskeln: ["M. brachiocephalicus", "M. splenius capitis", "M. omotransversarius", "M. trapezius (Halsteil)"], skelett: ["Halswirbelsäule", "Atlas / Axis"], fell: ["Haut / Fell Hals"] },
  { id: "schulter", name: "Schulter", x: 30, y: 38, muskeln: ["M. supraspinatus", "M. infraspinatus", "M. deltoideus", "M. trapezius (Brustteil)"], skelett: ["Schultergelenk", "Schulterblatt"], fell: ["Haut / Fell Schulter"] },
  { id: "oberarm", name: "Oberarm / Ellenbogen", x: 29, y: 55, muskeln: ["M. triceps brachii", "M. biceps brachii"], skelett: ["Oberarmknochen (Humerus)", "Ellenbogengelenk"], fell: ["Haut / Fell Oberarm"] },
  { id: "unterarm", name: "Unterarm / Pfote", x: 33, y: 78, muskeln: ["Unterarmstrecker", "Unterarmbeuger"], skelett: ["Handwurzelgelenk", "Zehengelenke"], fell: ["Haut / Fell Unterarm", "Pfote / Ballen"] },
  { id: "ruecken", name: "Rücken (Brustbereich)", x: 48, y: 33, muskeln: ["M. latissimus dorsi", "M. longissimus thoracis", "M. iliocostalis"], skelett: ["Brustwirbelsäule", "Rippen"], fell: ["Haut / Fell Rücken"] },
  { id: "lende", name: "Lende", x: 63, y: 32, muskeln: ["M. longissimus lumborum", "M. iliopsoas"], skelett: ["Lendenwirbelsäule", "Iliosakralgelenk"], fell: ["Haut / Fell Lende"] },
  { id: "becken", name: "Becken / Kruppe", x: 76, y: 31, muskeln: ["M. glutaeus medius", "M. glutaeus superficialis"], skelett: ["Hüftgelenk", "Becken"], fell: ["Haut / Fell Kruppe"] },
  { id: "oberschenkel", name: "Oberschenkel", x: 79, y: 48, muskeln: ["M. biceps femoris", "M. semitendinosus", "M. semimembranosus", "M. quadriceps femoris", "M. tensor fasciae latae"], skelett: ["Kniegelenk", "Oberschenkelknochen (Femur)"], fell: ["Haut / Fell Oberschenkel"] },
  { id: "unterschenkel", name: "Unterschenkel / Sprunggelenk", x: 84, y: 72, muskeln: ["M. gastrocnemius", "M. tibialis cranialis", "M. fibularis longus", "Achillessehne"], skelett: ["Schienbein (Tibia)", "Wadenbein (Fibula)", "Sprunggelenk", "Zehengelenke"], fell: ["Haut / Fell Hinterbein", "Pfote / Ballen"] },
  { id: "rute", name: "Rute", x: 93, y: 72, muskeln: ["Rutenmuskulatur"], skelett: ["Schwanzwirbel"], fell: ["Haut / Fell Rute"] },
];
const ARTEN = {
  muskeln: ["Verspannung", "Tonusminderung", "Druckschmerz", "Atrophie", "Triggerpunkt"],
  skelett: ["Bewegungseinschränkung", "Druckschmerz", "Gelenkerguss / Schwellung", "Instabilität", "Läsion", "Krepitation (Knirschen im Gelenk)"],
  fell: ["Narbe", "Schwellung", "Wärme", "Fellzustand", "Sensibilitätsstörung"],
  wirbelsaeule: ["Bewegungseinschränkung", "Druckschmerz", "Läsion", "Fehlhaltung", "Steifigkeit / Schonhaltung"],
};
const WS = ["Halswirbelsäule", "Atlas / Axis", "Brustwirbelsäule", "Lendenwirbelsäule", "Iliosakralgelenk", "Schwanzwirbel"];
const GRADE = [
  { v: 1, label: "+", word: "leicht", bg: "#F7D9A8", fg: "#5A3A0A" },
  { v: 2, label: "++", word: "mittel", bg: "#E8893A", fg: "#2B1604" },
  { v: 3, label: "+++", word: "stark", bg: "#A8401A", fg: "#FFFFFF" },
];
const LAYERS = [{ id: "fell", label: "Fell" }, { id: "skelett", label: "Skelett" }, { id: "muskeln", label: "Muskeln" }];
const SIDES = [{ id: "links", label: "Links" }, { id: "rechts", label: "Rechts" }];
const FIELDS = [
  { key: "anamnese", label: "Anamnese", ph: "Vorgeschichte, Beobachtungen der Besitzer" },
  { key: "palpation", label: "Palpation", ph: "Tastbefund" },
  { key: "bewegung", label: "Bewegung", ph: "Gangbild, Beweglichkeit" },
  { key: "empfehlung", label: "Empfehlung", ph: "Übungen, nächste Kontrolle" },
];
// Vereinfachte Namen fuer Besitzer (formuliert, von Claudia durchzusehen)
const LAY = {
  "M. masseter": "Kaumuskel", "M. temporalis": "Schläfenmuskel",
  "M. brachiocephalicus": "Arm-Kopf-Muskel", "M. splenius capitis": "Riemenmuskel (Nacken)", "M. omotransversarius": "Schulter-Hals-Muskel",
  "M. trapezius (Halsteil)": "Kapuzenmuskel, Halsteil", "M. trapezius (Brustteil)": "Kapuzenmuskel, Brustteil", "Atlas / Axis": "erster und zweiter Halswirbel",
  "M. supraspinatus": "Obergrätenmuskel", "M. infraspinatus": "Untergrätenmuskel", "M. deltoideus": "Deltamuskel",
  "M. triceps brachii": "Oberarmstrecker", "M. biceps brachii": "Oberarmbeuger", "Oberarmknochen (Humerus)": "Oberarmknochen",
  "M. latissimus dorsi": "breiter Rückenmuskel", "M. longissimus thoracis": "langer Rückenmuskel", "M. iliocostalis": "Darmbein-Rippen-Muskel",
  "M. longissimus lumborum": "langer Rückenmuskel, Lendenteil", "M. iliopsoas": "innerer Lendenmuskel", "Iliosakralgelenk": "Kreuz-Darmbein-Gelenk",
  "M. glutaeus medius": "mittlerer Kruppenmuskel", "M. glutaeus superficialis": "oberflächlicher Kruppenmuskel",
  "M. biceps femoris": "hinterer Oberschenkelmuskel, außen", "M. semitendinosus": "hinterer Oberschenkelmuskel, Mitte", "M. semimembranosus": "hinterer Oberschenkelmuskel, innen",
  "M. quadriceps femoris": "vorderer Oberschenkelmuskel", "M. tensor fasciae latae": "Schenkelbindenspanner", "Oberschenkelknochen (Femur)": "Oberschenkelknochen",
  "M. gastrocnemius": "Wadenmuskel", "M. tibialis cranialis": "vorderer Schienbeinmuskel", "M. fibularis longus": "langer Wadenbeinmuskel",
  "Schienbein (Tibia)": "Schienbein", "Wadenbein (Fibula)": "Wadenbein",
  "Verspannung": "verspannt", "Tonusminderung": "zu wenig Spannung", "Druckschmerz": "druckempfindlich", "Atrophie": "Muskelabbau",
  "Triggerpunkt": "schmerzhafter Knoten im Muskel", "Bewegungseinschränkung": "eingeschränkt beweglich", "Gelenkerguss / Schwellung": "geschwollen",
  "Instabilität": "instabil", "Krepitation (Knirschen im Gelenk)": "knirscht im Gelenk", "Sensibilitätsstörung": "veränderte Empfindlichkeit",
  "Läsion": "Störung / Beeinträchtigung", "Fehlhaltung": "Fehlhaltung des Rückens", "Steifigkeit / Schonhaltung": "Rücken wird geschont",
};
const lay = (t) => LAY[t] || t;
const regionOf = (id) => REGIONS.find((r) => r.id === id) || REGIONS[0];
const gradeOf = (v) => GRADE[Math.min(3, Math.max(1, v || 1)) - 1];
const layerLabel = (id) => (LAYERS.find((l) => l.id === id) || LAYERS[0]).label;
const groupOf = (f) => (WS.includes(f.structure) ? "Wirbelsäule" : layerLabel(f.layer));
const mirror = (x, side) => (side === "rechts" ? 100 - x : x);
const fmtDate = (d) => (d ? new Date(d + "T00:00:00").toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit", year: "numeric" }) : "");
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const emptyDraft = () => ({ id: null, assessed_on: today(), anamnese: "", palpation: "", bewegung: "", empfehlung: "", internal_notes: "", findings: [] });
const missingFields = (d) => FIELDS.filter((f) => !(d[f.key] || "").trim()).map((f) => f.label);

// Pins einer Seite; mehrere Befunde in derselben Region werden leicht versetzt
const pinsFor = (findings, side, layer) => {
  const counter = {};
  return findings
    .map((f, i) => ({ f, i }))
    .filter(({ f }) => f.side === side && (!layer || f.layer === layer))
    .map(({ f, i }) => {
      const r = regionOf(f.region);
      const k = counter[f.region] || 0;
      counter[f.region] = k + 1;
      const g = gradeOf(f.severity);
      return { key: i, num: i + 1, left: mirror(r.x, side) + k * 5, top: r.y - k * 5, bg: g.bg, fg: g.fg };
    });
};

// Verlauf: jede Stelle (Struktur + Seite) ueber alle Termine
const buildVerlauf = (sessions) => {
  const keys = [];
  sessions.forEach((s) => s.findings.forEach((f) => { const k = f.structure + "|" + f.side; if (!keys.includes(k)) keys.push(k); }));
  return keys.map((k) => {
    const [structure, side] = k.split("|");
    const ranks = sessions.map((s) => s.findings.filter((f) => f.structure === structure && f.side === side).reduce((m, f) => Math.max(m, f.severity), 0));
    const firstIdx = ranks.findIndex((r) => r > 0);
    const first = ranks[firstIdx], last = ranks[ranks.length - 1];
    let trend = "gleich";
    if (firstIdx === ranks.length - 1 && ranks.length > 1) trend = "neu";
    else if (ranks.length === 1) trend = "erster Befund";
    else if (last === 0) trend = "ohne Befund";
    else if (last < first) trend = "besser";
    else if (last > first) trend = "schlechter";
    return { structure, side, ranks, trend };
  });
};
const TREND_STYLE = (DARK) => ({
  "gleich": { bg: "#E6F6F6", fg: DARK }, "erster Befund": { bg: "#E6F6F6", fg: DARK }, "neu": { bg: "#F7D9A8", fg: "#5A3A0A" },
  "ohne Befund": { bg: DARK, fg: "#FFFFFF" }, "besser": { bg: DARK, fg: "#FFFFFF" }, "schlechter": { bg: "#A8401A", fg: "#FFFFFF" },
});

const Befundung = ({ patient, practice, colors, Icon, onClose, onReportModeChange, showToast }) => {
  const { DARK, LIGHT, BORDER, MUTED, BRAND } = colors;
  const font = "'DM Sans',sans-serif";
  const [assessments, setAssessments] = useState(null);
  const [draft, setDraft] = useState(null);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [tab, setTab] = useState("befund");
  const [layer, setLayer] = useState("muskeln");
  const [side, setSide] = useState("links");
  const [sheetRegion, setSheetRegion] = useState(null);
  const [form, setForm] = useState({ structure: null, finding_type: null, severity: null, note: "" });
  const [msg, setMsg] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(null);
  const [reportMode, setReportMode] = useState(patient.report_mode || "einfach");

  const [reloadKey, setReloadKey] = useState(0);
  const [loadError, setLoadError] = useState(false);
  const load = () => setReloadKey((k) => k + 1);
  useEffect(() => {
    let alive = true;
    supabase
      .from("assessments")
      .select("*, assessment_findings(*)")
      .eq("patient_id", patient.id)
      .order("assessed_on", { ascending: false })
      .order("created_at", { ascending: false })
      .then(({ data, error }) => {
        if (!alive) return;
        setLoadError(!!error);
        setAssessments((data || []).map((a) => ({ ...a, findings: (a.assessment_findings || []).sort((x, y) => new Date(x.created_at) - new Date(y.created_at)) })));
      });
    return () => { alive = false; };
  }, [patient.id, reloadKey]);
  const Ic = Icon;

  const update = (patch) => { setDraft((d) => ({ ...d, ...patch })); setDirty(true); };
  const openDraft = (a) => { setDraft(a ? { ...a, findings: a.findings.map((f) => ({ ...f })) } : emptyDraft()); setDirty(!a); setTab("befund"); setMsg(""); };
  const closeDraft = () => {
    if (dirty && !window.confirm("Ungespeicherte Änderungen verwerfen?")) return;
    setDraft(null); setDirty(false); setSheetRegion(null);
  };

  const save = async () => {
    if (!draft || saving) return;
    setSaving(true);
    const row = {
      practice_id: practice.id, patient_id: patient.id, assessed_on: draft.assessed_on || today(),
      anamnese: draft.anamnese, palpation: draft.palpation, bewegung: draft.bewegung, empfehlung: draft.empfehlung,
      internal_notes: draft.internal_notes, updated_at: new Date().toISOString(),
    };
    let id = draft.id;
    if (id) {
      const { error } = await supabase.from("assessments").update(row).eq("id", id);
      if (error) { setSaving(false); showToast("error", "Speichern fehlgeschlagen."); return; }
    } else {
      const { data, error } = await supabase.from("assessments").insert(row).select("id").single();
      if (error || !data) { setSaving(false); showToast("error", "Speichern fehlgeschlagen."); return; }
      id = data.id;
    }
    // Einzelbefunde komplett ersetzen (einfach und robust bei wenigen Zeilen pro Termin)
    const { error: delErr } = await supabase.from("assessment_findings").delete().eq("assessment_id", id);
    if (delErr) { setSaving(false); showToast("error", "Befunde konnten nicht gespeichert werden."); return; }
    if (draft.findings.length) {
      const rows = draft.findings.map((f) => ({ assessment_id: id, layer: f.layer, side: f.side, region: f.region, structure: f.structure, finding_type: f.finding_type, severity: f.severity, note: f.note || "" }));
      const { error: insErr } = await supabase.from("assessment_findings").insert(rows);
      if (insErr) { setSaving(false); showToast("error", "Befunde konnten nicht gespeichert werden."); return; }
    }
    setDraft((d) => ({ ...d, id }));
    setDirty(false);
    setSaving(false);
    showToast("success", "Befund gespeichert.");
    load();
  };

  const removeAssessment = async (a) => {
    const { error } = await supabase.from("assessments").delete().eq("id", a.id);
    setConfirmDelete(null);
    if (error) { showToast("error", "Löschen fehlgeschlagen."); return; }
    showToast("success", "Befund gelöscht.");
    load();
  };

  const changeReportMode = async (mode) => {
    setReportMode(mode);
    const { error } = await supabase.from("patients").update({ report_mode: mode }).eq("id", patient.id);
    if (error) { showToast("error", "Einstellung konnte nicht gespeichert werden."); return; }
    onReportModeChange?.(mode);
  };

  // Termine fuer den Verlauf: alle gespeicherten bis zum Datum des aktuellen Befunds, aktueller Stand zuletzt
  const sessionsFor = (d) => {
    const others = (assessments || []).filter((a) => a.id !== d.id && a.assessed_on <= d.assessed_on).sort((a, b) => (a.assessed_on < b.assessed_on ? -1 : a.assessed_on > b.assessed_on ? 1 : 0));
    return others.map((a) => ({ label: fmtDate(a.assessed_on).slice(0, 6), findings: a.findings })).concat([{ label: d.id ? fmtDate(d.assessed_on).slice(0, 6) : "heute", findings: d.findings }]).slice(-6);
  };

  const blockers = (d) => {
    const miss = missingFields(d);
    return (miss.length ? ["unter Notizen ausfüllen: " + miss.join(", ")] : []).concat(d.findings.length ? [] : ["mindestens einen Befund am Hund setzen"]);
  };

  const printReport = () => {
    const b = blockers(draft);
    if (b.length) { setMsg("Noch nicht vollständig. Bitte " + b.join(" und ") + "."); return; }
    if (dirty) { setMsg("Bitte zuerst speichern, dann das PDF erstellen."); return; }
    const simple = reportMode === "einfach";
    const nm = (t) => (simple ? lay(t) : t);
    const origin = window.location.origin;
    const pinHtml = (sd) => pinsFor(draft.findings, sd, null).map((p) =>
      `<span class="pin" style="left:calc(${p.left}% - 9px);top:calc(${p.top}% - 9px);background:${p.bg};color:${p.fg}">${p.num}</span>`).join("");
    const fig = (sd, label) => `<div class="fig"><div class="fig-box"><img src="${origin}${IMG.fell}" style="${sd === "rechts" ? "transform:scaleX(-1);" : ""}"/>${pinHtml(sd)}</div><div class="fig-label">${label}</div></div>`;
    const rows = draft.findings.map((f, i) => {
      const g = gradeOf(f.severity);
      return `<tr><td>${i + 1}</td><td>${esc(f.side)}</td><td><b>${esc(nm(f.structure))}</b>${simple ? "" : `<div class="sub">${esc(groupOf(f))}</div>`}</td><td>${esc(nm(f.finding_type))}${f.note ? `<div class="sub">${esc(f.note)}</div>` : ""}</td><td><span class="grade" style="background:${g.bg};color:${g.fg}">${simple ? g.word : g.label}</span></td></tr>`;
    }).join("");
    const sessions = sessionsFor(draft);
    const verlauf = sessions.length > 1 ? `<div class="section-label">Verlauf</div><table class="tbl"><tr><th>Stelle</th>${sessions.map((s) => `<th class="c">${esc(s.label)}</th>`).join("")}<th class="c">Tendenz</th></tr>${buildVerlauf(sessions).map((r) => `<tr><td><b>${esc(nm(r.structure))}</b><div class="sub">${esc(r.side)}</div></td>${r.ranks.map((v) => { if (!v) return `<td class="c">–</td>`; const g = gradeOf(v); return `<td class="c"><span class="grade" style="background:${g.bg};color:${g.fg}">${simple ? g.word : g.label}</span></td>`; }).join("")}<td class="c">${esc(r.trend)}</td></tr>`).join("")}</table>` : "";
    const texts = FIELDS.map((f) => `<div class="txt"><div class="section-label">${f.label}</div><div class="txt-body">${esc(draft[f.key])}</div></div>`).join("");
    const logo = practice.logo_url ? `<img class="logo" src="${esc(practice.logo_url)}"/>` : "";
    const html = `<!DOCTYPE html><html lang="de"><head><meta charset="UTF-8"/><title>Befund ${esc(patient.name)} ${fmtDate(draft.assessed_on)}</title>
<link href="${origin}/fonts/fonts.css" rel="stylesheet"/>
<style>*{box-sizing:border-box;margin:0;padding:0;-webkit-print-color-adjust:exact;print-color-adjust:exact}body{font-family:"DM Sans",sans-serif;color:#102828;background:white;padding:24px 40px;font-size:12px}
.header{display:flex;justify-content:space-between;align-items:flex-end;gap:16px;padding-bottom:12px;margin-bottom:16px;border-bottom:1px solid #e0e0e0}.logo{height:48px;object-fit:contain;mix-blend-mode:multiply}
.title{font-family:"Playfair Display",serif;font-size:22px;font-weight:700;color:${DARK}}.meta{font-size:11px;color:#666;text-align:right;line-height:1.6}
.figs{display:grid;grid-template-columns:1fr 1fr;gap:16px;margin-bottom:16px}.fig-box{position:relative;width:100%;aspect-ratio:${IMG_RATIO}}.fig-box img{width:100%;height:100%;object-fit:contain;display:block}
.pin{position:absolute;width:18px;height:18px;border-radius:50%;border:1.5px solid white;display:flex;align-items:center;justify-content:center;font-size:9px;font-weight:700}.fig-label{text-align:center;font-size:10px;color:#666;margin-top:2px}
.section-label{font-size:9px;letter-spacing:2px;text-transform:uppercase;color:#888;margin:14px 0 6px;font-weight:700}.tbl{width:100%;border-collapse:collapse}.tbl th{text-align:left;font-size:9px;color:#888;font-weight:700;padding:4px 6px;border-bottom:1px solid #ddd}.tbl td{padding:6px;border-bottom:1px solid #eee;vertical-align:top}.c{text-align:center}
.sub{font-size:10px;color:#777;margin-top:1px}.grade{display:inline-block;padding:2px 8px;border-radius:20px;font-size:10px;font-weight:700}.txt{page-break-inside:avoid}.txt-body{font-size:12px;line-height:1.55;white-space:pre-line}
.footer{margin-top:22px;padding-top:10px;border-top:1px solid #e0e0e0;font-size:9px;color:#aaa;text-align:center}@media print{body{padding:16px 24px}@page{margin:0.8cm}}</style></head><body>
<div class="header"><div>${logo}<div class="title">Befund für ${esc(patient.name)}</div></div><div class="meta">${esc(practice.practice_name || "")}<br/>Durchgeführt am ${fmtDate(draft.assessed_on)}${patient.owner ? `<br/>${esc(patient.owner)}` : ""}${patient.breed ? ` · ${esc(patient.breed)}` : ""}</div></div>
<div class="figs">${fig("links", "Linke Seite")}${fig("rechts", "Rechte Seite")}</div>
<div class="section-label">Befunde</div><table class="tbl"><tr><th>#</th><th>Seite</th><th>${simple ? "Stelle" : "Struktur"}</th><th>Befund</th><th>${simple ? "Stärke" : "Grad"}</th></tr>${rows}</table>
${verlauf}${texts}
<div class="footer">${esc(practice.practice_name || "")}${simple ? "" : " · Schweregrad: + leicht, ++ mittel, +++ stark"}</div>
</body></html>`;
    const w = window.open("about:blank", "_blank");
    if (!w) { setMsg("Das PDF-Fenster wurde blockiert. Bitte Pop-ups für die App erlauben."); return; }
    w.document.open(); w.document.write(html); w.document.close();
    let printed = false;
    const doPrint = () => { if (printed) return; printed = true; try { w.focus(); w.print(); } catch { /* Fenster geschlossen */ } };
    w.onload = doPrint; setTimeout(doPrint, 1500);
    setMsg("");
  };

  // ── kleine Bausteine ──
  const seg = (items, value, onPick) => (
    <div style={{ display: "flex", background: "white", border: `1px solid ${BORDER}`, borderRadius: 999, padding: 3 }}>
      {items.map((it) => (
        <button key={it.id} className="btn" onClick={() => onPick(it.id)} style={{ minHeight: 36, padding: "0 12px", borderRadius: 999, fontFamily: font, fontSize: 13, fontWeight: 700, background: value === it.id ? DARK : "transparent", color: value === it.id ? "white" : DARK }}>{it.label}</button>
      ))}
    </div>
  );
  const chip = (key, on, onClick, children, onBg, onFg) => (
    <button key={key} className="btn" onClick={onClick} style={{ minHeight: 40, padding: "0 12px", borderRadius: 10, border: `1.5px solid ${on ? (onBg || DARK) : BORDER}`, background: on ? (onBg || DARK) : "white", color: on ? (onFg || "white") : DARK, fontFamily: font, fontSize: 13, fontWeight: 600 }}>{children}</button>
  );
  const label = (children) => <div style={{ fontFamily: font, fontSize: 11, fontWeight: 700, letterSpacing: ".06em", textTransform: "uppercase", color: MUTED }}>{children}</div>;
  const gradeTag = (v, word) => { const g = gradeOf(v); return <span style={{ flexShrink: 0, fontFamily: font, fontSize: 12, fontWeight: 700, padding: "3px 9px", borderRadius: 999, background: g.bg, color: g.fg }}>{word ? g.word : g.label}</span>; };
  const figure = (findings, sideV, layerV, interactive) => (
    <div style={{ position: "relative", width: "100%", aspectRatio: IMG_RATIO, background: "white", borderRadius: 14, overflow: "hidden" }}>
      <img src={IMG[layerV]} alt="" style={{ width: "100%", height: "100%", objectFit: "contain", display: "block", transform: sideV === "rechts" ? "scaleX(-1)" : "none" }} />
      {interactive && REGIONS.map((r) => (
        <button key={r.id} aria-label={r.name} title={r.name} onClick={() => { setSheetRegion(r.id); setForm({ structure: null, finding_type: null, severity: null, note: "" }); }}
          style={{ position: "absolute", left: `calc(${mirror(r.x, sideV)}% - 22px)`, top: `calc(${r.y}% - 22px)`, width: 44, height: 44, padding: 0, border: "none", background: "transparent", cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center" }}>
          <span style={{ width: 14, height: 14, borderRadius: "50%", border: `2px solid ${DARK}`, background: "rgba(255,255,255,.75)", boxSizing: "border-box" }} />
        </button>
      ))}
      {pinsFor(findings, sideV, interactive ? layerV : null).map((p) => (
        <span key={p.key} style={{ position: "absolute", left: `calc(${p.left}% - 12px)`, top: `calc(${p.top}% - 12px)`, width: 24, height: 24, borderRadius: "50%", border: "2px solid white", boxShadow: "0 1px 4px rgba(0,0,0,.3)", display: "flex", alignItems: "center", justifyContent: "center", fontFamily: font, fontSize: 11, fontWeight: 700, pointerEvents: "none", background: p.bg, color: p.fg }}>{p.num}</span>
      ))}
    </div>
  );
  const verlauf = (sessions, simple) => {
    const rows = buildVerlauf(sessions);
    const ts = TREND_STYLE(DARK);
    if (!rows.length) return <div style={{ fontFamily: font, fontSize: 13, color: MUTED }}>Noch keine Befunde.</div>;
    const cols = `minmax(0,1fr) repeat(${sessions.length}, 40px) 82px`;
    return (
      <div style={{ display: "flex", flexDirection: "column" }}>
        <div style={{ display: "grid", gridTemplateColumns: cols, gap: 4, alignItems: "end", paddingBottom: 6, borderBottom: `1px solid ${LIGHT}` }}>
          <span style={{ fontFamily: font, fontSize: 11, fontWeight: 700, color: MUTED }}>Stelle</span>
          {sessions.map((s, i) => <span key={i} style={{ fontFamily: font, fontSize: 10, fontWeight: 700, color: MUTED, textAlign: "center" }}>{s.label}</span>)}
          <span style={{ fontFamily: font, fontSize: 11, fontWeight: 700, color: MUTED, textAlign: "right" }}>Tendenz</span>
        </div>
        {rows.map((r) => (
          <div key={r.structure + r.side} style={{ display: "grid", gridTemplateColumns: cols, gap: 4, alignItems: "center", padding: "8px 0", borderBottom: `1px solid ${LIGHT}` }}>
            <div style={{ minWidth: 0 }}>
              <div style={{ fontFamily: font, fontSize: 13, fontWeight: 700, color: "#102828" }}>{simple ? lay(r.structure) : r.structure}</div>
              <div style={{ fontFamily: font, fontSize: 11, color: MUTED }}>{r.side}</div>
            </div>
            {r.ranks.map((v, i) => {
              if (!v) return <span key={i} style={{ justifySelf: "center", width: 34, height: 24, borderRadius: 999, border: `1.5px dashed ${BORDER}`, display: "flex", alignItems: "center", justifyContent: "center", fontFamily: font, fontSize: 11, color: MUTED }}>–</span>;
              const g = gradeOf(v);
              return <span key={i} style={{ justifySelf: "center", width: 34, height: 24, borderRadius: 999, background: g.bg, color: g.fg, display: "flex", alignItems: "center", justifyContent: "center", fontFamily: font, fontSize: 11, fontWeight: 700 }}>{g.label}</span>;
            })}
            <span style={{ justifySelf: "end", fontFamily: font, fontSize: 11, fontWeight: 700, padding: "3px 8px", borderRadius: 999, background: ts[r.trend].bg, color: ts[r.trend].fg }}>{r.trend}</span>
          </div>
        ))}
        <div style={{ display: "flex", gap: 12, flexWrap: "wrap", paddingTop: 8, fontFamily: font, fontSize: 11, color: MUTED }}>
          <span>+ leicht</span><span>++ mittel</span><span>+++ stark</span><span>– kein Befund</span>
        </div>
      </div>
    );
  };

  // ── Übersicht der Termine ──
  if (!draft) {
    return (
      <div style={{ padding: "16px 14px" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 14 }}>
          <button className="iBtn" aria-label="Zurück" onClick={onClose} style={{ background: LIGHT }}><Ic name="close" size={14} color={MUTED} /></button>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontFamily: "'Playfair Display',serif", fontSize: 18, fontWeight: 700, color: DARK }}>Befundung · {patient.name}</div>
            <div style={{ fontFamily: font, fontSize: 12, color: MUTED }}>{[patient.breed, patient.owner].filter(Boolean).join(" · ")}</div>
          </div>
        </div>
        <button className="btn" onClick={() => openDraft(null)} style={{ width: "100%", background: BRAND, color: "#102828", borderRadius: 12, padding: "12px 14px", fontFamily: font, fontSize: 14, fontWeight: 700, display: "flex", alignItems: "center", justifyContent: "center", gap: 6, marginBottom: 14 }}>
          <Ic name="plus" size={15} color="#102828" /> Neuer Befund
        </button>
        {loadError && <div className="card" style={{ padding: 14, marginBottom: 10, color: "#A8401A", fontFamily: font, fontSize: 14 }}>Befunde konnten nicht geladen werden. Bitte später erneut versuchen.</div>}
        {assessments === null && <div className="card" style={{ padding: 20, textAlign: "center", color: MUTED, fontFamily: font, fontSize: 14 }}>Lädt...</div>}
        {assessments && assessments.length === 0 && <div className="card" style={{ padding: 20, textAlign: "center", color: MUTED, fontFamily: font, fontSize: 14 }}>Noch keine Befunde für {patient.name}.</div>}
        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          {(assessments || []).map((a) => {
            const miss = missingFields(a);
            return (
              <div key={a.id} className="card" style={{ padding: "12px 14px", display: "flex", alignItems: "center", gap: 10 }}>
                <button className="btn" onClick={() => openDraft(a)} style={{ flex: 1, minWidth: 0, textAlign: "left", display: "flex", flexDirection: "column", gap: 3 }}>
                  <span style={{ fontFamily: font, fontSize: 15, fontWeight: 700, color: "#102828" }}>Befund vom {fmtDate(a.assessed_on)}</span>
                  <span style={{ fontFamily: font, fontSize: 12, color: MUTED }}>{a.findings.length} {a.findings.length === 1 ? "Befund" : "Befunde"}{miss.length ? ` · unvollständig (${miss.join(", ")})` : ""}</span>
                </button>
                <button className="iBtn" aria-label="Befund löschen" onClick={() => setConfirmDelete(a)} style={{ background: "#FFE8E8" }}><Ic name="trash" size={13} color="#C0392B" /></button>
              </div>
            );
          })}
        </div>
        {confirmDelete && (
          <div style={{ position: "fixed", inset: 0, background: "rgba(16,40,40,.45)", zIndex: 1000, display: "flex", alignItems: "center", justifyContent: "center", padding: 20 }}>
            <div className="card" style={{ padding: 20, maxWidth: 360, width: "100%" }}>
              <div style={{ fontFamily: "'Playfair Display',serif", fontSize: 17, fontWeight: 700, color: DARK, marginBottom: 8 }}>Befund löschen?</div>
              <div style={{ fontFamily: font, fontSize: 14, color: "#102828", marginBottom: 16 }}>Der Befund vom {fmtDate(confirmDelete.assessed_on)} wird mit allen Einträgen gelöscht. Das lässt sich nicht rückgängig machen.</div>
              <div style={{ display: "flex", gap: 8 }}>
                <button className="btn" onClick={() => setConfirmDelete(null)} style={{ flex: 1, minHeight: 44, borderRadius: 10, border: `1.5px solid ${DARK}`, color: DARK, fontFamily: font, fontWeight: 700 }}>Abbrechen</button>
                <button className="btn" onClick={() => removeAssessment(confirmDelete)} style={{ flex: 1, minHeight: 44, borderRadius: 10, background: "#C0392B", color: "white", fontFamily: font, fontWeight: 700 }}>Löschen</button>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  // ── Bearbeiten eines Befunds ──
  const region = sheetRegion ? regionOf(sheetRegion) : null;
  const isWS = layer === "skelett" && WS.includes(form.structure);
  const arten = ARTEN[isWS ? "wirbelsaeule" : layer];
  const canAdd = !!(form.structure && form.finding_type && form.severity);
  const sessions = sessionsFor(draft);
  const simple = reportMode === "einfach";

  return (
    <div style={{ paddingBottom: 90 }}>
      <div style={{ padding: "14px 14px 10px", display: "flex", alignItems: "center", gap: 10, background: "white", borderBottom: `1px solid ${LIGHT}` }}>
        <button className="iBtn" aria-label="Zurück zur Übersicht" onClick={closeDraft} style={{ background: LIGHT }}><Ic name="close" size={14} color={MUTED} /></button>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontFamily: "'Playfair Display',serif", fontSize: 17, fontWeight: 700, color: DARK }}>{patient.name}</div>
          <label style={{ fontFamily: font, fontSize: 12, color: MUTED, display: "flex", alignItems: "center", gap: 6 }}>
            Befund vom
            <input type="date" value={draft.assessed_on} onChange={(e) => update({ assessed_on: e.target.value || today() })} style={{ fontFamily: font, fontSize: 12, color: DARK, border: `1px solid ${BORDER}`, borderRadius: 6, padding: "2px 4px" }} />
          </label>
        </div>
        <button className="btn" onClick={save} disabled={saving} style={{ background: dirty ? DARK : LIGHT, color: dirty ? "white" : DARK, borderRadius: 10, padding: "9px 14px", fontFamily: font, fontSize: 13, fontWeight: 700 }}>{saving ? "Speichert..." : dirty ? "Speichern" : "Gespeichert"}</button>
      </div>

      <div style={{ display: "flex", background: "white", borderBottom: `2px solid ${LIGHT}` }}>
        {[["befund", "Befund"], ["notizen", "Notizen"], ["verlauf", "Verlauf"], ["bericht", "Bericht"]].map(([id, lb]) => (
          <button key={id} className="btn" onClick={() => { setTab(id); setMsg(""); }} style={{ flex: 1, padding: "12px 4px", fontFamily: font, fontSize: 13, fontWeight: 700, color: tab === id ? DARK : MUTED, borderBottom: tab === id ? `2px solid ${DARK}` : "2px solid transparent", marginBottom: -2 }}>{lb}</button>
        ))}
      </div>

      <div style={{ padding: "14px", display: "flex", flexDirection: "column", gap: 14 }}>
        {tab === "befund" && (<>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", justifyContent: "space-between" }}>
            {seg(LAYERS, layer, setLayer)}
            {seg(SIDES, side, setSide)}
          </div>
          <div style={{ position: "relative", border: `1px solid ${BORDER}`, borderRadius: 14 }}>
            {figure(draft.findings, side, layer, true)}
            <span style={{ position: "absolute", right: 8, top: 8, fontFamily: font, fontSize: 11, fontWeight: 700, color: "white", background: DARK, padding: "3px 9px", borderRadius: 999 }}>{draft.findings.length} {draft.findings.length === 1 ? "Befund" : "Befunde"}</span>
          </div>
          <div style={{ fontFamily: font, fontSize: 12, color: MUTED }}>Tippe auf einen Ring, um an dieser Stelle einen Befund anzulegen. Skelett: Ellenberger/Baum 1889, Muskeln vereinfacht dargestellt.</div>
          {label("Alle Befunde")}
          {draft.findings.length === 0 && <div style={{ fontFamily: font, fontSize: 13, color: MUTED }}>Noch keine Befunde.</div>}
          {draft.findings.map((f, i) => (
            <div key={i} className="card" style={{ padding: "10px 10px 10px 12px", display: "flex", gap: 10, alignItems: "flex-start" }}>
              <span style={{ flexShrink: 0, width: 24, height: 24, borderRadius: "50%", display: "flex", alignItems: "center", justifyContent: "center", fontFamily: font, fontSize: 11, fontWeight: 700, background: gradeOf(f.severity).bg, color: gradeOf(f.severity).fg }}>{i + 1}</span>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontFamily: font, fontSize: 14, fontWeight: 700, color: "#102828" }}>{f.structure}</div>
                <div style={{ fontFamily: font, fontSize: 12, color: MUTED }}>{f.finding_type} · {f.side} · {groupOf(f)}</div>
                {f.note && <div style={{ fontFamily: font, fontSize: 12, color: "#102828", marginTop: 2 }}>{f.note}</div>}
              </div>
              {gradeTag(f.severity)}
              <button className="iBtn" aria-label="Befund entfernen" onClick={() => update({ findings: draft.findings.filter((_, j) => j !== i) })} style={{ background: "transparent" }}><Ic name="close" size={13} color={MUTED} /></button>
            </div>
          ))}
        </>)}

        {tab === "notizen" && (<>
          {FIELDS.map((f) => {
            const missing = !(draft[f.key] || "").trim();
            return (
              <label key={f.key} style={{ display: "flex", flexDirection: "column", gap: 6, fontFamily: font, fontSize: 14, fontWeight: 700, color: "#102828" }}>
                <span style={{ display: "flex", justifyContent: "space-between", gap: 8 }}><span>{f.label}</span><span style={{ fontSize: 11, color: missing ? "#A8401A" : MUTED }}>Pflichtfeld</span></span>
                <textarea rows={3} value={draft[f.key]} placeholder={f.ph} onChange={(e) => update({ [f.key]: e.target.value })} style={{ fontFamily: font, fontSize: 15, fontWeight: 400, color: "#102828", border: `1.5px solid ${missing ? "#A8401A" : BORDER}`, borderRadius: 12, padding: "10px 12px", resize: "vertical", background: "white" }} />
                {missing && <span style={{ fontSize: 12, fontWeight: 500, color: "#A8401A" }}>Pflichtfeld, bitte ausfüllen</span>}
              </label>
            );
          })}
          <label style={{ display: "flex", flexDirection: "column", gap: 6, fontFamily: font, fontSize: 14, fontWeight: 700, color: "#102828", background: LIGHT, borderRadius: 14, padding: 12 }}>
            <span style={{ display: "flex", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}><span>Interne Notizen</span><span style={{ fontSize: 11, color: DARK }}>Nicht im Bericht</span></span>
            <textarea rows={3} value={draft.internal_notes} placeholder="Nur für dich, z. B. Verhalten, Abrechnung, Rücksprache Tierarzt" onChange={(e) => update({ internal_notes: e.target.value })} style={{ fontFamily: font, fontSize: 15, fontWeight: 400, color: "#102828", border: `1.5px solid ${BORDER}`, borderRadius: 12, padding: "10px 12px", resize: "vertical", background: "white" }} />
          </label>
        </>)}

        {tab === "verlauf" && (<>
          <div style={{ fontFamily: font, fontSize: 12, color: MUTED }}>Jede befundete Stelle über die letzten Termine bis zu diesem Befund.{dirty ? " Ungespeicherte Änderungen sind schon enthalten." : ""}</div>
          <div className="card" style={{ padding: 12 }}>{verlauf(sessions, false)}</div>
        </>)}

        {tab === "bericht" && (<>
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            {label(`Fassung für ${patient.name}s Besitzer`)}
            <div style={{ alignSelf: "flex-start" }}>{seg([{ id: "einfach", label: "Vereinfacht" }, { id: "fach", label: "Fachlich" }], reportMode, changeReportMode)}</div>
            <div style={{ fontFamily: font, fontSize: 12, color: MUTED }}>Wird beim Patienten gespeichert. Die Besitzer sehen den Befund in der App noch nicht, nur über das PDF.</div>
          </div>
          <div className="card" style={{ padding: 14, display: "flex", flexDirection: "column", gap: 12 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 8 }}>
              <div style={{ fontFamily: "'Playfair Display',serif", fontSize: 18, fontWeight: 700, color: DARK }}>Befund für {patient.name}</div>
              <div style={{ fontFamily: font, fontSize: 12, color: MUTED }}>{fmtDate(draft.assessed_on)}</div>
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0,1fr))", gap: 8 }}>
              {SIDES.map((s) => (
                <div key={s.id}>
                  {figure(draft.findings, s.id, "fell", false)}
                  <div style={{ fontFamily: font, fontSize: 11, color: MUTED, textAlign: "center" }}>{s.id === "links" ? "Linke Seite" : "Rechte Seite"}</div>
                </div>
              ))}
            </div>
            {label("Befunde")}
            {draft.findings.map((f, i) => (
              <div key={i} style={{ display: "flex", gap: 8, alignItems: "center", paddingBottom: 6, borderBottom: `1px solid ${LIGHT}` }}>
                <span style={{ width: 18, fontFamily: font, fontSize: 12, fontWeight: 700 }}>{i + 1}</span>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontFamily: font, fontSize: 13, fontWeight: 700, color: "#102828" }}>{simple ? lay(f.structure) : f.structure}</div>
                  <div style={{ fontFamily: font, fontSize: 11, color: MUTED }}>{simple ? `${lay(f.finding_type)} · ${f.side}` : `${f.finding_type} · ${f.side} · ${groupOf(f)}`}</div>
                </div>
                {gradeTag(f.severity, simple)}
              </div>
            ))}
            {sessions.length > 1 && (<>{label("Verlauf")}{verlauf(sessions, simple)}</>)}
            {FIELDS.filter((f) => (draft[f.key] || "").trim()).map((f) => (
              <div key={f.key}>{label(`${f.label}`)}<div style={{ fontFamily: font, fontSize: 13, color: "#102828", whiteSpace: "pre-line", marginTop: 2 }}>{draft[f.key]}</div></div>
            ))}
          </div>
          <button className="btn" onClick={printReport} style={{ minHeight: 48, borderRadius: 12, background: DARK, color: "white", fontFamily: font, fontSize: 15, fontWeight: 700 }}>PDF erstellen</button>
          {msg && <div style={{ fontFamily: font, fontSize: 13, color: DARK, background: LIGHT, borderRadius: 10, padding: "10px 12px" }}>{msg}</div>}
        </>)}
      </div>

      {region && (
        <div style={{ position: "fixed", inset: 0, background: "rgba(16,40,40,.45)", zIndex: 1000, display: "flex", flexDirection: "column", justifyContent: "flex-end" }} onClick={(e) => { if (e.target === e.currentTarget) setSheetRegion(null); }}>
          <div style={{ background: "white", borderRadius: "20px 20px 0 0", padding: "18px 16px 24px", maxHeight: "85vh", overflowY: "auto", display: "flex", flexDirection: "column", gap: 14, maxWidth: 480, width: "100%", margin: "0 auto", boxSizing: "border-box" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 8 }}>
              <div style={{ fontFamily: "'Playfair Display',serif", fontSize: 18, fontWeight: 700, color: DARK }}>{region.name}</div>
              <span style={{ fontFamily: font, fontSize: 12, color: MUTED }}>{side} · {layerLabel(layer)}</span>
            </div>
            {label("Struktur")}
            <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
              {region[layer].map((n) => chip(n, form.structure === n, () => setForm({ ...form, structure: n, finding_type: null }), n))}
            </div>
            {label(`Befund${isWS ? " (Wirbelsäule)" : ""}`)}
            <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
              {arten.map((n) => chip(n, form.finding_type === n, () => setForm({ ...form, finding_type: n }), n))}
            </div>
            {label("Schweregrad")}
            <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0,1fr))", gap: 8 }}>
              {GRADE.map((g) => chip(g.v, form.severity === g.v, () => setForm({ ...form, severity: g.v }), `${g.label} ${g.word}`, g.bg, g.fg))}
            </div>
            <label style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              {label("Notiz (optional)")}
              <textarea rows={2} value={form.note} placeholder="z. B. fester als die Gegenseite" onChange={(e) => setForm({ ...form, note: e.target.value })} style={{ fontFamily: font, fontSize: 15, color: "#102828", border: `1px solid ${BORDER}`, borderRadius: 12, padding: "10px 12px", resize: "vertical" }} />
            </label>
            <div style={{ display: "flex", gap: 8 }}>
              <button className="btn" onClick={() => setSheetRegion(null)} style={{ flex: 1, minHeight: 48, borderRadius: 12, border: `1.5px solid ${DARK}`, color: DARK, fontFamily: font, fontSize: 15, fontWeight: 700 }}>Abbrechen</button>
              <button className="btn" disabled={!canAdd} onClick={() => {
                if (!canAdd) return;
                update({ findings: [...draft.findings, { layer, side, region: region.id, structure: form.structure, finding_type: form.finding_type, severity: form.severity, note: form.note.trim() }] });
                setSheetRegion(null);
              }} style={{ flex: 1, minHeight: 48, borderRadius: 12, background: canAdd ? DARK : "#C9DCDC", color: canAdd ? "white" : "#3D5A5A", fontFamily: font, fontSize: 15, fontWeight: 700 }}>Hinzufügen</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default Befundung;
