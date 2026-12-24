// Erfundene Daten für die Tests: zwei Praxen mit Tieren, Übungen, Haken, Rückmeldungen und Merkblättern.
// Die Startzahl ist fest, jeder Lauf arbeitet also mit denselben Daten. Nichts davon gehört zu echten Personen.
import { SUPABASE_URL } from './einstellungen.js';
import { wuerfel } from './zufall.js';

// Mittwoch, 10. März 2027, 10 Uhr in Berlin. Die Tests laufen immer zu dieser Zeit, sonst hinge das Ergebnis vom Tag ab.
export const TESTZEIT = new Date('2027-03-10T09:00:00Z');

export const PRAXEN = {
  fitfundog: { id: 'ffd0ffd0-0000-4000-8000-000000000001', adminId: 'a0a0a0a0-0000-4000-8000-000000000001', name: 'Fit Fun Dog', admin: 'admin-ffd@example.org', besitzer: 'besitzerf', tier: 'Bello', uebung: 'F' },
  animalbalance: { id: 'abc0abc0-0000-4000-8000-000000000002', adminId: 'a0a0a0a0-0000-4000-8000-000000000002', name: 'Animal Balance Center', admin: 'admin-abc@example.org', besitzer: 'besitzera', tier: 'Abby', uebung: 'A' },
};
export const PRAXISNAMEN = Object.keys(PRAXEN);

const inBerlin = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Berlin' });
export const tagText = (zeit) => inBerlin.format(zeit); // z. B. 2027-03-10, unabhängig davon, wo der Test läuft
export const zweistellig = (n) => String(n).padStart(2, '0');

const TEXT = 'Stelle dich ruhig neben deinen Hund und achte auf eine rutschfeste Unterlage. Halte die Position einige Sekunden und lobe ihn danach. ';
const KATEGORIEN = ['Regeneration', 'Balance', 'Kräftigung', 'Koordination', 'Mobilisation'];
const REGIONEN = ['Ganzer Körper', 'Hinterhand', 'Vorderhand', 'Rumpf', 'Vorderpfoten', 'Rücken'];

