// Fehlerprotokoll (seit 110)
// Meldet Anzeigefehler sowie fehlgeschlagenes Laden und Speichern an die Tabelle app_errors
// (Supabase > Table Editor). Gesendet wird nur Technik: Praxis, Version, Bereich, Geraetetyp, Meldung.
// Keine Namen, Email-Adressen oder Nutzerkennungen, siehe cleanText.
// Das Protokoll darf die App nie stoeren, deshalb steckt jeder Schritt in try/catch. Es sendet am
// Supabase-Client vorbei, sonst wuerde ein Fehler beim Melden wieder als Fehler gemeldet.

const BASE = import.meta.env.VITE_SUPABASE_URL;
const KEY = import.meta.env.VITE_SUPABASE_ANON_KEY;
const OFF = !BASE || !KEY || import.meta.env.DEV;
const IS_TEST = /-projects\.vercel\.app$/.test(window.location.hostname); // Vorschau-Adressen von Vercel
const QUEUE_KEY = "app_error_queue"; // Meldungen ohne Netz warten hier bis zum naechsten Start
const QUEUE_MAX = 20;
const QUEUE_MS = 7 * 24 * 3600 * 1000;
const REPEAT_MS = 5 * 60 * 1000; // gleiche Meldung hoechstens alle 5 Minuten
const MAX_PER_LOAD = 20;

const context = { version: "", practice: "", role: "gast", area: "Start" };
const lastSent = new Map();
let count = 0;
let leaving = false; // Seite wird verlassen: abgebrochene Anfragen sind dann kein Fehler

export const setErrorContext = (patch) => { Object.assign(context, patch); };

