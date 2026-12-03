import assert from 'node:assert/strict';
import test from 'node:test';
import { runtimePrivileges } from '../preview/runtime-plan.mjs';

test('PDGLD-27: resolución y anexos usan permisos mínimos del backend Preview', () => {
  assert.deepEqual(runtimePrivileges.readColumns.case_evidence, ['id','case_id','file_id']);
  assert.ok(runtimePrivileges.readColumns.disciplinary_rulings.includes('reason'));
  assert.ok(runtimePrivileges.readColumns.sanctions.includes('quantity'));
  assert.deepEqual(runtimePrivileges.insert.disciplinary_rulings,
    ['id','case_id','version_number','replaces_ruling_id','decided_by','issued_at','decision','reason']);
  assert.deepEqual(runtimePrivileges.update.disciplinary_cases, ['status']);
  assert.equal(runtimePrivileges.remove.includes('case_evidence'), false);
  assert.equal(runtimePrivileges.remove.includes('disciplinary_rulings'), false);
});

test('PDGLD-77: mandatos solo de lectura/alta y origen de cargos inmutable', () => {
  assert.ok(runtimePrivileges.read.includes('billing_automation_policies'));
  assert.ok(runtimePrivileges.insert.billing_automation_policies.includes('request_hash'));
  assert.equal(runtimePrivileges.update.billing_automation_policies, undefined);
  assert.equal(runtimePrivileges.remove.includes('billing_automation_policies'), false);
  assert.ok(runtimePrivileges.insert.charges.includes('automation_source'));
  assert.ok(runtimePrivileges.insert.charges.includes('automation_policy_id'));
  assert.ok(runtimePrivileges.insert.charges.includes('sanction_id'));
  assert.deepEqual(runtimePrivileges.update.charges, ['amount', 'due_on', 'version']);
  assert.deepEqual(runtimePrivileges.insert.matches, ['season_id','group_id','matchday_id','number','home_team_id','away_team_id','venue_id','starts_at','ends_at','reserved_until','status_id','schedule_proposal_id','stage_id']);
  // La fase se fija al crear el partido; no puede modificarse después.
  assert.equal(runtimePrivileges.update.matches.includes('stage_id'), false);
});

test('PDGLD-178: el backend agrega movimientos y reversiones sin poder reescribirlos', () => {
  assert.deepEqual(runtimePrivileges.insert.payments, ['id','charge_id','reference_number','amount','paid_at','method','receipt_file_id','recorded_by','external_reference','replaces_payment_id','created_at']);
  assert.deepEqual(runtimePrivileges.insert.payment_voids, ['id','payment_id','reason','authorized_by','created_at']);
  for (const table of ['payments', 'payment_voids']) {
    assert.equal(runtimePrivileges.update[table], undefined);
    assert.equal(runtimePrivileges.remove.includes(table), false);
  }
});

test('PDGLD-107: Preview puede insertar cargo y vigencia, sin editar ni eliminar asignaciones', () => {
  assert.deepEqual(runtimePrivileges.insert.user_roles, [
    'user_id', 'role_id', 'league_id', 'club_id', 'starts_at', 'delegate_position', 'ends_at',
  ]);
  assert.equal(runtimePrivileges.update.user_roles, undefined);
  assert.equal(runtimePrivileges.remove.includes('user_roles'), false);
  assert.equal(runtimePrivileges.insert.user_roles.includes('ends_at'), true);
});

test('PDGLD-118: altas y mantenimiento usan columnas explícitas, sin permisos adicionales de asignaciones', () => {
  assert.ok(runtimePrivileges.insert.users.includes('maintenance_revision'));
  assert.deepEqual(runtimePrivileges.update.users, [
    'password_hash', 'must_change_password', 'failed_login_attempts', 'locked_until', 'version',
    'username', 'email', 'is_active', 'maintenance_revision', 'email_verified_at', 'admin_reset_expires_at', 'admin_reset_consumed_at',
  ]);
  assert.deepEqual(runtimePrivileges.update.sessions, ['revoked_at', 'last_activity_at', 'expires_at', 'mfa_state', 'mfa_expires_at']);
  assert.deepEqual(runtimePrivileges.insert.audit_logs, ['id','user_id','action','table_name','entity_id','previous_data','new_data','reason','occurred_at','correlation_id']);
  assert.equal(runtimePrivileges.update.audit_logs, undefined);
  assert.equal(runtimePrivileges.update.roles, undefined);
  assert.equal(runtimePrivileges.update.user_roles, undefined);
});

