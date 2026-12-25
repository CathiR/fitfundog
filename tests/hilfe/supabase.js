// Nachbau von Supabase für die Tests
// Beantwortet alle Anfragen der App aus den erfundenen Daten im Arbeitsspeicher: Anmeldung, Tabellen, Datenbank-Funktionen,
// Edge Functions und Dateien. Es gibt keine Verbindung zur echten Datenbank, jeder Test hat seinen eigenen Nachbau.
// Nicht nachgebaut sind die genauen Zugriffsregeln (RLS), der Programmtext der Edge Functions, Push-Nachrichten und Mails.
import crypto from 'node:crypto';
import { SUPABASE_KEY } from './einstellungen.js';
import { baueDaten, PRAXEN, tagText, TESTZEIT } from './daten.js';
import { TABELLEN } from './tabellen.js';

const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-methods': '*', 'access-control-expose-headers': '*' };
const BILD_1X1 = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const JWT = /^[\w-]+\.[\w-]+\.[\w-]+$/;
const VIDEO = /\.(mp4|mov|webm)$/;
const warte = (ms) => new Promise((fertig) => setTimeout(fertig, ms));

// Mit dieser Meldung antwortet eine absichtliche Störung. Daran erkennt die Endkontrolle, welche Einträge im Fehlerprotokoll erwartet sind.
export const TESTFEHLER = 'Testfehler';

// Spalten mit festem Format, wie die Datenbank es prüft
const TAGE = ['birth_date', 'active_from', 'active_until', 'done_date', 'assessed_on'];
const GANZZAHLEN = ['pain_level', 'total_score', 'repeat_count', 'default_repeat_count', 'start_week', 'end_week', 'sort_order', 'severity', 'push_sent_count', 'icon_count'];
const LISTEN = ['categories', 'target_regions', 'instructions', 'key_points', 'key_points_en', 'key_points_es'];
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

class Ablehnung extends Error {
  constructor(status, code, meldung) { super(meldung); this.status = status; this.code = code; }
}

export class Nachbau {
  constructor({ jetzt = TESTZEIT, ...umfang } = {}) {
    this.versatz = jetzt.getTime() - Date.now(); // die Uhr des Servers geht genauso wie die der App
    Object.assign(this, baueDaten(this.uhr(), umfang)); // db und konten
    this.anfragen = []; // alles, was die App geschickt hat: { methode, pfad, suche, kopf, koerper, konto }
    this.protokoll = []; // Einträge im Fehlerprotokoll (Tabelle app_errors)
    this.erwartet = []; // Meldungen, die ein Test absichtlich auslöst
    this.stoerungen = [];
    this.gestoert = new Set(); // Arten von Störungen, die schon eingetreten sind
    this.verzoegerung = 0; // so viele Millisekunden braucht jede Antwort
    this.hoechstens = 1000; // Supabase liefert je Anfrage höchstens 1000 Zeilen
    this.bild = BILD_1X1;
    this.falscheSchluessel = [];
    this.unbekannt = [];
    this.offen = 0;
    this.letzteAntwort = Date.now();
  }

