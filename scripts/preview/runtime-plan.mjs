// Permisos SQL del backend privado. No son concesiones RF22 a personas.
// Fuente: auth/*, accounts/server/service, clubs/server, players/server, permissions/server
// y competitions/server (incluidos triggers y relaciones consultadas por _count).
export const PREVIEW_PROJECT = 'loaztwwpwsaqzdtdtvvj';
export const PREVIEW_ROLE = 'gestor_ligas_preview';
export const PREVIEW_MARKER = `PDGLD_PRUEBAS_ONLY=${PREVIEW_PROJECT}`;

const read = ['mfa_factors', 'mfa_recovery_codes', 'password_recovery_budgets', 'account_email_changes', 'password_resets', 'player_category_levels','player_category_participations','sanctions','audit_logs', 'authentication_events', 'categories', 'charges', 'club_affiliations',
  'club_affiliation_categories', 'club_officers', 'clubs', 'correction_authorizations', 'disciplinary_cases',
  'document_requirements','document_types','player_documents','files', 'groups', 'leagues', 'match_events', 'match_reports', 'matches', 'payment_voids', 'payments',
  'people', 'permissions', 'player_registrations', 'player_status_history', 'player_curp_checks', 'referee_assignments', 'referees', 'role_permissions',
  'roles', 'schedule_proposals', 'season_categories', 'season_teams', 'seasons', 'sessions', 'sports',
  'teams', 'team_enrollment_operations', 'user_roles', 'users'];
// Lecturas de reglas, cierre y dependencias: una tabla vacía también exige SELECT
// y una política RLS para que _count no oculte referencias que impiden retirar filas.
read.push('regulation_articles', 'sanction_types', 'team_withdrawals', 'billing_plans', 'club_team_changes', 'competition_rules', 'competition_rule_parameters',
  'competition_stages', 'imports', 'matchdays', 'match_results',
  'match_statuses', 'match_status_transitions', 'match_status_history', 'official_documents', 'publications', 'season_awards', 'season_breaks',
  'standing_versions', 'venue_loans', 'venues', 'venue_availability', 'venue_reservations', 'home_venue_assignments', 'governing_bodies', 'positions', 'appointments');
