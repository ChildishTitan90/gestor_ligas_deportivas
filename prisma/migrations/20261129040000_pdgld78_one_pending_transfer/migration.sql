BEGIN;
-- Un solo comprobante en revisión por cargo. Los anteriores conservan su historial.
-- Si una base antigua contiene duplicados PENDING, deben revisarse antes de aplicar;
-- esta migración no rechaza ni elimina comprobantes para resolverlos automáticamente.
CREATE UNIQUE INDEX payment_submissions_one_pending_per_charge
 ON sports_management.payment_submissions(charge_id) WHERE status='PENDING';
COMMIT;