  // ── Für die Tests ──
  uhr() { return new Date((this.angehalten || Date.now()) + this.versatz); }
  haltUhrAn() { this.angehalten = Date.now(); }
  lassUhrWeiterlaufen() { this.versatz -= Date.now() - this.angehalten; this.angehalten = null; }
  praxis(name) { return this.db.practice_settings.find((p) => p.slug === name); }
  tier(name) { return this.db.patients.find((t) => t.name === name); }
  uebungenVon(name) { const { id } = this.tier(name); return this.db.exercises.filter((u) => u.patient_id === id); }
  // wer = "admin" oder "besitzer 4"
  konto(wer, praxis = 'fitfundog') {
    const email = wer === 'admin' ? PRAXEN[praxis].admin : wer.replace(/^besitzer /, PRAXEN[praxis].besitzer) + '@example.org';
    const konto = this.konten.find((k) => k.email === email);
    if (!konto) throw new Error('Kein Konto für: ' + wer);
    return konto;
  }
  // Wie oft wurde eine Tabelle, Funktion oder Datei angefragt?
  gezaehlt(methode, ende) { return this.anfragen.filter((a) => a.methode === methode && a.pfad.endsWith('/' + ende)).length; }
  // Jedes Laden der App fragt genau einmal alle Tiere ab
  geladen() { return this.gezaehlt('GET', 'patients'); }
  // Alles, was die App speichern wollte, ohne Anmeldung, Fehlerprotokoll und den Vermerk "Neuigkeiten gelesen"
  geschrieben() { return this.anfragen.filter((a) => a.methode !== 'GET' && !/\/(log_app_error|get_user_emails|token|news_seen)$/.test(a.pfad)).map((a) => `${a.methode} ${a.pfad}`); }
  hakenVon(name) { const ids = this.uebungenVon(name).map((u) => u.id); return this.db.exercise_logs.filter((l) => ids.includes(l.exercise_id)); }
  // Alle Übungen gelten ab sofort und bis auf Weiteres
  ohnePhasen() { for (const uebung of this.db.exercises) uebung.active_from = uebung.active_until = null; }
  // Der Mobilitäts-Check ist eingeschaltet und noch nie ausgefüllt
  checkupFaellig(name) {
    const tier = this.tier(name);
    tier.survey_type = 'mobility';
    this.db.outcome_surveys = this.db.outcome_surveys.filter((c) => c.patient_id !== tier.id);
  }
  // Das Gerät aus mitPush() in app.js bekommt Erinnerungen, um 18:30 Uhr
  meldePushAn(wer, praxis = 'fitfundog') {
    return this.fuegeEin('push_subscriptions', { user_id: this.konto(wer, praxis).id, practice_id: this.praxis(praxis).id, endpoint: 'https://push.example/1', p256dh: 'x', auth: 'x', reminder_time: '18:30:00' });
  }

  // Stört passende Anfragen, zum Beispiel stoere('GET', 'exercise_logs'). Rückgabe: Funktion, die die Störung wieder aufhebt.
  // mal = nur so oft, art = "fehler" (Server antwortet mit Fehler), "netz" (keine Verbindung) oder "verloren" (gespeichert, aber die Antwort kommt nicht an)
  stoere(methode, ende, { mal = Infinity, art = 'fehler', status = 500, antwort = { code: '57014', message: TESTFEHLER } } = {}) {
    const passt = ende instanceof RegExp ? (a) => ende.test(a.pfad + a.suche) : (a) => a.pfad.endsWith('/' + ende);
    const stoerung = { passt: (a) => (methode === '*' || a.methode === methode) && passt(a), uebrig: mal, art, status, antwort };
    this.stoerungen.push(stoerung);
    return () => { this.stoerungen = this.stoerungen.filter((s) => s !== stoerung); };
  }

  // ── Anfragen der App annehmen ──
  async bediene(route) {
    const anfrage = this.lies(route.request());
    if (anfrage.methode === 'OPTIONS') return route.fulfill({ status: 204, headers: { ...CORS, 'access-control-allow-headers': anfrage.kopf['access-control-request-headers'] || '*' } });
    this.anfragen.push(anfrage);
    this.offen++;
    try {
      const stoerung = this.stoerungen.find((s) => s.uebrig > 0 && s.passt(anfrage));
      if (stoerung) { stoerung.uebrig--; this.gestoert.add(stoerung.art); }
      const antwort = stoerung?.art === 'fehler' ? { status: stoerung.status, json: stoerung.antwort } : stoerung?.art === 'netz' ? null : this.antworte(anfrage);
      if (this.verzoegerung) await warte(this.verzoegerung);
      if (!antwort || stoerung?.art === 'verloren') await route.abort('failed');
      else if (antwort.bild) await route.fulfill({ status: 200, headers: { ...CORS, 'content-type': 'image/png' }, body: antwort.bild });
      else await route.fulfill({ status: antwort.status, headers: { ...CORS, 'content-type': 'application/json' }, body: antwort.json === undefined ? '' : JSON.stringify(antwort.json) });
    } catch (e) {
      if (!/closed|already handled/i.test(e.message)) throw e; // Seite wurde inzwischen verlassen
    } finally {
      this.offen--;
      this.letzteAntwort = Date.now();
    }
  }