read.push('disciplinary_rulings', 'case_evidence');
read.push('appeals', 'appeal_decisions');
read.push('brackets', 'bracket_matches');
// En dependencias solo se consultan identidad/contexto para COUNT y joins.
// No se necesitan importaciones, contenido de documentos ni resultados completos.
const readColumns = {
  appeals: ['id','ruling_id','suspends_sanction'],
  appeal_decisions: ['appeal_id','outcome'],
  disciplinary_rulings: ['id','case_id','version_number','decision','reason','issued_at','decided_by','replaces_ruling_id'],
  case_evidence: ['id','case_id','file_id'],
  team_withdrawals: ['id', 'article_id', 'season_team_id'],
  guardian_consents:['registration_id','guardian_person_id'],
  season_person_identity_snapshots:['season_id','person_id','first_name','paternal_surname','maternal_surname','identity_version','season_version','captured_at','source'],
  season_identity_closures:['season_id','season_version','closed_at','captured_at','person_count','format_version'],
  appointments: ['id', 'position_id', 'person_id', 'starts_at', 'ends_at', 'request_id', 'request_hash'],
  venue_reservations: ['venue_id', 'match_id', 'time_range'],
  password_resets: ['id','user_id','token_hash','created_at','expires_at','used_at'],
  sanctions:['id','article_id','ruling_id','registration_id','season_team_id','blocks_participation','starts_at','ends_at','quantity','amount','sanction_type_id'],
  billing_plans: ['id', 'season_id'], club_team_changes: ['id', 'season_id'],
  // update() de aprobación devuelve todos los escalares, incluido file_id.
  competition_rules: ['id', 'season_id', 'version_number', 'status', 'created_at', 'file_id', 'approved_by', 'approved_at'],
  // create() sin select devuelve también validated_by.
  competition_rule_parameters: ['id', 'competition_rule_id', 'parameter_key', 'parameter_value', 'requires_validation', 'validated_by'],
  competition_stages: ['id', 'season_category_id', 'season_id', 'sort_order', 'format', 'competition_rule_id'],
  brackets: ['id', 'stage_id', 'season_id', 'number', 'team_a_id', 'team_b_id', 'winner_id', 'next_bracket_id', 'next_slot'],
  imports: ['id', 'season_id'],
  matchdays: ['id', 'season_id', 'number', 'start_date', 'end_date'], match_results: ['id', 'match_id', 'version', 'home_score', 'away_score', 'source', 'counts_in_standings', 'offending_team_id'], match_statuses: ['id', 'code', 'reserves_resources'],
  bracket_matches: ['id','bracket_id','match_id','leg_number'],
  match_status_transitions: ['id', 'from_status_id', 'to_status_id', 'role_id'],
  match_status_history: ['id', 'match_id', 'previous_status_id', 'new_status_id', 'user_id', 'reason', 'expected_version', 'created_at'],
  official_documents: ['id', 'season_id'], publications: ['id','league_id','season_id','type','match_id','standing_version_id','status','public_data','source_ref','previous_publication_id','created_by','reviewed_by','published_by','published_at','withdrawn_by','withdrawn_at','withdrawal_reason','created_at'],
  season_awards: ['id', 'season_category_id', 'season_id'], season_breaks: ['id', 'season_id', 'starts_at', 'ends_at'],
  standing_versions: ['id', 'group_id', 'matchday_id', 'competition_rule_id', 'version_number', 'status', 'calculated_at', 'input_fingerprint'], venue_loans: ['id', 'season_id', 'club_id', 'venue_id', 'letter_file_id', 'requested_by', 'request_hash', 'requested_windows', 'status', 'reviewed_by', 'review_reason', 'approved_by', 'approved_at', 'owner_decision_required', 'owner_decision', 'owner_reviewed_by', 'owner_reviewed_at', 'owner_review_reason'],
};
const insert = {
  mfa_factors: ['user_id', 'revision', 'failed_attempts'],
  mfa_recovery_codes: ['user_id', 'code_hash', 'created_at'],
  competition_stages: ['season_id','season_category_id','competition_rule_id','name','sort_order','format'],
  matchdays: ['season_id','number','start_date','end_date'],
  bracket_matches: ['bracket_id','match_id','leg_number'],
  brackets: ['stage_id','season_id','number','team_a_id','team_b_id','next_bracket_id','next_slot'],
  disciplinary_cases: ['id','season_id','reference_number','event_id','status','opened_by','created_at','description'],
  matches: ['season_id','group_id','matchday_id','number','home_team_id','away_team_id','venue_id','starts_at','ends_at','reserved_until','status_id','schedule_proposal_id'],
  team_byes: ['season_id','matchday_id','season_team_id'],
  password_recovery_budgets: ['bucket_key','window_start','hits'],
  home_venue_assignments: ['season_team_id', 'venue_id', 'venue_loan_id', 'weekday', 'start_time', 'starts_at', 'ends_at'],
  match_status_history: ['id', 'match_id', 'previous_status_id', 'new_status_id', 'user_id', 'reason', 'expected_version'],
  password_resets: ['id','user_id','token_hash','created_at','expires_at'],
  venue_loans: ['id', 'season_id', 'club_id', 'venue_id', 'letter_file_id', 'requested_by', 'request_hash', 'requested_windows', 'status', 'owner_decision_required'],
  regulation_articles: ['id','competition_rule_id','number','description','sanction_type_id','parameters','revision'],
  referee_presentation_credentials:['id','file_id','uploaded_by','operation_key','input_hash'],
  referee_presentations:['club_id','season_id','requester_id','operation_key','input_hash','person_id','first_name','paternal_surname','maternal_surname','reason'],
  player_identity_corrections:['registration_id','person_id','requester_id','operation_key','request_hash','expected_identity_version','proposed_identity','reason','identity_doubt','status'],
  player_identity_correction_evidence:['correction_id','kind','mime_type','sha256','bytes'],
  referees:['person_id','is_active','version'],
  club_season_referees:['referee_id','season_id','club_id'],
  referee_availability:['referee_id','starts_at','ends_at','is_available'],
  referee_assignments:['match_id','referee_id','assignment_role','status','created_by','approved_by','approved_at','approved_identity_version','version'],
  referee_operations:['actor_id','operation_key','input_hash','league_id','season_id','action','referee_id','assignment_id','reason','result'],
  governing_bodies: ['league_id', 'name'],
  positions: ['governing_body_id', 'name', 'role_id'],
  appointments: ['position_id', 'person_id', 'starts_at', 'ends_at', 'request_id', 'request_hash'],
  venues: ['league_id', 'code', 'name', 'address', 'is_league_sports_complex', 'owner_club_id', 'features', 'is_active', 'match_duration_minutes', 'buffer_minutes'],
  venue_availability: ['venue_id', 'starts_at', 'ends_at', 'type', 'reason'],
  account_email_changes: ['id','user_id','actor_id','operation_key','input_hash','old_email','new_email','token_hash','expected_revision','user_version','reason','created_at','expires_at','status','confirmation_delivery','previous_notice_delivery','completion_notice_delivery'],
  player_category_levels:['season_category_id','season_id','pathway_code','level','configured_by'],
  player_category_participations:['origin_registration_id','season_id','club_id','target_season_team_id','target_season_category_id','requested_by','request_key','request_hash','status','created_at','version'],
  // Prisma también materializa defaults escalares (now(), 0, 1, true) en INSERT.
  audit_logs: ['id','user_id', 'action', 'table_name', 'entity_id', 'previous_data', 'new_data', 'reason', 'occurred_at'],
  player_documents:['registration_id','document_type_id','file_id','status'],
  player_status_history:['registration_id','previous_status','new_status','user_id','reason','created_at'],
  authentication_events: ['user_id', 'action', 'occurred_at'],
  categories: ['league_id', 'sport_id', 'name'],
  competition_rules: ['season_id', 'version_number', 'status', 'created_at'],
  competition_rule_parameters: ['competition_rule_id', 'parameter_key', 'parameter_value', 'requires_validation'],
  club_affiliations: ['season_id', 'club_id', 'league_id', 'reference_number', 'status', 'requested_by',
    'club_name', 'uniform_colors', 'uniform_kits', 'submission_key', 'submission_hash', 'review_version'],
  club_affiliation_categories: ['affiliation_id', 'season_id', 'category_id'],
  club_officers: ['affiliation_id', 'person_id', 'office', 'starts_at', 'signature_file_id'],
  clubs: ['name', 'league_id', 'reference_number', 'status', 'version', 'created_at'],
  files: ['id', 'storage_key', 'original_name', 'mime_type', 'size_bytes', 'sha256', 'uploaded_by', 'created_at'],
  groups: ['season_id', 'season_category_id', 'name'],
  leagues: ['name', 'timezone', 'is_active'],
  people: ['first_name', 'paternal_surname', 'maternal_surname', 'created_at', 'identity_version'],
  player_curp_checks: ['operation_key', 'actor_id', 'person_id', 'registration_id', 'identity_version', 'fingerprint', 'status', 'mismatched_fields'],
  role_permissions: ['role_id', 'permission_id', 'context_only'],
  sessions: ['user_id', 'token_hash', 'created_at', 'last_activity_at', 'expires_at', 'mfa_state', 'mfa_expires_at'],
  seasons: ['league_id', 'sport_id', 'name', 'start_date', 'end_date', 'status', 'version'],
  season_categories: ['season_id', 'category_id', 'competition_rule_id', 'hierarchy_order', 'type', 'eligibility_pending', 'competition_format'],
  teams: ['club_id', 'name', 'reference_number', 'status', 'version', 'created_at'],
  season_teams: ['team_id', 'club_id', 'season_id', 'season_category_id', 'group_id', 'status', 'enrolled_by', 'enrolled_at', 'enrollment_key', 'enrollment_hash'],
  team_enrollment_operations: ['actor_id', 'enrollment_key', 'club_id', 'fingerprint', 'outcome', 'enrollment_id', 'finalized_at'],
  // PDGLD-107: finite initial assignments need INSERT ends_at, never UPDATE.
  user_roles: ['user_id', 'role_id', 'league_id', 'club_id', 'starts_at', 'delegate_position', 'ends_at'],
  // PDGLD-118: Prisma materializa @default(0); el alta necesita INSERT, no UPDATE.
  users: ['person_id', 'username', 'email', 'password_hash', 'is_active', 'must_change_password', 'failed_login_attempts', 'version', 'created_at', 'maintenance_revision'],
};
const update = {
  mfa_factors: ['encrypted_secret', 'last_step', 'pending_secret', 'pending_id', 'pending_expires_at', 'pending_session_hash', 'revision', 'failed_attempts', 'blocked_until'],
  mfa_recovery_codes: ['consumed_at'],
  brackets: ['winner_id','team_a_id','team_b_id'],
  password_recovery_budgets: ['window_start','hits'],
  matches: ['status_id', 'version', 'venue_id', 'starts_at', 'ends_at', 'reserved_until'],
  venue_loans: ['status', 'reviewed_by', 'reviewed_at', 'review_reason', 'approved_by', 'approved_at', 'owner_decision', 'owner_reviewed_by', 'owner_reviewed_at', 'owner_review_reason'],
  regulation_articles: ['number','description','sanction_type_id','parameters'],
  referee_presentations:['status','reviewed_by','reviewed_at','review_reason','review_key','review_hash','approved_person_id','referee_id','approved_identity'],
  people:['curp','first_name','paternal_surname','maternal_surname','birth_date'],
  player_identity_corrections:['status','reviewed_by','decision_key','decision_hash','observations','reviewed_at','previous_identity'],
  referees:['is_active','version'],
  club_season_referees:['club_id'],
  referee_availability:['starts_at','ends_at','is_available'],
  referee_assignments:['status','approved_by','approved_at','approved_identity_version','version'],
  appointments: ['ends_at'],
  venues: ['code', 'name', 'address', 'is_league_sports_complex', 'owner_club_id', 'features', 'is_active', 'match_duration_minutes', 'buffer_minutes'],
  venue_availability: ['starts_at', 'ends_at', 'type', 'reason'],
  account_email_changes: ['status','used_at','confirmation_delivery','previous_notice_delivery','completion_notice_delivery'],
  password_resets: ['used_at'],
  player_category_participations:['status','version','eligibility_fingerprint','review_event_id'],
  player_documents:['status','reviewed_by'],
  player_registrations:['status','identity_review_status'],
  player_curp_checks: ['status', 'mismatched_fields', 'finished_at'],
  clubs: ['name', 'status', 'version'],
  teams: ['name', 'status', 'version'],
  competition_rules: ['status', 'approved_by', 'approved_at'],
  competition_rule_parameters: ['requires_validation', 'validated_by'],
  club_affiliations: ['club_name', 'uniform_colors', 'uniform_kits', 'status', 'reviewed_by', 'reviewed_at', 'review_reason', 'review_version','submission_key','submission_hash'],
  club_affiliation_categories: ['authorized_by', 'authorized_at'],
  club_officers: ['person_id', 'signature_file_id'],
  groups: ['name'],
  role_permissions: ['context_only'],
  sessions: ['revoked_at', 'last_activity_at', 'expires_at', 'mfa_state', 'mfa_expires_at'],
  seasons: ['name', 'start_date', 'end_date', 'version', 'status', 'team_registration_closed_at', 'competition_starts_at', 'closed_at'],
  season_categories: ['competition_rule_id', 'hierarchy_order', 'type', 'competition_format',
    'player_policy', 'minimum_age', 'maximum_age', 'age_cutoff_date', 'eligibility_pending'],
  season_teams: ['group_id'],
  // PDGLD-118: estado e identificadores; revocación y auditoría siguen en su transacción.
  users: ['password_hash', 'must_change_password', 'failed_login_attempts', 'locked_until', 'version',
    'username', 'email', 'is_active', 'maintenance_revision', 'email_verified_at', 'admin_reset_expires_at', 'admin_reset_consumed_at'],
};
const remove = ['password_recovery_budgets', 'venue_availability', 'role_permissions', 'club_affiliation_categories', 'groups', 'season_categories', 'seasons', 'clubs', 'teams'];
const lock = ['competition_rules','document_requirements','document_types','categories', 'charges', 'clubs', 'disciplinary_cases', 'files', 'groups', 'leagues',
  'match_events', 'match_reports', 'matches', 'match_statuses', 'match_status_transitions', 'payments', 'people', 'permissions',
  'referee_assignments', 'referees', 'roles', 'schedule_proposals', 'season_categories', 'season_teams',
  'seasons', 'teams', 'user_roles'];