// Werte in Anfuehrungszeichen koennen Eingaben enthalten. Nur Namen aus der Datenbankstruktur bleiben stehen.
const STRUCTURE = /(?:constraint|column|relation|table|function|policy|schema|type|index|operator|trigger)\s*$/i;
export function cleanText(value, max = 500) {
  const s = String(value ?? "")
    .replace(/eyJ[\w-]{8,}(?:\.[\w-]*)*/g, "[token]")
    .replace(/(https?:\/\/[^\s?#"')]+)[?#][^\s"')]*/g, "$1")
    .replace(/[^\s@"'<>()=,;:]+(?:@|%40)[^\s@"'<>()=,;:&]+\.[a-z]{2,}/gi, "[mail]")
    .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, "[id]");
  return s.replace(/"[^"]*"/g, (m, pos) => (STRUCTURE.test(s.slice(Math.max(0, pos - 20), pos)) ? m : '"[...]"')).slice(0, max);
}

// Kurzform statt der vollen Browserkennung, z. B. "iPhone iOS 18.6, Safari 18.6, installiert, 390x844"
function deviceText() {
  try {
    const ua = navigator.userAgent || "";
    const pick = (re) => ((ua.match(re) || [])[1] || "").replace(/_/g, ".");
    const os = /iPhone|iPod/.test(ua) ? "iPhone iOS " + pick(/OS (\d+(?:_\d+)*)/)
      : /iPad/.test(ua) ? "iPad iOS " + pick(/OS (\d+(?:_\d+)*)/)
      : /Macintosh/.test(ua) ? (navigator.maxTouchPoints > 1 ? "iPad" : "Mac")
      : /Android/.test(ua) ? "Android " + pick(/Android (\d+(?:\.\d+)*)/)
      : /Windows/.test(ua) ? "Windows" : /CrOS/.test(ua) ? "ChromeOS" : /Linux/.test(ua) ? "Linux" : "";
    const browser = [["Edge", /Edg(?:A|iOS)?\/(\d+)/], ["Samsung Internet", /SamsungBrowser\/(\d+)/], ["Firefox", /(?:Firefox|FxiOS)\/(\d+)/], ["Chrome", /(?:Chrome|CriOS)\/(\d+)/], ["Safari", /Version\/(\d+(?:\.\d+)?)/]].find(([, re]) => re.test(ua));
    const installed = navigator.standalone === true || window.matchMedia("(display-mode: standalone)").matches;
    return [os, browser && browser[0] + " " + pick(browser[1]), installed ? "installiert" : "Browser", window.innerWidth + "x" + window.innerHeight].filter(Boolean).join(", ");
  } catch { return ""; }
}

// ── Senden und Warteschlange ──
const readQueue = () => {
  try {
    const q = JSON.parse(localStorage.getItem(QUEUE_KEY) || "[]");
    return Array.isArray(q) ? q.filter((e) => e && typeof e === "object" && e.message) : [];
  } catch { return []; }
};
const writeQueue = (q) => {
  try {
    if (q.length) localStorage.setItem(QUEUE_KEY, JSON.stringify(q.slice(-QUEUE_MAX)));
    else localStorage.removeItem(QUEUE_KEY);
  } catch { /* Speicher gesperrt oder voll */ }
};

// true = angekommen oder endgueltig abgelehnt, false = spaeter noch einmal
async function post(entry) {
  if (OFF) return true;
  if (navigator.onLine === false) return false;
  try {
    const res = await fetch(BASE + "/rest/v1/rpc/log_app_error", {
      method: "POST", keepalive: true,
      headers: { apikey: KEY, Authorization: "Bearer " + KEY, "Content-Type": "application/json" },
      body: JSON.stringify({ p: entry }),
    });
    return res.status < 500;
  } catch { return false; }
}

let flushing = false;
async function flushQueue() {
  if (flushing) return;
  flushing = true;
  try {
    for (let q = readQueue(); q.length; q = readQueue()) {
      const { at, ...entry } = q[0];
      const fresh = Date.now() - new Date(at).getTime() < QUEUE_MS;
      if (fresh && !(await post({ ...entry, detail: `Nachgemeldet, aufgetreten ${at}\n${entry.detail || ""}`.slice(0, 2000) }))) break;
      writeQueue(readQueue().slice(1));
    }
  } catch { /* beim naechsten Start */ }
  flushing = false;
}

export async function reportError({ kind = "app", message, detail, key } = {}) {
  try {
    const msg = cleanText(message);
    if (!msg || leaving || count >= MAX_PER_LOAD) return;
    const k = key || kind + "|" + context.area + "|" + msg;
    if (Date.now() - (lastSent.get(k) || 0) < REPEAT_MS) return;
    lastSent.set(k, Date.now());
    count++;
    const entry = { ...context, version: context.version + (IS_TEST ? " test" : ""), kind, message: msg, detail: cleanText(detail, 1900), device: deviceText() };
    if (!(await post(entry))) writeQueue([...readQueue(), { ...entry, at: new Date().toISOString() }]);
  } catch { /* nie stoeren */ }
}

// ── Fehler aus dem Programm ──
const NETWORK = /Failed to fetch(?! dynamically)|Load failed|NetworkError|network connection was lost|appears to be offline/i;
const NOISE = /ResizeObserver loop|^Script error\.?$|AbortError|aborted/i;
const FOREIGN = /(?:chrome|moz|safari|safari-web|ms-browser)-extension:|webkit-masked-url:/;

// Kein Netz auf dem Geraet oder App im Hintergrund: erwartbar, gehoert nicht ins Protokoll
function reportNetwork(what) {
  if (navigator.onLine === false || document.visibilityState === "hidden") return;
  reportError({ kind: "netz", message: "Keine Antwort: " + what, key: "netz" });
}

export function reportException(kind, error, where = "") {
  try {
    const text = error?.message || (typeof error === "object" && error ? "Objekt mit den Feldern " + Object.keys(error).join(", ") : String(error));
    const msg = (where ? where + ": " : "") + (error?.name && error.name !== "Error" ? error.name + ": " : "") + text;
    if (NOISE.test(msg) || FOREIGN.test(error?.stack || "")) return;
    if (NETWORK.test(msg)) { reportNetwork(where || "unbekannt"); return; }
    reportError({ kind, message: msg, detail: error?.stack || "" });
  } catch { /* nie stoeren */ }
}

// Abgefangene Fehler beim Laden. Antworten des Servers hat loggedFetch schon gemeldet, es fehlen Zeitlimit und Programmfehler.
export function reportLoadError(error, where) {
  if (error?.message === "timeout") reportError({ kind: "laden", message: where + ": Zeitlimit ohne Antwort abgelaufen" });
  else if (error instanceof Error) reportException("skript", error, where);
}

// ── Anfragen an Supabase ──
const KINDS = { auth: "anmeldung", storage: "datei", functions: "funktion" };
function describe(input, init) {
  const url = new URL(typeof input === "string" ? input : input.url || String(input), window.location.href);
  const method = (init?.method || input?.method || "GET").toUpperCase();
  const [, api, , ...rest] = url.pathname.split("/");
  const name = api === "rest" ? rest.join("/") : api === "storage" ? "storage/" + (rest[1] || "") : api + "/" + rest.join("/") + (url.searchParams.get("grant_type") ? " " + url.searchParams.get("grant_type") : "");
  const headers = new Headers(init?.headers);
  return { api, method, name, kind: KINDS[api] || (method === "GET" ? "laden" : "speichern"), retry: Number(headers.get("X-Retry-Count")) || 0 };
}
// Antworten, die zum normalen Ablauf gehoeren: falsches Passwort, abgelehntes neues Passwort, Email schon vergeben
const isExpected = (r, status) => (r.name === "auth/token password" && status === 400)
  || (["auth/user", "auth/recover", "functions/create-user"].includes(r.name) && r.method !== "GET" && [400, 409, 422].includes(status))
  || (r.name === "auth/logout" && status < 500);
// supabase-js wiederholt Lesezugriffe bei Netzfehler, 503 und 520 bis zu dreimal, gemeldet wird nur der letzte Versuch
const willRetry = (r, status) => r.api === "rest" && r.method === "GET" && r.retry < 3 && [0, 503, 520].includes(status);

async function reportResponse(res, input, init) {
  try {
    const r = describe(input, init);
    if (isExpected(r, res.status) || willRetry(r, res.status)) return;
    let b = null;
    try { b = JSON.parse(await res.clone().text()); } catch { /* kein JSON */ }
    // Nie b.details: dort kann eine ganze Zeile aus der Datenbank stehen
    const why = [b?.code || b?.error_code, b?.message || b?.msg || b?.error_description || (typeof b?.error === "string" ? b.error : b?.error?.message), b?.hint].filter(Boolean).join(" ");
    reportError({ kind: r.kind, message: `${r.method} ${r.name} ${res.status}${why ? ": " + why : ""}` });
  } catch { /* nie stoeren */ }
}

// Ersetzt fetch im Supabase-Client: gibt Antworten und Fehler unveraendert weiter und protokolliert Fehlschlaege
export async function loggedFetch(input, init) {
  let res;
  try {
    res = await fetch(input, init);
  } catch (e) {
    try {
      const r = describe(input, init);
      if (e?.name !== "AbortError" && !willRetry(r, 0)) reportNetwork(r.method + " " + r.name);
    } catch { /* nie stoeren */ }
    throw e;
  }
  if (!res.ok) reportResponse(res, input, init);
  return res;
}

export function installErrorLog() {
  window.addEventListener("error", (e) => {
    if (FOREIGN.test(e.filename || "")) return;
    reportException("skript", e.error || { message: e.message, stack: `${e.filename || ""}:${e.lineno || 0}:${e.colno || 0}` });
  });
  window.addEventListener("unhandledrejection", (e) => reportException("skript", e.reason));
  window.addEventListener("pagehide", () => { leaving = true; });
  window.addEventListener("pageshow", () => { leaving = false; });
  window.addEventListener("online", flushQueue);
  setTimeout(flushQueue, 5000); // erst nach dem Start, das Laden der App hat Vorrang
}
