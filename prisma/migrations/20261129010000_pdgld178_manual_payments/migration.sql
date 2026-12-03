BEGIN;
ALTER TABLE sports_management.payments
 ADD COLUMN external_reference varchar(200),
 ADD COLUMN replaces_payment_id uuid UNIQUE REFERENCES sports_management.payments(id);
-- No se inventan comprobantes ni referencias para movimientos históricos.
CREATE UNIQUE INDEX payments_receipt_file_unique ON sports_management.payments(receipt_file_id) WHERE receipt_file_id IS NOT NULL;

CREATE FUNCTION sports_management.guard_manual_payment() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
DECLARE c sports_management.charges; paid numeric; original sports_management.payments;
BEGIN
 SELECT * INTO c FROM sports_management.charges WHERE id=NEW.charge_id FOR UPDATE;
 IF c.id IS NULL OR c.voided_at IS NOT NULL THEN RAISE EXCEPTION 'CANCELLED_CHARGE'; END IF;
 IF NEW.receipt_file_id IS NULL THEN RAISE EXCEPTION 'INVALID_RECEIPT'; END IF;
 IF NEW.method NOT IN ('CASH','TRANSFER') OR (NEW.method='TRANSFER' AND length(btrim(coalesce(NEW.external_reference,'')))=0)
 THEN RAISE EXCEPTION 'INVALID_PAYMENT_METHOD'; END IF;
 IF (NEW.paid_at AT TIME ZONE 'America/Mexico_City')::date > (clock_timestamp() AT TIME ZONE 'America/Mexico_City')::date
 THEN RAISE EXCEPTION 'FUTURE_PAYMENT'; END IF;
 SELECT coalesce(sum(p.amount),0) INTO paid FROM sports_management.payments p
 WHERE p.charge_id=c.id AND NOT EXISTS(SELECT 1 FROM sports_management.payment_voids v WHERE v.payment_id=p.id);
 IF NEW.amount>c.amount-paid THEN RAISE EXCEPTION 'OVERPAYMENT'; END IF;
 IF NEW.replaces_payment_id IS NOT NULL THEN
  SELECT * INTO original FROM sports_management.payments WHERE id=NEW.replaces_payment_id;
  IF original.charge_id IS DISTINCT FROM NEW.charge_id OR NOT EXISTS(
   SELECT 1 FROM sports_management.payment_voids WHERE payment_id=original.id)
  THEN RAISE EXCEPTION 'INVALID_PAYMENT_REPLACEMENT'; END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER b_guard_manual_payment BEFORE INSERT ON sports_management.payments
 FOR EACH ROW EXECUTE FUNCTION sports_management.guard_manual_payment();

CREATE FUNCTION sports_management.lock_charge_for_payment_void() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
DECLARE target uuid;
BEGIN
 SELECT charge_id INTO target FROM sports_management.payments WHERE id=NEW.payment_id;
 PERFORM id FROM sports_management.charges WHERE id=target FOR UPDATE;
 PERFORM id FROM sports_management.payments WHERE id=NEW.payment_id FOR UPDATE;
 IF length(btrim(NEW.reason))=0 THEN RAISE EXCEPTION 'PAYMENT_REASON_REQUIRED'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER a_lock_charge_for_payment_void BEFORE INSERT ON sports_management.payment_voids
 FOR EACH ROW EXECUTE FUNCTION sports_management.lock_charge_for_payment_void();

CREATE FUNCTION sports_management.keep_payment_receipt() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
BEGIN
 IF OLD.storage_key LIKE 'payment-receipts/v1/%' THEN RAISE EXCEPTION 'PAYMENT_RECEIPT_IMMUTABLE'; END IF;
 IF TG_OP='DELETE' THEN RETURN OLD; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER keep_payment_receipt BEFORE UPDATE OR DELETE ON sports_management.files
 FOR EACH ROW EXECUTE FUNCTION sports_management.keep_payment_receipt();
REVOKE ALL ON FUNCTION sports_management.guard_manual_payment(),sports_management.lock_charge_for_payment_void(),sports_management.keep_payment_receipt() FROM PUBLIC;
COMMIT;
