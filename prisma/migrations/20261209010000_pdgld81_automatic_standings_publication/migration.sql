-- PDGLD-81: la tabla de posiciones se publica automáticamente al cerrar las
-- inscripciones de equipos y se actualiza con resultados oficiales. Esa copia
-- no tiene revisor ni otra persona que publique: es efecto derivado de una
-- acción ya autorizada. Las demás publicaciones conservan la separación
-- de funciones del baseline (revisor y publicador distinto de quien crea).
DO $$
DECLARE
  constraint_name text;
  dropped integer := 0;
BEGIN
  FOR constraint_name IN
    SELECT conname FROM pg_constraint
    WHERE conrelid = 'sports_management.publications'::regclass AND contype = 'c'
      AND pg_get_constraintdef(oid) LIKE '%published_by <> created_by%'
  LOOP
    EXECUTE format('ALTER TABLE sports_management.publications DROP CONSTRAINT %I', constraint_name);
    dropped := dropped + 1;
  END LOOP;
  IF dropped <> 1 THEN
    RAISE EXCEPTION 'PDGLD-81: se esperaba una restricción de autorización de publicaciones y se encontraron %', dropped;
  END IF;
END $$;

ALTER TABLE sports_management.publications
  ADD CONSTRAINT publications_published_authorization CHECK (
    status <> 'PUBLISHED' OR (
      published_by IS NOT NULL AND published_at IS NOT NULL AND (
        (reviewed_by IS NOT NULL AND published_by <> created_by)
        OR (type = 'STANDINGS' AND reviewed_by IS NULL AND published_by = created_by
            AND (public_data ->> 'automatic') = 'true')
      )
    )
  );