  lies(anfrage) {
    const url = new URL(anfrage.url());
    const kopf = anfrage.headers();
    let koerper = null;
    try { koerper = anfrage.postDataJSON(); } catch { /* Datei oder leer */ }
    const zutritt = (kopf.authorization || '').replace(/^Bearer /, '');
    let angaben = null;
    if (JWT.test(zutritt)) try { angaben = JSON.parse(Buffer.from(zutritt.split('.')[1], 'base64url')); } catch { /* unlesbar */ }
    return { methode: anfrage.method(), pfad: url.pathname, suche: decodeURIComponent(url.search), werte: url.searchParams, kopf, koerper, zutritt, abgelaufen: angaben?.exp * 1000 < this.uhr().getTime(), konto: this.konten.find((k) => k.id === angaben?.sub) || null };
  }

  antworte(a) {
    try {
      // Videos lassen sich im Nachbau nicht laden. Ihr Platz ist trotzdem da, das prüfen besitzer.spec.js und praxis.spec.js
      if (a.pfad.startsWith('/storage/v1/object/public/') && a.methode === 'GET') return VIDEO.test(a.pfad) ? { status: 404, json: { message: 'Object not found' } } : { bild: this.bild };
      if (a.kopf.apikey !== SUPABASE_KEY || (a.zutritt && a.zutritt !== SUPABASE_KEY && !JWT.test(a.zutritt))) {
        this.falscheSchluessel.push(`${a.methode} ${a.pfad}`);
        return { status: 401, json: { message: 'Invalid API key' } };
      }
      if (a.abgelaufen) return { status: 401, json: { code: 'PGRST303', message: 'JWT expired' } };
      const [, dienst, , ...rest] = a.pfad.split('/');
      const antwort = dienst === 'auth' ? this.anmeldung(a, rest.join('/'))
        : dienst === 'functions' ? this.edgeFunction(a, rest[0])
        : dienst === 'storage' ? this.datei(a)
        : dienst === 'rest' && rest[0] === 'rpc' ? this.funktion(a, rest[1])
        : dienst === 'rest' && TABELLEN[rest[0]] ? this.tabelle(a, rest[0])
        : null;
      if (antwort) return antwort;
    } catch (e) {
      if (e instanceof Ablehnung) return { status: e.status, json: { code: e.code, message: e.message } };
      throw e;
    }
    this.unbekannt.push(`${a.methode} ${a.pfad}`);
    return { status: 404, json: { message: 'Dem Nachbau unbekannt: ' + a.pfad } };
  }

  // ── Anmeldung ──
  sitzung(konto, sekunden = 3600) {
    const teil = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
    const ablauf = Math.floor(this.uhr().getTime() / 1000) + sekunden;
    const { id, email, user_metadata } = konto;
    return {
      access_token: `${teil({ alg: 'HS256', typ: 'JWT' })}.${teil({ sub: id, role: 'authenticated', exp: ablauf })}.test`, token_type: 'bearer', expires_in: sekunden, expires_at: ablauf, refresh_token: 'neu-' + id,
      user: { id, email, user_metadata, app_metadata: {}, aud: 'authenticated', role: 'authenticated', created_at: '2026-01-01T00:00:00Z' },
    };
  }

  anmeldung(a, was) {
    if (was === 'token' && a.werte.get('grant_type') === 'password') {
      const konto = this.konten.find((k) => k.email === String(a.koerper?.email).toLowerCase() && k.passwort === a.koerper.password);
      return konto ? { status: 200, json: this.sitzung(konto) } : { status: 400, json: { code: 400, error_code: 'invalid_credentials', msg: 'Invalid login credentials' } };
    }
    if (was === 'token') {
      const konto = this.konten.find((k) => 'neu-' + k.id === a.koerper?.refresh_token);
      return konto ? { status: 200, json: this.sitzung(konto) } : { status: 400, json: { code: 400, error_code: 'refresh_token_not_found', msg: 'Invalid Refresh Token: Refresh Token Not Found' } };
    }
    if (was === 'user') {
      if (!a.konto) return { status: 401, json: { code: 401, error_code: 'no_authorization', msg: 'This endpoint requires a valid Bearer token' } };
      if (a.methode === 'PUT') {
        const { password, data } = a.koerper || {};
        if (password && password === a.konto.passwort) return { status: 422, json: { code: 422, error_code: 'same_password', msg: 'New password should be different from the old password.' } };
        if (password) a.konto.passwort = password;
        Object.assign(a.konto.user_metadata, data);
      }
      return { status: 200, json: this.sitzung(a.konto).user };
    }
    if (was === 'logout') return { status: 204 };
    if (was === 'recover') return { status: 200, json: {} };
    return null;
  }

