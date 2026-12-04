ALTER TABLE sports_management.publications
  ADD COLUMN IF NOT EXISTS source_ref jsonb,
  ADD COLUMN IF NOT EXISTS previous_publication_id uuid REFERENCES sports_management.publications(id);

ALTER TABLE sports_management.publications
  ADD CONSTRAINT publications_source_ref_matches_snapshot
    CHECK (source_ref IS NULL OR source_ref = (public_data -> 'source')),
  ADD CONSTRAINT publications_previous_version_distinct
    CHECK (previous_publication_id IS NULL OR previous_publication_id <> id);

CREATE INDEX fk_publications_previous_publication_id_fkey
  ON sports_management.publications(previous_publication_id);
