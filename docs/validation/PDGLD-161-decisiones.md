# PDGLD-161 — Decisiones disciplinarias

Fecha de comprobación: 2026-11-30.

## Ejecución

Comando: `node scripts/test-discipline-isolated.mjs`.

Resultado: código de salida 0; 12 pruebas reportadas por Node (11 subpruebas y su prueba contenedora), 0 fallos, 0 omitidas. PostgreSQL 15 desechable con migraciones aplicadas; sin usar la base de demostración.

Archivo: `tests/integration/disciplinary-cases.test.ts`.
Caso añadido: `validar/modificar/rechazar conservan fuente, motivo y responsable tras cambiar catálogo`.

## Comprobaciones

- Validar conserva la cantidad original de 2 y genera una sanción.
- Modificar aplica 3, conservando la propuesta original de 2 y los límites autorizados de 1 a 4. Rechaza cero, fracciones, cantidad sin cambio y valores fuera del rango.
- Rechazar conserva la decisión y el motivo sin crear sanción; el expediente queda en análisis.
- Las tres decisiones exigen motivo y guardan al responsable en resolución y auditoría.
- Conservan referencia y versión del reglamento, artículo y revisión, y configuración original de la propuesta.
- Cambiar posteriormente el reglamento asociado a la categoría no altera la evidencia histórica de las decisiones; se vuelve a consultar el expediente para comprobarlo.
- Reenviar cada operación devuelve el acuse existente. La suite también comprueba concurrencia, permisos por actor/liga, versiones obsoletas y reversión ante un fallo de inserción de sanción.

## Alcance y pendientes

Pruebas de servicio contra PostgreSQL real, con actores, expedientes y reglamentos sintéticos. Esta ejecución usa la conexión administrativa del contenedor; no demuestra permisos del rol limitado de Preview ni RLS remoto. No es un recorrido de botones o sesiones desde la aplicación. El almacenamiento de la prueba de descarga es simulado, aunque su auditoría usa PostgreSQL.

El recorrido visual sigue pendiente hasta que se solicite. No se consultó develop, no se hizo commit ni push.
