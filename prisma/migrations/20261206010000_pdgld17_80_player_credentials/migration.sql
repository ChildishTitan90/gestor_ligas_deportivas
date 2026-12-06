CREATE TABLE sports_management.player_credentials (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 registration_id uuid NOT NULL REFERENCES sports_management.player_registrations(id),
 season_id uuid NOT NULL REFERENCES sports_management.seasons(id),
 photo_file_id uuid NOT NULL REFERENCES sports_management.files(id),
 version integer NOT NULL CHECK(version>0),
 source_hash varchar(64) NOT NULL,
 reference_number text NOT NULL UNIQUE,
 verification_token_hash varchar(64) NOT NULL UNIQUE,
 snapshot jsonb NOT NULL CHECK(jsonb_typeof(snapshot)='object'),
 image_data bytea NOT NULL CHECK(octet_length(image_data)>0 AND octet_length(image_data)<=5242880),
 generated_by uuid NOT NULL REFERENCES sports_management.users(id),
 created_at timestamptz NOT NULL DEFAULT now(),
 valid_until date NOT NULL,
 UNIQUE(registration_id,version)
);
CREATE INDEX player_credentials_registration ON sports_management.player_credentials(registration_id,version DESC);
CREATE FUNCTION sports_management.keep_player_credential() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
BEGIN RAISE EXCEPTION 'PLAYER_CREDENTIAL_IMMUTABLE'; END $$;
CREATE TRIGGER immutable_player_credential BEFORE UPDATE OR DELETE ON sports_management.player_credentials FOR EACH ROW EXECUTE FUNCTION sports_management.keep_player_credential();
CREATE TRIGGER no_truncate_player_credentials BEFORE TRUNCATE ON sports_management.player_credentials FOR EACH STATEMENT EXECUTE FUNCTION sports_management.keep_player_credential();
REVOKE ALL ON sports_management.player_credentials FROM PUBLIC;
REVOKE ALL ON FUNCTION sports_management.keep_player_credential() FROM PUBLIC;
DO $$ DECLARE r text; BEGIN
 IF EXISTS(SELECT 1 FROM pg_namespace WHERE nspname='auth') THEN
  ALTER TABLE sports_management.player_credentials ENABLE ROW LEVEL SECURITY;
 END IF;
 FOREACH r IN ARRAY ARRAY['anon','authenticated','service_role'] LOOP
  IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname=r) THEN EXECUTE format('REVOKE ALL ON sports_management.player_credentials FROM %I',r); END IF;
 END LOOP;
END $$;
