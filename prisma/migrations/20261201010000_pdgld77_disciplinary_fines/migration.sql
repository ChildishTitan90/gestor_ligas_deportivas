BEGIN;
-- La identidad de una multa es charges.sanction_id (UNIQUE desde el baseline).
-- Dos sanciones diferentes pueden coincidir en destinatario, concepto y periodo.
DROP INDEX sports_management.charges_club_business_period;
DROP INDEX sports_management.charges_team_business_period;
CREATE UNIQUE INDEX charges_club_business_period ON sports_management.charges
 (season_id,club_id,charge_concept_id,period_start_date,period_end_date)
 WHERE club_id IS NOT NULL AND automation_source IS NULL AND sanction_id IS NULL;
CREATE UNIQUE INDEX charges_team_business_period ON sports_management.charges
 (season_id,season_team_id,charge_concept_id,period_start_date,period_end_date)
 WHERE season_team_id IS NOT NULL AND automation_source IS NULL AND sanction_id IS NULL;
ALTER TABLE sports_management.charges ADD CONSTRAINT charges_sanction_single_origin
 CHECK (sanction_id IS NULL OR (billing_plan_id IS NULL AND automation_source IS NULL));
COMMIT;
