# PDGLD-161 — Suite ampliada en PostgreSQL 17

Fecha: 2026-11-30.

Comando ejecutado: `node scripts/test-discipline-isolated.mjs 17`.
Versión confirmada por SHOW server_version: PostgreSQL 17.12.
Resultado: salida 0, 15 pruebas reportadas (14 subpruebas y contenedora), cero fallos y omitidas.

Incluye decisiones, seguridad por actor/ámbito, versiones antiguas, concurrencia de operaciones y reenvíos, reversión al fallar sanción o acuse final, y referencias únicas de multa/baja sin cargos, pagos ni bajas automáticas.

Datos sintéticos y servicios reales; conexión administrativa. No acredita RLS/Preview, almacenamiento privado remoto ni recorrido de pantalla en PostgreSQL 17. El recorrido de pantalla anterior usó PostgreSQL 15.

## Preferencia actual de entorno

El usuario pidió reutilizar las bases locales y no crear más bases ni contenedores. Esta ejecución ya había arrancado antes de esa instrucción; terminó correctamente y el runner retiró su contenedor temporal. No se crearon más recursos después de la instrucción.

Inventario observado: contenedor del recorrido de disciplina en PostgreSQL 15, demo persistente en PostgreSQL 15 y base local del proyecto en PostgreSQL 15. No hay contenedor PostgreSQL 17 existente en ese inventario. Para siguientes ejecuciones, seleccionar una base local de pruebas existente y adaptar el fixture para conservar/limpiar exclusivamente sus propios registros; no ejecutar el runner creador por defecto ni inyectar fallos globales en una base de demo compartida. No cambiar la versión ni borrar datos de las bases existentes para repetir PostgreSQL 17.

Sin commit, push ni consulta de develop.
