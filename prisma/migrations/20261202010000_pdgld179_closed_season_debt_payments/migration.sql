BEGIN;
-- Decisión PDGLD-179: una temporada cerrada permite liquidar adeudos
-- existentes; no permite revertir ni reemplazar pagos, ni sobrepagar.
-- Solo sustituye las dos guardas financieras. No cambia la protección
-- compartida de identidades, partidos, sanciones u otras dependencias.
CREATE FUNCTION sports_management.guard_payment_season_state() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
DECLARE target uuid; season_state text;
BEGIN
 IF TG_OP<>'INSERT' THEN
  -- Los triggers de historial inmutable siguen rechazando UPDATE/DELETE.
  IF TG_OP='DELETE' THEN RETURN OLD; ELSE RETURN NEW; END IF;
 END IF;
 IF TG_TABLE_NAME='payments' THEN target:=NEW.charge_id;
 ELSIF TG_TABLE_NAME='payment_voids' THEN
  SELECT charge_id INTO target FROM sports_management.payments WHERE id=NEW.payment_id;
 ELSE RAISE EXCEPTION 'INVALID_PAYMENT_SEASON_GUARD';
 END IF;
 SELECT s.status INTO season_state FROM sports_management.seasons s
 JOIN sports_management.charges c ON c.season_id=s.id
 WHERE c.id=target FOR SHARE OF s;
 IF season_state='CLOSED' THEN
  IF TG_TABLE_NAME='payment_voids' THEN RAISE EXCEPTION 'SEASON_CLOSED'; END IF;
  IF NEW.replaces_payment_id IS NOT NULL THEN RAISE EXCEPTION 'SEASON_CLOSED'; END IF;
 END IF;
 -- payments conserva a_lock_charge_for_payment y b_guard_manual_payment:
 -- cargo existente no cancelado, importe positivo Decimal(12,2), saldo bajo
 -- bloqueo, comprobante obligatorio, método/fecha válidos y unicidad.
 RETURN NEW;
END $$;

DROP TRIGGER dependency_read_only ON sports_management.payments;
CREATE TRIGGER dependency_read_only BEFORE INSERT OR UPDATE OR DELETE
 ON sports_management.payments FOR EACH ROW
 EXECUTE FUNCTION sports_management.guard_payment_season_state();
DROP TRIGGER dependency_read_only ON sports_management.payment_voids;
CREATE TRIGGER dependency_read_only BEFORE INSERT OR UPDATE OR DELETE
 ON sports_management.payment_voids FOR EACH ROW
 EXECUTE FUNCTION sports_management.guard_payment_season_state();
COMMIT;
