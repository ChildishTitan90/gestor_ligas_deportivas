# PDGLD-161 — Consistencia de decisiones

Fecha: 2026-11-30.

## Ejecución

Comando: `node scripts/test-discipline-isolated.mjs`.
PostgreSQL 15 desechable con migraciones. Salida 0, 14 pruebas reportadas por Node (13 subpruebas y contenedora), cero fallos y omitidas.
Archivo: `tests/integration/disciplinary-cases.test.ts`.

## Evidencia

- Versión antigua del expediente: STALE, sin sobreescribir la decisión guardada.
- Cambio de versión de cédula tras preparar la propuesta: STALE, sin resolución nueva.
- Mismo envío simultáneo: una resolución, una sanción y mismo acuse; uno de los envíos se reconoce como repetido.
- Dos operaciones distintas concurrentes sobre la misma versión (rechazos con motivos distintos): exactamente una se guarda, la otra recibe STALE; se conserva el motivo ganador, una versión y un acuse. Repetir la perdedora tampoco modifica el expediente.
- Reutilizar el identificador de operación con otro motivo: OPERATION_CONFLICT.
- Fallo inyectado al insertar la sanción: resolución revertida y expediente abierto.
- Nuevo caso de fallo tardío al insertar el acuse, después de crear resolución, sanción y actualizar estado: se revierten resolución, sanción, estado, versión y todas las entradas de auditoría de esa transacción. No existe acuse de éxito.
- Retirar el fallo permite reenviar exactamente la misma operación: se guarda una vez; el siguiente reenvío devuelve el resultado existente sin duplicar sanción ni historial.

## Alcance

Servicios reales y transacciones PostgreSQL con datos sintéticos. La carrera de operaciones diferentes se lanzó mediante Promise.allSettled; la carrera de reenvíos idénticos usa Promise.all. No es una prueba de carga ni una comprobación desde navegador. Conexión administrativa aislada, sin demostrar RLS de Preview. El recorrido de sesiones queda para el final. No se consultó develop ni se hizo commit o push.