  // ── Edge Functions, Antworten wie in supabase/functions ──
  edgeFunction(a, name) {
    const fehler = (status, error) => ({ status, json: { error } });
    const praxis = this.praxisVon(a.konto);
    if (name === 'create-user') {
      if (!praxis) return fehler(403, 'forbidden: caller is not a practice admin');
      const { email, password, must_change_password } = a.koerper || {};
      if (!email || !password) return fehler(400, 'email and password required');
      if (this.konten.some((k) => k.email === email.toLowerCase())) return fehler(400, 'A user with this email address has already been registered');
      const konto = { id: crypto.randomUUID(), email: email.toLowerCase(), passwort: password, user_metadata: { must_change_password: !!must_change_password } };
      this.konten.push(konto);
      this.db.user_invitations.push({ user_id: konto.id, practice_id: praxis.id, created_at: this.uhr().toISOString() });
      return { status: 200, json: { user_id: konto.id, error: null } };
    }
    if (name === 'delete-user') {
      const id = a.koerper?.user_id;
      if (!id) return fehler(400, 'user_id required');
      if (!a.konto || (a.konto.id !== id && !praxis)) return fehler(403, 'forbidden');
      this.db.patients.filter((t) => t.user_id === id).forEach((t) => { t.user_id = null; });
      this.konten = this.konten.filter((k) => k.id !== id);
      for (const t of ['user_invitations', 'push_subscriptions', 'news_seen']) this.db[t] = this.db[t].filter((z) => z.user_id !== id);
      return { status: 200, json: { error: null } };
    }
    if (name === 'send-news') {
      const beitrag = this.db.practice_news.find((n) => n.id === a.koerper?.news_id && n.practice_id === praxis?.id);
      if (!beitrag) return fehler(404, 'Beitrag nicht gefunden');
      beitrag.push_sent_count = this.db.push_subscriptions.filter((p) => p.news_enabled).length;
      return { status: 200, json: { sent: beitrag.push_sent_count } };
    }
    return null;
  }

  // ── Dateien ──
  datei(a) {
    if (!this.praxisVon(a.konto)) throw new Ablehnung(403, '42501', 'new row violates row-level security policy');
    return a.methode === 'DELETE' ? { status: 200, json: [] } : { status: 200, json: { Id: crypto.randomUUID(), Key: a.pfad.replace('/storage/v1/object/', '') } };
  }

  // ── Datenbank-Funktionen ──
  funktion(a, name) {
    const praxis = this.praxisVon(a.konto);
    if (name === 'log_app_error') { this.protokoll.push(a.koerper.p); return { status: 204 }; }
    if (name === 'get_user_emails') {
      const ids = new Set([...this.db.patients, ...this.db.user_invitations].filter((z) => z.practice_id === praxis?.id).map((z) => z.user_id));
      return { status: 200, json: this.konten.filter((k) => ids.has(k.id)).map(({ id, email }) => ({ id, email })) };
    }
    if (name === 'insert_patient_for_practice') {
      const werte = Object.fromEntries(Object.entries(a.koerper).map(([k, v]) => [k.replace(/^p_/, ''), v]));
      if (!praxis || werte.practice_id !== praxis.id) throw new Ablehnung(403, '42501', 'not allowed');
      return { status: 200, json: this.fuegeEin('patients', werte).id };
    }
    if (name === 'save_assessment') {
      const { p_assessment: neu, p_findings: einzeln = [] } = a.koerper;
      const tier = this.db.patients.find((t) => t.id === neu.patient_id);
      if (!praxis || neu.practice_id !== praxis.id || tier?.practice_id !== praxis.id) throw new Ablehnung(403, '42501', 'new row violates row-level security policy for table "assessments"');
      const jetzt = this.uhr().toISOString();
      einzeln.forEach((f) => this.pruefe('assessment_findings', { assessment_id: neu.id, note: '', created_at: jetzt, ...f }, ['assessment_id']));
      const alt = this.db.assessments.find((b) => b.id === neu.id);
      if (alt) { this.pruefe('assessments', { ...alt, ...neu }); Object.assign(alt, neu, { updated_at: jetzt }); } else this.fuegeEin('assessments', { updated_at: jetzt, assessed_on: tagText(this.uhr()), ...neu });
      this.db.assessment_findings = this.db.assessment_findings.filter((f) => f.assessment_id !== neu.id);
      einzeln.forEach((f) => this.fuegeEin('assessment_findings', { ...f, assessment_id: neu.id }));
      return { status: 200, json: neu.id };
    }
    return null;
  }