// tiere = Anzahl bei Fit Fun Dog, uebungenJeTier = feste Anzahl statt der gemischten
export function baueDaten(jetzt = TESTZEIT, { tiere = 52, uebungenJeTier } = {}) {
  const zahl = wuerfel(7);
  const ganz = (bis) => Math.floor(zahl() * bis);
  const inTagen = (n) => new Date(jetzt.getTime() + n * 86400000);
  const zeit = (n) => inTagen(n).toISOString();
  const ortszeit = (n) => zeit(n).replace('Z', '');
  const tag = (n) => tagText(inTagen(n));
  let nummer = 0;
  const id = (kennung) => `${kennung.repeat(4)}-0000-4000-8000-${String(++nummer).padStart(12, '0')}`;

  const db = {
    practice_settings: [], patients: [], exercises: [], exercise_templates: [], exercise_logs: [], exercise_feedback: [], outcome_surveys: [],
    plan_templates: [], plan_template_exercises: [], education_sheets: [], patient_education: [], assessments: [], assessment_findings: [],
    practice_news: [], news_seen: [], push_subscriptions: [], settings: [], practice_icons: [], user_invitations: [],
  };
  const konten = [];
  const konto = (kontoId, email) => { konten.push({ id: kontoId, email, passwort: 'richtig', user_metadata: {} }); return kontoId; };

  // Praxen: Beide sind vollständig eingerichtet. Was bei fehlenden Angaben passiert, prüft lueckenhafte-daten.spec.js
  const logo = (name) => `${SUPABASE_URL}/storage/v1/object/public/exercise-images/${name}.png`;
  const { fitfundog: ffd, animalbalance: abc } = PRAXEN;
  konto(ffd.adminId, ffd.admin);
  konto(abc.adminId, abc.admin);
  db.practice_settings.push(
    { id: ffd.id, admin_user_id: ffd.adminId, slug: 'fitfundog', practice_name: ffd.name, practice_subtitle: 'Tierphysiotherapie', logo_url: logo('logo-f'), logo_dark_url: logo('logo-f-dunkel'), color_brand: '#5fb8b9', color_dark: '#1E4A4B', color_mid: '#3D8E8F', website_url: 'https://example.org', contact_email: 'praxis@example.org', contact_phone: '000', booking_url: 'https://example.org/termin', privacy_url: 'https://example.org/datenschutz', imprint_url: 'https://example.org/impressum', feedback_email_dev: 'technik@example.org', app_url: 'https://app.example.org', therapist_email: ffd.admin, icon_folder: 'fitfundog', icon_default: 'icon-1', icon_count: 2 },
    { id: abc.id, admin_user_id: abc.adminId, slug: 'animalbalance', practice_name: abc.name, practice_subtitle: 'Tierpraxis', logo_url: logo('logo-a'), logo_dark_url: logo('logo-a-dunkel'), color_brand: '#a9a9a9', color_dark: '#4a4a4a', color_mid: '#7a7a7a', website_url: 'https://balance.example.org', contact_email: 'balance@example.org', contact_phone: '001', booking_url: 'https://balance.example.org/termin', privacy_url: 'https://balance.example.org/datenschutz', imprint_url: 'https://balance.example.org/impressum', feedback_email_dev: 'technik@example.org', app_url: 'https://app.balance.example.org', therapist_email: abc.admin, icon_folder: 'animalbalance', icon_default: 'icon-1', icon_count: 1 },
  );
  for (const n of [1, 2]) db.practice_icons.push({ id: id('11'), admin_user_id: ffd.adminId, icon_key: 'icon-' + n, filename: `i${n}.png`, label: 'Symbol ' + n });
  db.practice_icons.push({ id: id('11'), admin_user_id: abc.adminId, icon_key: 'icon-1', filename: 'i1.png', label: 'Symbol 1' });

  // Übungsvorlagen: jede dritte gehört zum Grundstock, jede fünfte ist ohne Schritte, jede zwanzigste ein Entwurf ("000")
  for (const [praxis, anzahl] of [[ffd, 44], [abc, 32]]) for (let i = 1; i <= anzahl; i++) {
    const schritte = i % 5 === 0 ? [] : Array.from({ length: 4 + ganz(5) }, (_, k) => `Schritt ${k + 1}: ${TEXT.slice(0, 40 + ganz(70))}`);
    db.exercise_templates.push({
      id: id('22'), practice_id: praxis.id, title: `${i % 20 === 0 ? '000 ' : ''}Übung ${praxis.uebung}${zweistellig(i)}`, difficulty: ['Leicht', 'Mittel', 'Schwer'][i % 3], description: TEXT.slice(0, 60 + ganz(60)), instructions: schritte,
      image_emoji: null, created_at: ortszeit(i - 200), categories: [KATEGORIEN[i % 5]], target_regions: [REGIONEN[i % 6]], is_starter: i % 3 === 0,
      image_url: i % 4 ? `${SUPABASE_URL}/storage/v1/object/public/exercise-images/b${i}.png` : null,
      video_url: i % 11 === 0 ? `${SUPABASE_URL}/storage/v1/object/public/exercise-videos/v${i}.mp4` : i % 13 === 0 ? 'https://www.youtube.com/watch?v=x' : null,
      title_en: `Exercise ${i}`, description_en: 'Stand next to your dog.', instructions_en: schritte.map((_, k) => `Step ${k + 1}`),
      title_es: `Ejercicio ${i}`, description_es: 'Junto a su perro.', instructions_es: schritte.map((_, k) => `Paso ${k + 1}`),
    });
  }

  // Tiere mit Besitzer-Konten: besitzer1 hat zwei Tiere (1 und 2), jedes 17. Tier hat keinen Login
  for (const [praxis, anzahl] of [[ffd, tiere], [abc, 4]]) {
    const vorlagen = db.exercise_templates.filter((v) => v.practice_id === praxis.id);
    let ersterBesitzer = null;
    for (let i = 1; i <= anzahl; i++) {
      let besitzer = null;
      if (i === 2) besitzer = ersterBesitzer;
      else if (i % 17 !== 0) {
        besitzer = konto(id('33'), `${praxis.besitzer}${i}@example.org`);
        db.user_invitations.push({ user_id: besitzer, practice_id: praxis.id, created_at: zeit(-100) });
      }
      ersterBesitzer ??= besitzer;
      const tier = {
        id: id('44'), practice_id: praxis.id, user_id: besitzer, name: praxis.tier + zweistellig(i), breed: i % 7 ? 'Mischling' : null, age: i % 5 ? String(3 + (i % 9)) : null, owner: i % 19 === 0 ? null : `Familie Muster ${i}`,
        condition: i % 6 ? 'Arthrose' : null, avatar: '🐕', created_at: ortszeit(-i * 3), preferred_icon: null, survey_type: i % 3 ? 'mobility' : null, owner_lang: ['de', 'de', 'en', 'es'][i % 4],
        birth_date: i % 4 === 0 ? `20${10 + (i % 14)}-0${1 + (i % 9)}-15` : null, report_mode: 'einfach', edu_not_needed: i % 9 === 0,
      };
      db.patients.push(tier);

      // Übungen: die vierte beginnt erst in fünf Tagen, die fünfte ist seit fünf Tagen vorbei
      const anzahlUebungen = uebungenJeTier ?? (i % 23 === 0 ? 0 : [4, 5, 5, 5, 6, 6, 7, 8, 9, 11][i % 10]);
      for (let k = 0; k < anzahlUebungen; k++) {
        const { id: vorlagenId, is_starter: _, ...vorlage } = vorlagen[(i * 3 + k * 5) % vorlagen.length];
        const uebung = { ...vorlage, id: id('55'), patient_id: tier.id, template_id: vorlagenId, category: null, duration: '5 Min', repeat_count: 1 + (k % 5), created_at: ortszeit(k * 3 - 60), active_from: k === 3 ? tag(5) : null, active_until: k === 4 ? tag(-5) : null };
        db.exercises.push(uebung);
        if (i % 2) for (let woche = 0; woche < 8; woche++) if (zahl() < 0.35) db.exercise_logs.push({ id: id('66'), exercise_id: uebung.id, done_date: tag(-woche * 7 - ganz(5)), done: true, practice_id: null });
        if (zahl() < 0.12) db.exercise_feedback.push({ id: id('77'), exercise_id: uebung.id, patient_id: tier.id, pain_level: 1 + ganz(5), comment: zahl() < 0.5 ? null : 'Ging gut', created_at: zeit(-ganz(40)), practice_id: null });
      }
      // Jedes achte Tier hat drei Check-ups, jedes sechste einen Befund
      if (i % 8 === 0) for (let n = 0; n < 3; n++) db.outcome_surveys.push({ id: id('88'), patient_id: tier.id, practice_id: praxis.id, survey_type: 'mobility', answers: Array.from({ length: 13 }, () => ganz(5)), total_score: ganz(52), created_at: zeit(n * 29 - 90) });
      if (i % 6 === 0) {
        const befund = { id: id('99'), practice_id: praxis.id, patient_id: tier.id, assessed_on: tag(-20), anamnese: 'Text', palpation: 'Text', bewegung: 'Text', empfehlung: 'Text', internal_notes: '', shared_with_owner: false, created_at: zeit(-20), updated_at: zeit(-20) };
        db.assessments.push(befund);
        db.assessment_findings.push({ id: id('9a'), assessment_id: befund.id, layer: 'muskeln', side: 'links', region: 'Lende', structure: 'Seitliche Lumbalmuskulatur', finding_type: 'Verspannung', severity: 2, note: '', created_at: zeit(-20) });
      }
    }
  }

  // Merkblätter: 12 zentrale und 2 eigene von Fit Fun Dog, jedes dritte Tier hat eins zugewiesen
  for (let i = 1; i <= 14; i++) db.education_sheets.push({
    id: id('ab'), practice_id: ffd.id, is_global: i < 13, title: `Merkblatt ${i}`, title_en: i % 2 ? `Sheet ${i}` : null, title_es: null, content: 'WAS IM KÖRPER PASSIERT\n\n' + TEXT.repeat(12), content_en: null, content_es: null,
    image_url: null, image_focus: null, sort_order: i, created_at: zeit(-50), key_points: ['Punkt eins', 'Punkt zwei'], key_points_en: null, key_points_es: null, reviewed_at: i < 10 ? zeit(-30) : null,
  });
  db.patients.filter((_, i) => i % 3 === 0).forEach((tier) => db.patient_education.push({ id: id('ac'), patient_id: tier.id, sheet_id: db.education_sheets[1].id, created_at: zeit(-10) }));

  // Je Praxis drei Pläne mit vier Übungen
  for (const praxis of [ffd, abc]) for (let i = 1; i <= 3; i++) {
    const plan = { id: id('ad'), practice_id: praxis.id, title: `Plan ${i}`, note: i === 2 ? null : 'Notiz', created_at: zeit(i - 80) };
    const vorlagen = db.exercise_templates.filter((v) => v.practice_id === praxis.id);
    db.plan_templates.push(plan);
    for (let k = 0; k < 4; k++) db.plan_template_exercises.push({ id: id('ae'), plan_template_id: plan.id, exercise_template_id: vorlagen[k * 2 + i].id, default_duration: '5 Min', default_repeat_count: 3, sort_order: k, practice_id: praxis.id, start_week: k === 3 ? 2 : null, end_week: k === 3 ? 4 : null });
  }

  db.practice_news.push({ id: id('af'), practice_id: ffd.id, title: 'Neuigkeit', body: 'Text der Neuigkeit', push: true, push_sent_count: 3, created_at: zeit(-10), created_by: ffd.adminId });
  db.settings.push({ key: 'plan_mail_template', value: JSON.stringify({ subject: 'Plan für {{patient}}', body: 'Hallo {{besitzer}}' }), practice_id: ffd.id });
  return { db, konten };
}