read.push('club_season_referees','referee_availability','referee_operations','season_person_identity_snapshots','season_identity_closures','player_identity_corrections','player_identity_correction_evidence');
lock.push('club_season_referees','referee_availability','club_affiliations');
lock.push('player_identity_corrections');
read.push('referee_presentations');
read.push('guardian_consents');
read.push('referee_presentation_credentials');
read.push('player_credentials');
insert.player_credentials=['id','registration_id','season_id','photo_file_id','version','source_hash','reference_number','verification_token_hash','snapshot','image_data','generated_by','created_at','valid_until'];
lock.push('referee_presentations');
// PDGLD-147: solamente captura privada; sin escritura en resultados, clasificación o estados.
read.push('lineups','player_period_participations','match_report_syncs','event_types','standing_entries');
readColumns.standing_entries = ['id','standing_version_id','season_team_id','points','rank','score_for'];
// Portal: el backend verifica la autorización por liga y proyecta solo la copia publicada.
// La lectura anónima nunca consulta la cédula privada directamente.
insert.publications = ['league_id','season_id','type','match_id','standing_version_id','status','public_data','source_ref','created_by','reviewed_by','published_by','published_at','previous_publication_id','created_at'];
update.publications = ['status','reviewed_by','published_by','published_at','previous_publication_id','withdrawn_by','withdrawn_at','withdrawal_reason'];
read.push('match_report_corrections');
readColumns.match_report_corrections = ['id','match_report_id','previous_version','previous_values','new_values','authorized_by','reason'];
insert.match_report_corrections = ['id','match_report_id','previous_version','previous_values','new_values','authorized_by','reason'];
update.match_results = ['home_score','away_score','version','validated_by','reason'];
readColumns.standing_versions.push('status');
for (const [table, columns] of Object.entries({
  match_reports: ['id','match_id','version','status','source','captured_by','confirmed_at','draft_data','home_captain_signature_file_id','away_captain_signature_file_id'],
  match_events: ['id','event_type_id','match_report_id','season_team_id','lineup_id','outgoing_lineup_id','period_number','minute','second','description'],
  matches: ['id','number','version','season_id','starts_at','ends_at','reserved_until','deleted_at','matchday_id','group_id','stage_id','status_id','home_team_id','away_team_id','venue_id','schedule_proposal_id'],
  seasons: ['id','league_id','name','sport_id','status','start_date','end_date','version','team_registration_closed_at','competition_starts_at','closed_at'], groups: ['id','season_category_id','season_id','name'],
  season_categories: ['id','category_id','season_id','competition_rule_id','type','eligibility_pending','player_policy','hierarchy_order','competition_format','minimum_age','maximum_age','age_cutoff_date'], categories: ['id','name','league_id','sport_id'], teams: ['id','name','club_id','status','reference_number'], venues: ['id','name','league_id','code','address','features','is_active','is_league_sports_complex','owner_club_id','match_duration_minutes','buffer_minutes'],
  match_results: ['id','match_id','home_score','away_score','version'], leagues: ['id','name','is_active','timezone'], sports: ['id','code'],
  event_types: ['id','name','code','sport_id','requires_disciplinary_case'], lineups: ['id','match_report_id','registration_id','season_team_id','jersey_number','is_starter'],
  player_registrations: ['id','person_id','season_id','season_team_id','reference_number','jersey_number','status','withdrawn_at','registered_at','identity_review_status'], season_teams: ['id','team_id','club_id','season_id','season_category_id','group_id','status','enrolled_by','enrolled_at','enrollment_key','enrollment_hash'], people: ['id','first_name','paternal_surname','maternal_surname','birth_date','curp','identity_version'],
})) readColumns[table] = [...new Set([...(readColumns[table] ?? []),...columns])];
// Validación oficial: el servidor comprueba autorización y vigencia antes de actualizar.
// El entorno Preview existente requiere volver a aplicar este plan con su cuenta administradora.
readColumns.standing_versions.push('season_id','calculation_data','validated_by');
update.standing_versions = ['status','validated_by'];
readColumns.match_results.push('validated_by');
insert.match_results = ['match_id','home_score','away_score','source','validated_by','offending_team_id','reason','counts_in_standings','validated_at','version'];
insert.standing_versions = ['season_id','group_id','matchday_id','competition_rule_id','version_number','input_fingerprint','calculation_data'];
insert.standing_entries = ['standing_version_id','group_id','season_id','season_team_id','rank','played','won','drawn','lost','score_for','score_against','points'];
// PDGLD-18: inicio coordinado con reloj y acuse. No se habilita cierre oficial.
insert.match_status_history.push('created_at');
update.matches = ['status_id','version','venue_id','starts_at','ends_at','reserved_until'];
update.schedule_proposals = ['status','version','parameters'];
read.push('team_byes', 'team_reservations');
readColumns.team_byes = ['id', 'matchday_id', 'season_team_id'];
readColumns.team_reservations = ['match_id', 'season_team_id', 'time_range'];
readColumns.season_breaks.push('starts_at', 'ends_at');
readColumns.matchdays.push('start_date', 'end_date');
readColumns.match_statuses.push('name');
readColumns.matchdays.push('number');
insert.match_reports = ['id','match_id','client_id','captured_by','source','status','version','remarks','home_captain_signature_file_id','away_captain_signature_file_id','draft_data','created_at'];
update.match_reports = ['version','remarks','home_captain_signature_file_id','away_captain_signature_file_id','draft_data','status','confirmed_at'];
insert.lineups = ['id','match_report_id','registration_id','season_team_id','jersey_number','is_captain','is_starter','validated_by'];
insert.player_period_participations = ['id','lineup_id','period_number','entry_minute','exit_minute'];
insert.match_events = ['id','match_report_id','event_type_id','season_team_id','lineup_id','outgoing_lineup_id','period_number','minute','second','description'];
insert.match_report_syncs = ['id','client_id','match_report_id','user_id','base_version','status','private_payload','received_at'];
remove.push('lineups','player_period_participations','match_events');
lock.push('lineups','player_period_participations','match_report_syncs');
// PDGLD-135: lecturas y escritura de propuestas; nunca publicación ni reservas.
read.push('home_venue_assignments');
readColumns.matchdays.push('start_date','end_date');
readColumns.season_breaks.push('starts_at','ends_at','reason');
readColumns.venue_loans.push('venue_id','club_id','status','approved_by','approved_at');
export const schedulingLoanWindowColumns = Object.freeze(['requested_by','requested_windows']);
insert.schedule_proposals = ['id','season_id','matchday_id','created_by','competition_rule_id','parameters','conflicts','created_at','status','version'];
// PDGLD-176: backend de cargos, sin mutación del origen.
read.push('charge_concepts');
readColumns.billing_plans = ['id','season_id','club_id','season_team_id','charge_concept_id','amount','frequency','starts_at','ends_at','created_by'];
insert.billing_plans = ['season_id','club_id','season_team_id','charge_concept_id','amount','frequency','starts_at','ends_at','created_by'];
insert.charges = ['season_id','club_id','season_team_id','charge_concept_id','amount','currency','issued_on','due_on','period_start_date','period_end_date','billing_plan_id','created_by','version'];
update.charges = ['amount','due_on','version'];
insert.audit_logs.push('correlation_id');
lock.push('billing_plans');
read.push('billing_automation_policies');
insert.billing_automation_policies = ['id','season_id','kind','revision','enabled','amount','due_days','first_matchday','last_matchday','created_by','reason','request_hash'];
insert.charges.push('automation_source','automation_policy_id','sanction_id');
// PDGLD-178: movimientos inmutables. Son ACL del backend; RF22 sigue autorizando
// a la persona y su ámbito en cada operación y consulta de comprobantes.
insert.payments = ['id','charge_id','reference_number','amount','paid_at','method','receipt_file_id','recorded_by','external_reference','replaces_payment_id','created_at'];
insert.payment_voids = ['id','payment_id','reason','authorized_by','created_at'];
read.push('payment_submissions','billing_bank_accounts');
insert.payment_submissions=['id','charge_id','submitted_by','input_hash','amount','paid_on','external_reference','receipt_file_id','reason','created_at','status'];
update.payment_submissions=['status','reviewed_by','reviewed_at','review_reason','review_key','review_hash','payment_id'];
lock.push('payment_submissions');
insert.billing_bank_accounts=['league_id','bank','beneficiary','clabe','revision','updated_by','updated_at'];
update.billing_bank_accounts=['bank','beneficiary','clabe','revision','updated_by','updated_at'];
readColumns.competition_stages.push('format');
// Aprobación del calendario existente: materializa partidos dentro de su transacción.
insert.matches = ['season_id','group_id','matchday_id','number','home_team_id','away_team_id','venue_id','starts_at','ends_at','reserved_until','status_id','schedule_proposal_id'];
export const runtimePrivileges = Object.freeze({ read, readColumns, insert, update, remove, lock });
// Las llaves crean partidos vinculados a una fase; agregarlo después de los
// planes de programación para que ninguna configuración posterior lo sustituya.
insert.matches.push('stage_id');
// Resoluciones: solo las columnas que escribe el servicio. La autorización por
// persona, liga y separación de funciones permanece en el servidor.
insert.disciplinary_rulings = ['id','case_id','version_number','replaces_ruling_id','decided_by','issued_at','decision','reason'];
insert.sanctions = ['ruling_id','article_id','sanction_type_id','registration_id','season_team_id','starts_at','ends_at','quantity','amount','blocks_participation'];
update.disciplinary_cases = ['status'];
lock.push('disciplinary_rulings');
const literal = value => `'${value.replaceAll("'", "''")}'`;
const array = values => `ARRAY[${values.map(literal).join(',')}]::text[]`;