  // ── Tabellen ──
  tabelle(a, name) {
    const einzeln = (a.kopf.accept || '').includes('vnd.pgrst.object');
    const mitAntwort = a.methode === 'GET' || (a.kopf.prefer || '').includes('return=representation');
    const antwort = (zeilen, status = 200) => {
      if (!mitAntwort) return { status: a.methode === 'POST' ? 201 : 204 };
      const json = zeilen.map((z) => this.waehle(name, z, a.werte.get('select') || '*'));
      if (!einzeln) return { status, json };
      return json.length === 1 ? { status, json: json[0] } : { status: 406, json: { code: 'PGRST116', message: 'Cannot coerce the result to a single JSON object', details: `The result contains ${json.length} rows` } };
    };
    if (a.methode === 'GET') {
      const zeilen = this.sortiere(name, this.filtere(name, this.sichtbar(name, a.konto), a.werte), a.werte.get('order'));
      return antwort(zeilen.slice(0, Math.min(Number(a.werte.get('limit')) || Infinity, this.hoechstens)));
    }
    if (a.methode === 'POST') {
      const zusammen = (a.kopf.prefer || '').includes('resolution=merge-duplicates') && (a.werte.get('on_conflict') || Object.values(TABELLEN[name].eindeutig)[0]?.join(',') || 'id').split(',');
      return antwort([a.koerper].flat().map((zeile) => {
        if (!this.darfAnlegen(name, zeile, a.konto)) throw new Ablehnung(a.konto ? 403 : 401, '42501', `new row violates row-level security policy for table "${name}"`);
        const alt = zusammen && this.db[name].find((z) => zusammen.every((s) => z[s] === zeile[s]));
        if (!alt) return this.fuegeEin(name, zeile);
        this.pruefe(name, { ...alt, ...zeile }, [], alt);
        return Object.assign(alt, zeile);
      }), 201);
    }
    const bedingungen = [...a.werte.keys()].filter((k) => !['select', 'order', 'limit', 'columns'].includes(k));
    if (!bedingungen.length) throw new Ablehnung(400, '21000', `${a.methode === 'PATCH' ? 'UPDATE' : 'DELETE'} requires a WHERE clause`);
    const zeilen = this.filtere(name, this.sichtbar(name, a.konto), a.werte);
    if (a.methode === 'PATCH') {
      zeilen.forEach((z) => this.pruefe(name, { ...z, ...a.koerper }, [], z));
      return antwort(zeilen.map((z) => Object.assign(z, a.koerper)));
    }
    if (a.methode === 'DELETE') { this.loesche(name, zeilen); return antwort(zeilen); }
    return null;
  }

  praxisVon(konto) { return konto ? this.db.practice_settings.find((p) => p.admin_user_id === konto.id) || null : null; }

