BEGIN;
-- Acuerdo explícito de Víctor: delegado presenta, Secretaría aprueba/aplica.
-- Un trámite pendiente no es un pago ni reserva el saldo.
CREATE TABLE sports_management.payment_submissions (
 id uuid PRIMARY KEY, charge_id uuid NOT NULL REFERENCES sports_management.charges,
 submitted_by uuid NOT NULL REFERENCES sports_management.users, input_hash text NOT NULL,
 amount numeric(12,2) NOT NULL CHECK(amount>0), paid_on date NOT NULL,
 external_reference varchar(200) NOT NULL CHECK(length(btrim(external_reference))>0),
 receipt_file_id uuid NOT NULL UNIQUE REFERENCES sports_management.files, reason text NOT NULL CHECK(length(btrim(reason))>0),
 status text NOT NULL DEFAULT 'PENDING' CHECK(status IN ('PENDING','APPROVED','REJECTED')),
 created_at timestamptz NOT NULL DEFAULT now(), reviewed_by uuid REFERENCES sports_management.users,
 reviewed_at timestamptz, review_reason text, review_key uuid UNIQUE, review_hash text,
 payment_id uuid UNIQUE REFERENCES sports_management.payments,
 CHECK((status='PENDING' AND num_nonnulls(reviewed_by,reviewed_at,review_reason,review_key,review_hash,payment_id)=0)
  OR (status<>'PENDING' AND num_nonnulls(reviewed_by,reviewed_at,review_reason,review_key,review_hash)=5
   AND length(btrim(review_reason))>0 AND ((status='APPROVED')=(payment_id IS NOT NULL))))
);
CREATE INDEX payment_submissions_charge_id_status_idx ON sports_management.payment_submissions(charge_id,status);
CREATE TABLE sports_management.billing_bank_accounts (
 league_id uuid PRIMARY KEY REFERENCES sports_management.leagues,
 bank varchar(100) NOT NULL CHECK(length(btrim(bank))>0), beneficiary varchar(180) NOT NULL CHECK(length(btrim(beneficiary))>0),
 clabe char(18) NOT NULL CHECK(clabe ~ '^[0-9]{18}$'), revision integer NOT NULL DEFAULT 1 CHECK(revision>0),
 updated_by uuid NOT NULL REFERENCES sports_management.users, updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE FUNCTION sports_management.guard_payment_submission() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'PAYMENT_SUBMISSION_IMMUTABLE'; END IF;
 PERFORM id FROM sports_management.charges WHERE id=NEW.charge_id FOR UPDATE;
 IF TG_OP='INSERT' AND NEW.status<>'PENDING' THEN RAISE EXCEPTION 'PAYMENT_SUBMISSION_IMMUTABLE'; END IF;
 IF TG_OP='UPDATE' THEN
  IF OLD.status<>'PENDING' OR NEW.status='PENDING' OR
   (to_jsonb(NEW)-ARRAY['status','reviewed_by','reviewed_at','review_reason','review_key','review_hash','payment_id']) IS DISTINCT FROM
   (to_jsonb(OLD)-ARRAY['status','reviewed_by','reviewed_at','review_reason','review_key','review_hash','payment_id'])
   THEN RAISE EXCEPTION 'PAYMENT_SUBMISSION_IMMUTABLE'; END IF;
  IF NEW.status='APPROVED' AND NOT EXISTS(SELECT 1 FROM sports_management.payments p
    WHERE p.id=NEW.payment_id AND p.charge_id=NEW.charge_id AND p.receipt_file_id=NEW.receipt_file_id
    AND p.amount=NEW.amount AND p.method='TRANSFER' AND p.recorded_by=NEW.reviewed_by
    AND p.external_reference=NEW.external_reference AND (p.paid_at AT TIME ZONE 'America/Mexico_City')::date=NEW.paid_on)
   THEN RAISE EXCEPTION 'PAYMENT_SUBMISSION_MISMATCH'; END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER guard_payment_submission BEFORE INSERT OR UPDATE OR DELETE ON sports_management.payment_submissions
 FOR EACH ROW EXECUTE FUNCTION sports_management.guard_payment_submission();
CREATE TRIGGER record_audit AFTER INSERT OR UPDATE ON sports_management.payment_submissions FOR EACH ROW EXECUTE FUNCTION sports_management.audit_change();
CREATE TRIGGER no_truncate BEFORE TRUNCATE ON sports_management.payment_submissions FOR EACH STATEMENT EXECUTE FUNCTION sports_management.prevent_history_mutation();
CREATE TRIGGER record_audit AFTER INSERT OR UPDATE ON sports_management.billing_bank_accounts FOR EACH ROW EXECUTE FUNCTION sports_management.audit_change();
REVOKE ALL ON sports_management.payment_submissions,sports_management.billing_bank_accounts FROM PUBLIC;
REVOKE ALL ON FUNCTION sports_management.guard_payment_submission() FROM PUBLIC;
DO $$ DECLARE r text; BEGIN
 IF EXISTS(SELECT 1 FROM pg_namespace WHERE nspname='auth') THEN
  ALTER TABLE sports_management.payment_submissions ENABLE ROW LEVEL SECURITY;
  ALTER TABLE sports_management.billing_bank_accounts ENABLE ROW LEVEL SECURITY;
 END IF;
 FOREACH r IN ARRAY ARRAY['anon','authenticated','service_role'] LOOP
  IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname=r) THEN EXECUTE format('REVOKE ALL ON sports_management.payment_submissions,sports_management.billing_bank_accounts FROM %I',r); END IF;
 END LOOP;
