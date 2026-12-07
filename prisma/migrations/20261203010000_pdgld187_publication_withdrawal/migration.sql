ALTER TABLE sports_management.publications
  ADD COLUMN withdrawn_by uuid REFERENCES sports_management.users(id),
  ADD COLUMN withdrawn_at timestamptz,
  ADD COLUMN withdrawal_reason text,
  ADD CONSTRAINT publications_manual_withdrawal_complete CHECK (
    (withdrawn_by IS NULL AND withdrawn_at IS NULL AND withdrawal_reason IS NULL)
    OR (status = 'WITHDRAWN' AND withdrawn_by IS NOT NULL AND withdrawn_at IS NOT NULL
        AND withdrawal_reason IS NOT NULL AND length(btrim(withdrawal_reason)) BETWEEN 10 AND 1000)
  );

CREATE INDEX fk_publications_withdrawn_by_fkey
  ON sports_management.publications(withdrawn_by);