  // Welche Zeilen ein Konto sieht, vereinfacht: die Praxis ihre eigenen, Besitzer nur alles zu ihren Tieren
  sichtbar(name, konto) {
    const zeilen = this.db[name];
    if (['practice_settings', 'practice_icons'].includes(name)) return zeilen;
    if (!konto) return [];
    const praxis = this.praxisVon(konto);
    const tiere = this.db.patients.filter((t) => (praxis ? t.practice_id === praxis.id : t.user_id === konto.id));
    const praxisId = praxis?.id ?? tiere[0]?.practice_id;
    const tierIds = new Set(tiere.map((t) => t.id));
    switch (name) {
      case 'patients': return tiere;
      case 'exercises': case 'exercise_feedback': case 'outcome_surveys': case 'patient_education': return zeilen.filter((z) => tierIds.has(z.patient_id));
      case 'exercise_logs': { const uebungen = new Set(this.db.exercises.filter((u) => tierIds.has(u.patient_id)).map((u) => u.id)); return zeilen.filter((z) => uebungen.has(z.exercise_id)); }
      case 'education_sheets': return zeilen.filter((z) => z.is_global || z.practice_id === praxisId);
      case 'practice_news': return zeilen.filter((z) => z.practice_id === praxisId);
      case 'push_subscriptions': case 'news_seen': return zeilen.filter((z) => z.user_id === konto.id);
      case 'exercise_templates': return praxis ? zeilen.filter((z) => z.practice_id === praxis.id || praxis.slug === 'fitfundog') : []; // Fit Fun Dog pflegt den Grundstock beider Praxen
      case 'assessment_findings': { const befunde = new Set(this.db.assessments.filter((b) => b.practice_id === praxis?.id).map((b) => b.id)); return zeilen.filter((z) => befunde.has(z.assessment_id)); }
      default: return praxis ? zeilen.filter((z) => z.practice_id === praxis.id) : [];
    }
  }

  darfAnlegen(name, zeile, konto) {
    if (!konto) return false;
    if (['push_subscriptions', 'news_seen'].includes(name)) return zeile.user_id === konto.id;
    if (name === 'exercise_logs') return this.sichtbar('exercises', konto).some((u) => u.id === zeile.exercise_id);
    if (['exercise_feedback', 'outcome_surveys'].includes(name)) return this.sichtbar('patients', konto).some((t) => t.id === zeile.patient_id);
    const praxis = this.praxisVon(konto);
    return !!praxis && (zeile.practice_id == null || zeile.practice_id === praxis.id || (name === 'exercise_templates' && praxis.slug === 'fitfundog'));
  }

  fuegeEin(name, zeile) {
    const plan = TABELLEN[name];
    const jetzt = this.uhr().toISOString();
    const neu = Object.fromEntries(plan.spalten.map((s) => [s, plan.vorgaben[s] ?? null]));
    if ('id' in neu) neu.id = crypto.randomUUID();
    if ('created_at' in neu) neu.created_at = plan.ortszeit ? jetzt.replace('Z', '') : jetzt;
    Object.assign(neu, zeile);
    this.pruefe(name, neu);
    this.db[name].push(neu);
    return neu;
  }

  // Prüft eine Zeile so, wie die Datenbank es tut, und lehnt sie mit derselben Art von Meldung ab
  pruefe(name, zeile, ohneVerweis = [], alt = null) {
    const plan = TABELLEN[name];
    for (const [spalte, wert] of Object.entries(zeile)) {
      if (!plan.spalten.includes(spalte)) throw new Ablehnung(400, 'PGRST204', `Could not find the '${spalte}' column of '${name}' in the schema cache`);
      if (wert === null || wert === undefined) continue;
      const art = TAGE.includes(spalte) ? 'date' : GANZZAHLEN.includes(spalte) ? 'integer' : LISTEN.includes(spalte) ? 'text[]' : /^id$|_id$/.test(spalte) ? 'uuid' : null;
      const passt = { date: /^\d{4}-\d{2}-\d{2}$/.test(wert) && !Number.isNaN(Date.parse(wert)), integer: /^-?\d+$/.test(wert), 'text[]': Array.isArray(wert), uuid: UUID.test(wert) };
      if (art && !passt[art]) throw new Ablehnung(400, '22P02', `invalid input syntax for type ${art} in column ${spalte}`);
      if (plan.erlaubt[spalte] && !plan.erlaubt[spalte].includes(wert)) throw new Ablehnung(400, '23514', `new row for relation "${name}" violates check constraint "${name}_${spalte}_check"`);
      const ziel = plan.verweise[spalte]?.[0];
      if (ziel && !ohneVerweis.includes(spalte) && !this.db[ziel].some((z) => z.id === wert)) throw new Ablehnung(409, '23503', `insert or update on table "${name}" violates foreign key constraint "${name}_${spalte}_fkey"`);
    }
    for (const spalte of plan.pflicht) if (zeile[spalte] === null || zeile[spalte] === undefined) throw new Ablehnung(400, '23502', `null value in column "${spalte}" of relation "${name}" violates not-null constraint`);
    for (const [regel, spalten] of Object.entries(plan.eindeutig)) if (this.db[name].some((z) => z !== alt && spalten.every((s) => z[s] === zeile[s]))) throw new Ablehnung(409, '23505', `duplicate key value violates unique constraint "${regel}"`);
  }

