BEGIN;
-- Corrección explícita de Víctor: Tesorería revisa y aplica transferencias.
-- No modifica pagos, comprobantes, solicitudes ni atribuciones históricas.
CREATE FUNCTION sports_management.install_treasury_transfer_review_permissions() RETURNS void
LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid;
BEGIN
 PERFORM pg_advisory_xact_lock(54,2026);
 IF EXISTS(SELECT 1 FROM sports_management.audit_logs WHERE id='54000000-0000-4000-8000-000000000178') THEN
  IF NOT EXISTS(SELECT 1 FROM sports_management.audit_logs WHERE id='54000000-0000-4000-8000-000000000178' AND action='INSTALL' AND table_name='seed_treasury_transfer_review') THEN RAISE EXCEPTION 'PERMISSION_INSTALLATION_CONFLICT'; END IF;
  RETURN; -- No restaurar concesiones retiradas después de esta corrección.
 END IF;
 SELECT user_id INTO actor FROM sports_management.audit_logs WHERE id='54000000-0000-4000-8000-000000000051' AND action='INSTALL' AND table_name='seed_permission_matrix';
 IF actor IS NULL THEN RETURN; END IF; -- El seed actual instala la matriz corregida.
 IF NOT EXISTS(SELECT 1 FROM sports_management.roles WHERE code='TREASURER') THEN RAISE EXCEPTION 'PERMISSION_INSTALLATION_CONFLICT'; END IF;
 PERFORM set_config('app.user_id',actor::text,true),set_config('app.reason','PDGLD-78: trasladar revisión de transferencias a Tesorería por corrección explícita de Víctor',true);
 INSERT INTO sports_management.permissions(module,action) VALUES
 ('payment-submissions','READ'),('payment-submissions','APPROVE') ON CONFLICT DO NOTHING;
 DELETE FROM sports_management.role_permissions rp USING sports_management.roles r,sports_management.permissions p
 WHERE rp.role_id=r.id AND rp.permission_id=p.id AND r.code='SECRETARY'
 AND ((p.module='payment-submissions' AND p.action IN ('READ','APPROVE')) OR (p.module='billing' AND p.action='READ'));
 INSERT INTO sports_management.role_permissions(role_id,permission_id,context_only)
 SELECT r.id,p.id,false FROM sports_management.roles r CROSS JOIN sports_management.permissions p
 WHERE r.code='TREASURER' AND p.module='payment-submissions' AND p.action IN ('READ','APPROVE')
 ON CONFLICT DO NOTHING;
 INSERT INTO sports_management.audit_logs(id,user_id,action,table_name,reason,new_data)
 VALUES('54000000-0000-4000-8000-000000000178',actor,'INSTALL','seed_treasury_transfer_review',
 'PDGLD-78: Tesorería revisa comprobantes y registra el pago aprobado, autorizado por Víctor',
 jsonb_build_object('module','payment-submissions','actions',jsonb_build_array('READ','APPROVE'),'from','SECRETARY','to','TREASURER','revokedBillingRead','SECRETARY','source','PDGLD-78'));
END $$;
REVOKE ALL ON FUNCTION sports_management.install_treasury_transfer_review_permissions() FROM PUBLIC;
-- Compatibilidad: el instalador anterior ya no puede restaurar la asignación equivocada.
CREATE OR REPLACE FUNCTION sports_management.install_payment_submission_permissions() RETURNS void
LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
BEGIN
 PERFORM sports_management.install_treasury_transfer_review_permissions();
END $$;
REVOKE ALL ON FUNCTION sports_management.install_payment_submission_permissions() FROM PUBLIC;
DO $$ DECLARE r text; BEGIN
 FOREACH r IN ARRAY ARRAY['anon','authenticated','service_role'] LOOP
  IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname=r) THEN
   EXECUTE format('REVOKE ALL ON FUNCTION sports_management.install_treasury_transfer_review_permissions() FROM %I',r);
   EXECUTE format('REVOKE ALL ON FUNCTION sports_management.install_payment_submission_permissions() FROM %I',r);
  END IF;
 END LOOP;
END $$;
SELECT sports_management.install_treasury_transfer_review_permissions();
COMMIT;
