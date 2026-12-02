# PDGLD-161 — Seguridad de expedientes y evidencia

Comprobación: 2026-11-30.

## Resultado reproducible

`node scripts/test-discipline-isolated.mjs`: salida 0 en PostgreSQL 15 desechable con migraciones; 12 pruebas reportadas (11 subpruebas y contenedora), cero fallos y omitidas. Archivo ampliado: `tests/integration/disciplinary-cases.test.ts`.

## Casos comprobados contra el servicio real

- Comisión de la liga consulta y resuelve; la Comisión de otra liga no puede consultar el expediente ni descargar su evidencia.
- El capturista, aun teniendo rol de Comisión, recibe `canDecide=false` y no puede resolver su propia captura.
- Presidencia y Secretaría descargan evidencia de su liga; no acceden al detalle interno, acuses o decisiones de Comisión.
- El delegado descarga evidencia del club afectado. Otro delegado de la misma liga no puede descargarla ni enumerarla, aunque su equipo sea el rival del encuentro.
- Cuenta sin rol: consultas internas, decisiones y descargas rechazadas.
- Superadministrador no puede resolver ni descargar evidencia por su rol global.
- Cambiar directamente los identificadores de expediente/evidencia no permite descargar: expediente de otra liga, evidencia asociada a otro expediente e identificador inexistente. Los rechazos ocurren antes de leer almacenamiento.
- Cuenta desactivada: descarga rechazada.
- Desactivar al delegado durante la lectura del archivo impide entregar bytes y no registra una descarga exitosa.
- Se mantuvieron verdes las pruebas de decisiones, versiones, concurrencia y reversión.

La primera ejecución ampliada falló al preparar delegados sintéticos sin indicar su posición obligatoria. Se corrigió el fixture con PRIMARY; la ejecución final pasó sin alterar las reglas de aplicación.

## Revisión de las entradas y límites

Se inspeccionó `src/app/api/disciplinary-cases/[caseId]/evidence/[evidenceId]/download/route.ts`: obtiene identidad de sesión, verifica origen y delega al servicio probado; responde 403 a acceso denegado y usa caché privada deshabilitada. Solo exporta POST.

Las pruebas invocan servicios con identificadores directos: prueban autorización en servidor, no una navegación HTTP real por URL con cookies de sesión. Esa comprobación de extremo a extremo sigue pendiente para el recorrido final. No afirmar que se ejecutó en esta sesión.

Datos sintéticos, conexión administrativa del contenedor y almacenamiento simulado. No se comprobó RLS del rol limitado de Preview ni el almacenamiento privado remoto (pendiente para Vic). No se hizo commit, push ni consulta de develop.