test('PDGLD-118: correo pendiente tiene ACL mínimas; recuperación usa ACL por columna sin borrar ni reescribir el hash', () => {
  assert.ok(runtimePrivileges.read.includes('account_email_changes'));
  assert.deepEqual(runtimePrivileges.update.account_email_changes,
    ['status','used_at','confirmation_delivery','previous_notice_delivery','completion_notice_delivery']);
  assert.equal(runtimePrivileges.remove.includes('account_email_changes'),false);
  assert.deepEqual(runtimePrivileges.readColumns.password_resets,['id','user_id','token_hash','created_at','expires_at','used_at']);
  assert.deepEqual(runtimePrivileges.update.password_resets,['used_at']);
  assert.deepEqual(runtimePrivileges.insert.password_resets,['id','user_id','token_hash','created_at','expires_at']);
  assert.equal(runtimePrivileges.remove.includes('password_resets'), false);
});

test('PDGLD-32 y PDGLD-23 conservan juntos recuperación y préstamos de cancha', () => {
  assert.deepEqual(runtimePrivileges.insert.password_resets,
    ['id','user_id','token_hash','created_at','expires_at']);
  assert.deepEqual(runtimePrivileges.update.password_resets, ['used_at']);
  assert.deepEqual(runtimePrivileges.insert.venue_loans,
    ['id', 'season_id', 'club_id', 'venue_id', 'letter_file_id', 'requested_by', 'request_hash', 'requested_windows', 'status', 'owner_decision_required']);
  assert.deepEqual(runtimePrivileges.update.venue_loans,
    ['status', 'reviewed_by', 'reviewed_at', 'review_reason', 'approved_by', 'approved_at', 'owner_decision', 'owner_reviewed_by', 'owner_reviewed_at', 'owner_review_reason']);
});


test('PDGLD-32: limpieza solo de cuotas, sin borrar recuperaciones ni cambiar sus hashes', () => {
  assert.ok(runtimePrivileges.read.includes('password_recovery_budgets'));
  assert.deepEqual(runtimePrivileges.insert.password_recovery_budgets, ['bucket_key','window_start','hits']);
  assert.deepEqual(runtimePrivileges.update.password_recovery_budgets, ['window_start','hits']);
  assert.ok(runtimePrivileges.remove.includes('password_recovery_budgets'));
  assert.equal(runtimePrivileges.remove.includes('password_resets'), false);
  assert.equal(runtimePrivileges.update.password_resets.includes('token_hash'), false);
});

test('PDGLD-33 y liguilla: Preview conserva ambos recorridos sin ampliar mutaciones de identidad', () => {
  for (const table of ['mfa_factors', 'mfa_recovery_codes', 'competition_stages', 'brackets', 'bracket_matches']) {
    assert.ok(runtimePrivileges.read.includes(table));
    assert.ok(runtimePrivileges.insert[table].length > 0);
    assert.equal(runtimePrivileges.remove.includes(table), false);
  }
  assert.deepEqual(runtimePrivileges.update.mfa_recovery_codes, ['consumed_at']);
  assert.equal(runtimePrivileges.update.mfa_factors.includes('user_id'), false);
  assert.ok(runtimePrivileges.update.mfa_factors.includes('pending_secret'));
  assert.ok(runtimePrivileges.update.mfa_factors.includes('blocked_until'));
  assert.deepEqual(runtimePrivileges.update.brackets, ['winner_id','team_a_id','team_b_id']);
  assert.equal(runtimePrivileges.update.bracket_matches, undefined);
  assert.equal(runtimePrivileges.update.competition_stages, undefined);
  assert.equal(runtimePrivileges.update.matches.includes('stage_id'), false);
});
