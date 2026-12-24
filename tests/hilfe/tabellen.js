// Aufbau der Tabellen wie in der echten Datenbank (Stand 2026-12-24)
// Der Nachbau prüft damit jeden Schreibzugriff: Spalte bekannt, Pflichtfeld gefüllt, Wert erlaubt, kein doppelter
// Eintrag, Verweis vorhanden. Neue Spalte oder Tabelle in Supabase angelegt? Dann auch hier eintragen.
//
// spalten    alle Spalten (id und created_at füllt der Nachbau selbst, wie die Datenbank)
// pflicht    diese Spalten sind nie leer, sonst lehnt die Datenbank ab
// vorgaben   Werte, die die Datenbank einsetzt, wenn nichts angegeben ist
// erlaubt    Spalten mit fester Auswahl
// eindeutig  Spalten, die zusammen nur einmal vorkommen dürfen, dazu der Name dieser Regel in der Datenbank
// verweise   Spalte zeigt auf eine andere Tabelle; "mit" = wird mit ihr gelöscht, "leer" = Verweis wird geleert
// ortszeit   created_at ohne Zeitzone

const liste = (text) => text.split(' ');

export const TABELLEN = {
  practice_settings: {
    spalten: liste('id admin_user_id practice_name practice_subtitle logo_url logo_dark_url color_brand color_dark color_mid website_url contact_email contact_phone booking_url privacy_url imprint_url feedback_email_dev app_url therapist_email icon_folder icon_default icon_count slug'),
    pflicht: liste('admin_user_id practice_name slug'),
    eindeutig: { practice_settings_slug_key: ['slug'], practice_settings_admin_user_id_key: ['admin_user_id'] },
  },
  patients: {
    spalten: liste('id name breed age owner condition avatar created_at user_id preferred_icon practice_id survey_type owner_lang birth_date report_mode edu_not_needed'),
    pflicht: liste('name practice_id owner_lang report_mode edu_not_needed'),
    vorgaben: { avatar: '🐕', owner_lang: 'de', report_mode: 'einfach', edu_not_needed: false },
    erlaubt: { owner_lang: ['de', 'en', 'es'], report_mode: ['einfach', 'fach'] },
    verweise: { practice_id: ['practice_settings'] },
    ortszeit: true,
  },
  exercises: {
    spalten: liste('id patient_id title category duration difficulty description instructions video_url image_emoji created_at image_url categories target_regions repeat_count template_id title_en description_en instructions_en title_es description_es instructions_es practice_id active_from active_until'),
    pflicht: liste('title'),
    vorgaben: { image_emoji: '🐾', categories: [], target_regions: [], repeat_count: 1 },
    verweise: { patient_id: ['patients', 'mit'], practice_id: ['practice_settings'], template_id: ['exercise_templates', 'leer'] },
    ortszeit: true,
  },
  exercise_templates: {
    spalten: liste('id title difficulty description instructions image_emoji created_at image_url video_url categories target_regions title_en description_en instructions_en title_es description_es instructions_es practice_id is_starter'),
    pflicht: liste('title practice_id'),
    vorgaben: { image_emoji: '🐾', categories: [], target_regions: [], is_starter: false },
    verweise: { practice_id: ['practice_settings'] },
    ortszeit: true,
  },
  exercise_logs: {
    spalten: liste('id exercise_id done_date done practice_id'),
    vorgaben: { done: false },
    verweise: { exercise_id: ['exercises', 'mit'], practice_id: ['practice_settings'] },
  },
  exercise_feedback: {
    spalten: liste('id exercise_id patient_id pain_level comment created_at practice_id'),
    erlaubt: { pain_level: [1, 2, 3, 4, 5] },
    verweise: { exercise_id: ['exercises', 'mit'], patient_id: ['patients', 'mit'], practice_id: ['practice_settings'] },
  },
  outcome_surveys: {
    spalten: liste('id patient_id practice_id survey_type answers total_score created_at'),
    pflicht: liste('patient_id practice_id survey_type answers total_score created_at'),
    vorgaben: { survey_type: 'mobility' },
    verweise: { patient_id: ['patients', 'mit'] },
  },
  plan_templates: {
    spalten: liste('id title note created_at practice_id'),
    pflicht: liste('title practice_id'),
    verweise: { practice_id: ['practice_settings'] },
  },
  plan_template_exercises: {
    spalten: liste('id plan_template_id exercise_template_id default_duration default_repeat_count sort_order practice_id start_week end_week'),
    pflicht: liste('default_duration default_repeat_count sort_order practice_id'),
    vorgaben: { default_duration: '30 Sek', default_repeat_count: 1, sort_order: 0 },
    verweise: { plan_template_id: ['plan_templates', 'mit'], exercise_template_id: ['exercise_templates', 'mit'], practice_id: ['practice_settings'] },
  },
  education_sheets: {
    spalten: liste('id practice_id is_global title title_en title_es content content_en content_es image_url sort_order created_at key_points key_points_en key_points_es reviewed_at image_focus'),
    pflicht: liste('practice_id is_global title content sort_order key_points created_at'),
    vorgaben: { is_global: false, sort_order: 0, key_points: [] },
    verweise: { practice_id: ['practice_settings'] },
  },
  patient_education: {
    spalten: liste('id patient_id sheet_id created_at'),
    pflicht: liste('patient_id sheet_id created_at'),
    eindeutig: { patient_education_patient_id_sheet_id_key: ['patient_id', 'sheet_id'] },
    verweise: { patient_id: ['patients', 'mit'], sheet_id: ['education_sheets', 'mit'] },
  },
  assessments: {
    spalten: liste('id practice_id patient_id assessed_on anamnese palpation bewegung empfehlung internal_notes shared_with_owner created_at updated_at'),
    pflicht: liste('practice_id patient_id assessed_on anamnese palpation bewegung empfehlung internal_notes shared_with_owner created_at updated_at'),
    vorgaben: { anamnese: '', palpation: '', bewegung: '', empfehlung: '', internal_notes: '', shared_with_owner: false },
    verweise: { patient_id: ['patients', 'mit'], practice_id: ['practice_settings'] },
  },
  assessment_findings: {
    spalten: liste('id assessment_id layer side region structure finding_type severity note created_at'),
    pflicht: liste('assessment_id layer side region structure finding_type severity note created_at'),
    vorgaben: { note: '' },
    erlaubt: { layer: ['fell', 'skelett', 'muskeln'], side: ['links', 'rechts'], severity: [1, 2, 3] },
    verweise: { assessment_id: ['assessments', 'mit'] },
  },
  practice_news: {
    spalten: liste('id practice_id title body push push_sent_count created_at created_by'),
    pflicht: liste('practice_id title body push created_at'),
    vorgaben: { push: true },
    verweise: { practice_id: ['practice_settings'] },
  },
  news_seen: {
    spalten: liste('user_id seen_at'),
    pflicht: liste('user_id seen_at'),
    eindeutig: { news_seen_pkey: ['user_id'] },
  },
  push_subscriptions: {
    spalten: liste('id user_id endpoint p256dh auth reminder_time timezone created_at practice_id last_sent_at reminders_enabled news_enabled'),
    pflicht: liste('endpoint p256dh auth reminders_enabled news_enabled'),
    vorgaben: { reminder_time: '09:00:00', timezone: 'Europe/Berlin', reminders_enabled: true, news_enabled: true },
    eindeutig: { push_subscriptions_user_id_endpoint_key: ['user_id', 'endpoint'] },
    verweise: { practice_id: ['practice_settings'] },
  },
  settings: {
    spalten: liste('key value practice_id'),
    pflicht: liste('key practice_id'),
    eindeutig: { settings_pkey: ['practice_id', 'key'] },
    verweise: { practice_id: ['practice_settings'] },
  },
  practice_icons: {
    spalten: liste('id admin_user_id icon_key filename label'),
    pflicht: liste('admin_user_id icon_key filename label'),
    eindeutig: { practice_icons_admin_user_id_icon_key_key: ['admin_user_id', 'icon_key'] },
  },
  user_invitations: {
    spalten: liste('user_id practice_id created_at'),
    pflicht: liste('user_id practice_id'),
    eindeutig: { user_invitations_pkey: ['user_id', 'practice_id'] },
  },
};

for (const plan of Object.values(TABELLEN)) {
  plan.pflicht ??= []; plan.vorgaben ??= {}; plan.erlaubt ??= {}; plan.eindeutig ??= {}; plan.verweise ??= {};
}