/** Mismo plan en provisión y mantenimiento; una desviación desconocida aborta. */
export function previewRuntimeSql() {
  const tables = read.map(table => `(${literal(table)},${array(readColumns[table] ?? [])},${array(insert[table] ?? [])},${array(update[table] ?? [])},${remove.includes(table)},${lock.includes(table)})`).join(',\n');
  return `
SET LOCAL lock_timeout = '10s';
SET LOCAL statement_timeout = '30s';
SELECT pg_advisory_xact_lock(54,2026);
DO $preview$
DECLARE spec record; p record; column_spec record; runtime_oid oid; table_oid oid; cmd text; policy_name text;
  expected_using text; expected_check text; cols text; db_note text;
BEGIN
  SELECT coalesce(shobj_description(oid,'pg_database'),'') INTO db_note FROM pg_database WHERE datname=current_database();
  IF position(${literal(PREVIEW_MARKER)} IN db_note)=0 AND NOT EXISTS (
    SELECT 1 FROM sports_management.audit_logs WHERE id='d3222026-1022-4000-8000-000000000099'
      AND table_name='demo_supabase_20261022' AND action='INSTALL'
  ) THEN RAISE EXCEPTION 'No se reconoce la instalación de pruebas'; END IF;
  IF current_user NOT IN ('postgres','supabase_admin') OR NOT (
    current_database()='postgres' OR (current_database() ~ '^pdgld48_test_[a-f0-9]{16}$'
      AND position(${literal(PREVIEW_MARKER)} IN db_note)>0
      AND EXISTS(SELECT 1 FROM pg_database WHERE datname=current_database() AND datdba=session_user::regrole))
  ) THEN RAISE EXCEPTION 'Destino de provisión de Preview no autorizado'; END IF;
  -- En fixtures, el harness verifica el destino loopback del cliente antes de
  -- escribir. inet_server_addr() es la interfaz del servidor (interna en Docker),
  -- no el host al que se conectó el cliente. El comando remoto sigue fijado al
  -- proyecto de pruebas, TLS, propietario y base postgres.
  IF EXISTS(SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE n.nspname='sports_management' AND c.relkind IN ('r','p') AND NOT c.relrowsecurity)
  THEN RAISE EXCEPTION 'La provisión exige RLS activo en todas las tablas'; END IF;
  IF NOT EXISTS(SELECT 1 FROM pg_trigger WHERE tgrelid='sports_management.club_affiliations'::regclass
    AND tgname='guard_submission_identity' AND tgenabled='O'
    AND tgfoid=to_regprocedure('sports_management.guard_affiliation_submission_identity()'))
  THEN RAISE EXCEPTION 'Falta la protección de claves de afiliación; aplique primero la migración aditiva'; END IF;
  IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname=${literal(PREVIEW_ROLE)}) THEN
    CREATE ROLE gestor_ligas_preview NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS;
  END IF;
  SELECT oid INTO runtime_oid FROM pg_roles WHERE rolname=${literal(PREVIEW_ROLE)}
    AND NOT rolsuper AND NOT rolcreatedb AND NOT rolcreaterole AND NOT rolbypassrls AND NOT rolreplication;
  IF runtime_oid IS NULL OR EXISTS(SELECT 1 FROM pg_auth_members WHERE member=runtime_oid OR roleid=runtime_oid)
  THEN RAISE EXCEPTION 'El rol de Preview debe ser limitado y sin membresías'; END IF;
  IF EXISTS(SELECT 1 FROM pg_class WHERE relowner=runtime_oid AND relnamespace='sports_management'::regnamespace)
    OR has_schema_privilege(runtime_oid,'sports_management','CREATE') OR has_schema_privilege(runtime_oid,'public','CREATE')
  THEN RAISE EXCEPTION 'Preview no debe ser propietario ni tener CREATE'; END IF;
  GRANT USAGE ON SCHEMA sports_management TO gestor_ligas_preview;
  -- No se cambia LOGIN, contraseña, atributos ni valores de conexión existentes.
  FOR spec IN SELECT * FROM (VALUES ${tables}) AS t(name,sel,ins,upd,del,locking) LOOP
    table_oid := format('sports_management.%I',spec.name)::regclass;
    -- PDGLD-23 puede incorporarse después: conceder estas lecturas solo cuando
    -- existan ambas columnas. La ausencia no habilita préstamos legados.
    IF spec.name='venue_loans' AND (SELECT count(*) FROM pg_attribute
      WHERE attrelid=table_oid AND attname=ANY(${array(schedulingLoanWindowColumns)}) AND NOT attisdropped)=2 THEN
      spec.sel := spec.sel || ${array(schedulingLoanWindowColumns)};
    END IF;
    -- Una operación autorizada al backend nunca autoriza la misma ACL a PUBLIC.
    IF EXISTS(SELECT 1 FROM pg_class c, LATERAL aclexplode(coalesce(c.relacl,acldefault('r',c.relowner))) acl
      WHERE c.oid=table_oid AND acl.grantee=0)
    THEN RAISE EXCEPTION 'PUBLIC tiene permisos de tabla en %',spec.name; END IF;
    IF EXISTS(SELECT 1 FROM pg_policy WHERE polrelid=table_oid
      AND (0=ANY(polroles) OR runtime_oid=ANY(polroles))
      AND polname NOT IN ('preview_backend_read','preview_backend_insert','preview_backend_update','preview_backend_delete','preview_backend_lock'))
    THEN RAISE EXCEPTION 'Política desconocida en %: revisar sin sobrescribir',spec.name; END IF;
    -- Validar políticas conocidas antes de normalizar sus ACL. Nunca sobrescribir
    -- una política desconocida ni ensancharla para hacer pasar las pruebas.
    FOREACH cmd IN ARRAY ARRAY['read','insert','update','delete','lock'] LOOP
      policy_name := 'preview_backend_' || cmd;
      expected_using := CASE WHEN cmd='insert' THEN NULL ELSE 'true' END;
      expected_check := CASE WHEN cmd='lock' THEN 'false' WHEN cmd IN ('insert','update') THEN 'true' ELSE NULL END;
      SELECT polcmd,polroles,polpermissive,pg_get_expr(polqual,polrelid) u,pg_get_expr(polwithcheck,polrelid) w
        INTO p FROM pg_policy WHERE polrelid=table_oid AND polname=policy_name;
      IF FOUND AND (NOT p.polpermissive OR p.polroles<>ARRAY[runtime_oid]::oid[]
        OR p.polcmd<>CASE cmd WHEN 'read' THEN 'r' WHEN 'insert' THEN 'a' WHEN 'delete' THEN 'd' ELSE 'w' END
        OR p.u IS DISTINCT FROM expected_using OR p.w IS DISTINCT FROM expected_check)
      THEN RAISE EXCEPTION 'Política distinta en %.%: revisar sin sobrescribir',spec.name,policy_name; END IF;
      IF FOUND THEN EXECUTE format('DROP POLICY %I ON sports_management.%I',policy_name,spec.name); END IF;
    END LOOP;
    -- Reemplazar solo ACL directas de las tablas expresamente revisadas.
    -- REVOKE de tabla no quita ACL por columna: retirarlas explícitamente.
    EXECUTE format('REVOKE SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER ON sports_management.%I FROM gestor_ligas_preview',spec.name);
    SELECT string_agg(quote_ident(attname),',') INTO cols FROM pg_attribute WHERE attrelid=table_oid AND attnum>0 AND NOT attisdropped;
    EXECUTE format('REVOKE SELECT (%s),INSERT (%s),UPDATE (%s),REFERENCES (%s) ON sports_management.%I FROM gestor_ligas_preview',cols,cols,cols,cols,spec.name);
    IF cardinality(spec.sel)>0 THEN
      SELECT string_agg(quote_ident(v),',') INTO cols FROM unnest(spec.sel) v;
      EXECUTE format('GRANT SELECT (%s) ON sports_management.%I TO gestor_ligas_preview',cols,spec.name);
    ELSE
      EXECUTE format('GRANT SELECT ON sports_management.%I TO gestor_ligas_preview',spec.name);
    END IF;
    EXECUTE format('CREATE POLICY preview_backend_read ON sports_management.%I FOR SELECT TO gestor_ligas_preview USING (true)',spec.name);
    IF cardinality(spec.ins)>0 THEN
      SELECT string_agg(quote_ident(v),',') INTO cols FROM unnest(spec.ins) v;
      EXECUTE format('GRANT INSERT (%s) ON sports_management.%I TO gestor_ligas_preview',cols,spec.name);
      EXECUTE format('CREATE POLICY preview_backend_insert ON sports_management.%I FOR INSERT TO gestor_ligas_preview WITH CHECK (true)',spec.name);
    END IF;
    IF cardinality(spec.upd)>0 THEN
      SELECT string_agg(quote_ident(v),',') INTO cols FROM unnest(spec.upd) v;
      EXECUTE format('GRANT UPDATE (%s) ON sports_management.%I TO gestor_ligas_preview',cols,spec.name);
      EXECUTE format('CREATE POLICY preview_backend_update ON sports_management.%I FOR UPDATE TO gestor_ligas_preview USING (true) WITH CHECK (true)',spec.name);
    ELSIF spec.locking THEN
      EXECUTE format('GRANT UPDATE (id) ON sports_management.%I TO gestor_ligas_preview',spec.name);
      EXECUTE format('CREATE POLICY preview_backend_lock ON sports_management.%I FOR UPDATE TO gestor_ligas_preview USING (true) WITH CHECK (false)',spec.name);
    END IF;
    IF spec.del THEN
      EXECUTE format('GRANT DELETE ON sports_management.%I TO gestor_ligas_preview',spec.name);
      EXECUTE format('CREATE POLICY preview_backend_delete ON sports_management.%I FOR DELETE TO gestor_ligas_preview USING (true)',spec.name);
    END IF;
    -- Fallar si PUBLIC u otra concesión deja columnas adicionales de lectura/escritura.
    FOR column_spec IN SELECT attname FROM pg_attribute WHERE attrelid=table_oid AND attnum>0 AND NOT attisdropped LOOP
      IF has_column_privilege(runtime_oid,table_oid,column_spec.attname,'SELECT') <> (cardinality(spec.sel)=0 OR column_spec.attname=ANY(spec.sel))
        OR has_column_privilege(runtime_oid,table_oid,column_spec.attname,'INSERT') <> (column_spec.attname=ANY(spec.ins))
        OR has_column_privilege(runtime_oid,table_oid,column_spec.attname,'UPDATE') <> (column_spec.attname=ANY(spec.upd) OR (spec.locking AND cardinality(spec.upd)=0 AND column_spec.attname='id'))
      THEN RAISE EXCEPTION 'Privilegios efectivos inesperados en %',spec.name; END IF;
    END LOOP;
    IF has_table_privilege(runtime_oid,table_oid,'DELETE') <> spec.del
      OR has_table_privilege(runtime_oid,table_oid,'TRUNCATE,REFERENCES,TRIGGER')
      OR has_any_column_privilege(runtime_oid,table_oid,'REFERENCES')
      OR EXISTS(SELECT 1 FROM pg_class rel CROSS JOIN LATERAL aclexplode(rel.relacl) acl
        WHERE rel.oid=table_oid AND acl.privilege_type='MAINTAIN'
          AND CASE WHEN acl.grantee=0 THEN true ELSE pg_has_role(runtime_oid,acl.grantee,'USAGE') END)
    THEN RAISE EXCEPTION 'Privilegios de tabla inesperados en %',spec.name; END IF;
    IF spec.locking AND cardinality(spec.upd)=0 AND EXISTS(SELECT 1 FROM pg_policy
      WHERE polrelid=table_oid AND polcmd IN ('w','*') AND polname<>'preview_backend_lock'
        AND (0=ANY(polroles) OR runtime_oid=ANY(polroles)))
    THEN RAISE EXCEPTION 'Otra política permite modificar una tabla de solo bloqueo: %',spec.name; END IF;
  END LOOP;
  GRANT EXECUTE ON FUNCTION sports_management.get_entity_season(text,uuid),sports_management.get_role_code(uuid),sports_management.player_participation_now() TO gestor_ligas_preview;
  GRANT EXECUTE ON FUNCTION sports_management.get_sanction_type_code(uuid) TO gestor_ligas_preview;
  GRANT EXECUTE ON FUNCTION sports_management.maintenance_has_references(text,uuid) TO gestor_ligas_preview;
  GRANT EXECUTE ON FUNCTION sports_management.referee_assignment_blockers(uuid,uuid,uuid),sports_management.referee_assignment_effective(uuid),sports_management.closed_identity_reader_block(uuid),sports_management.get_match_status_code(uuid) TO gestor_ligas_preview;
  IF has_table_privilege(runtime_oid,'public._prisma_migrations','SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
    OR has_any_column_privilege(runtime_oid,'public._prisma_migrations','SELECT,INSERT,UPDATE,REFERENCES')
  THEN RAISE EXCEPTION 'Preview tiene acceso al ledger de Prisma'; END IF;
END $preview$;`;
}

export async function provisionPreviewRuntime(client) {
  await client.query('BEGIN');
  try {
    await client.query(previewRuntimeSql());
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  }
}