END $$;
CREATE FUNCTION sports_management.install_payment_submission_permissions() RETURNS void
LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid;
BEGIN
 PERFORM pg_advisory_xact_lock(54,2026);
 IF EXISTS(SELECT 1 FROM sports_management.audit_logs WHERE id='54000000-0000-4000-8000-000000000078') THEN
  IF NOT EXISTS(SELECT 1 FROM sports_management.audit_logs WHERE id='54000000-0000-4000-8000-000000000078' AND action='INSTALL' AND table_name='seed_payment_submission_permissions') THEN RAISE EXCEPTION 'PERMISSION_INSTALLATION_CONFLICT'; END IF;
  RETURN; -- No restaurar concesiones revocadas al repetir instalación.
 END IF;
 SELECT user_id INTO actor FROM sports_management.audit_logs WHERE id='54000000-0000-4000-8000-000000000051' AND action='INSTALL' AND table_name='seed_permission_matrix';
 IF actor IS NULL THEN RETURN; END IF; -- Base vacía: el seed usa las concesiones iniciales ampliadas.
 PERFORM set_config('app.user_id',actor::text,true),set_config('app.reason','PDGLD-78: delegado presenta y Secretaría aplica transferencia, autorizado por Víctor',true);
 INSERT INTO sports_management.permissions(module,action) VALUES
 ('payment-submissions','CREATE'),('payment-submissions','READ'),('payment-submissions','APPROVE') ON CONFLICT DO NOTHING;
INSERT INTO sports_management.role_permissions(role_id,permission_id,context_only)
 SELECT r.id,p.id,(r.code='CLUB_DELEGATE') FROM sports_management.roles r CROSS JOIN sports_management.permissions p
 WHERE p.module='payment-submissions' AND
 ((r.code='CLUB_DELEGATE' AND p.action IN ('CREATE','READ')) OR (r.code='SECRETARY' AND p.action IN ('READ','APPROVE')))
 ON CONFLICT DO NOTHING;
 INSERT INTO sports_management.audit_logs(id,user_id,action,table_name,reason,new_data)
 VALUES('54000000-0000-4000-8000-000000000078',actor,'INSTALL','seed_payment_submission_permissions',
 'PDGLD-78: ampliación explícita autorizada por Víctor',jsonb_build_object('module','payment-submissions','source','PDGLD-78'));
END $$;
REVOKE ALL ON FUNCTION sports_management.install_payment_submission_permissions() FROM PUBLIC;
SELECT sports_management.install_payment_submission_permissions();
COMMIT;