  // Löscht Zeilen samt allem, was daran hängt
  loesche(name, zeilen) {
    if (!zeilen.length) return;
    this.db[name] = this.db[name].filter((z) => !zeilen.includes(z));
    const ids = new Set(zeilen.map((z) => z.id));
    for (const [andere, plan] of Object.entries(TABELLEN)) for (const [spalte, [ziel, folge]] of Object.entries(plan.verweise)) {
      if (ziel !== name) continue;
      const betroffen = this.db[andere].filter((z) => ids.has(z[spalte]));
      if (folge === 'mit') this.loesche(andere, betroffen);
      else if (folge === 'leer') betroffen.forEach((z) => { z[spalte] = null; });
      else if (betroffen.length) throw new Ablehnung(409, '23503', `update or delete on table "${name}" violates foreign key constraint "${andere}_${spalte}_fkey" on table "${andere}"`);
    }
  }

  spalte(name, spalte) {
    if (!TABELLEN[name].spalten.includes(spalte)) throw new Ablehnung(400, '42703', `column ${name}.${spalte} does not exist`);
    return spalte;
  }

  // Bedingungen wie done_date=gte.2027-03-08 oder id=in.(a,b)
  filtere(name, zeilen, werte) {
    for (const [schluessel, bedingung] of werte) {
      if (['select', 'order', 'limit', 'on_conflict', 'columns'].includes(schluessel)) continue;
      const spalte = this.spalte(name, schluessel);
      const [, nicht, art, wert] = bedingung.match(/^(not\.)?(eq|neq|gte|lte|gt|lt|is|in)\.([\s\S]*)$/) || [];
      if (!art) throw new Ablehnung(400, 'PGRST100', 'Dem Nachbau unbekannte Bedingung: ' + bedingung);
      const auswahl = art === 'in' ? wert.slice(1, -1).split(',').map((s) => s.replace(/^"|"$/g, '')) : null;
      const erfuellt = (z) => {
        const x = z[spalte] ?? null;
        if (art === 'is') return String(x) === wert;
        if (x === null) return false;
        const [links, rechts] = typeof x === 'number' ? [x, Number(wert)] : [String(x), wert];
        return { eq: links === rechts, neq: links !== rechts, gte: links >= rechts, lte: links <= rechts, gt: links > rechts, lt: links < rechts, in: auswahl?.includes(String(x)) }[art];
      };
      zeilen = zeilen.filter((z) => erfuellt(z) !== !!nicht);
    }
    return zeilen;
  }

  // Leere Werte stehen aufsteigend am Ende und absteigend am Anfang, wie in der Datenbank
  sortiere(name, zeilen, reihenfolge) {
    if (!reihenfolge) return zeilen;
    const regeln = reihenfolge.split(',').map((r) => { const [spalte, richtung] = r.split('.'); return [this.spalte(name, spalte), richtung === 'desc' ? -1 : 1]; });
    return [...zeilen].sort((a, b) => {
      for (const [spalte, richtung] of regeln) {
        const [x, y] = [a[spalte] ?? null, b[spalte] ?? null];
        if (x === y) continue;
        return richtung * (x === null ? 1 : y === null ? -1 : x < y ? -1 : 1);
      }
      return 0;
    });
  }

  // Nur die angefragten Spalten zurückgeben: Fehlt der App eine, fällt es hier genauso auf wie in Wirklichkeit
  waehle(name, zeile, auswahl) {
    const aus = {};
    for (const teil of auswahl.split(/,(?![^(]*\))/).map((t) => t.trim())) {
      if (teil === '*') Object.assign(aus, zeile);
      else if (name === 'assessments' && teil === 'assessment_findings(*)') aus.assessment_findings = this.db.assessment_findings.filter((f) => f.assessment_id === zeile.id);
      else aus[teil] = zeile[this.spalte(name, teil)];
    }
    return aus;
  }
}
