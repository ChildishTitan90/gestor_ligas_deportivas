# Multas disciplinarias en Tesorería · PDGLD-27 → PDGLD-77

Integración del 1 de diciembre de 2026 en feat/PDGLD-78-pagos-manuales. Productor: PDGLD-27, integrado desde origin/develop 0c6e7ca. No registra pagos ni concede permisos financieros a la Comisión.

## Autoridad y destinatario

Tesorería consume FINE_REFERRAL versión 1 desde el acuse inmutable de disciplinary_case_operations. No recibe la propuesta, evidencia ni descripción privada del expediente. El navegador envía resolutionId; el servidor carga la resolución, sanción y referencia persistida y comprueba identidad, liga, temporada y destinatario con billing CREATE. No amplía los permisos de consulta de disciplina para Tesorería.

Decisión expresa de Víctor en este chat: una multa TEAM se cobra al equipo sancionado; una multa PLAYER se cobra al club de la inscripción sancionada. La inscripción se obtiene desde sanctions.registration_id → player_registrations → season_teams.club_id, conservando la pertenencia histórica e inmutable. No se usa el club actual de la persona ni se permite elegir otro deudor desde el navegador.

El importe MXN procede del acuse y debe coincidir con sanctions.amount, mediante Decimal. La captura lo muestra de solo lectura; el servidor rechaza alteraciones. Periodo, vencimiento y motivo los captura Tesorería con el contrato existente. Una multa es única, nunca un plan semanal.

## Resolución admisible

Se comprueban caseId/rulingId/sanctionId, actor del acuse, artículo y reglamento/version, temporada/liga, fecha de emisión, sujeto, tipo FINE y ausencia de bloqueo deportivo. El acuse y la sanción deben ser coherentes y la resolución debe ser la última del expediente, emitida por validación/modificación. OPEN/UNDER_ANALYSIS, propuestas rechazadas, referencias antiguas ausentes y contratos inconsistentes no autorizan deuda. Los artículos aprobados conservan su versión; un reglamento posterior no sustituye el importe de una sanción anterior.

Se bloquea una emisión nueva si hay suspensión explícita del recurso o una decisión MODIFY/REVOKE. Un recurso sin suspensión no se convierte por sí solo en suspensión. El flujo completo de recursos/cancelación sigue siendo PDGLD-88: esta integración no perdona, borra ni revierte cargos ya emitidos, especialmente con pagos. Los acuses existentes siguen consultables; no afirman que una revisión disciplinaria haya eliminado deuda.

## Transacción, identidad y auditoría

Se reutilizan executeBillingCommand, insertCharge, charges.sanction_id UNIQUE y BILLING_OPERATION. La operación toma el bloqueo RF22, conserva la clave de intención, bloquea el expediente como decideCaseForActor, vuelve a validar el origen y usa el bloqueo existente del destinatario. Cargo y acuse confirman o revierten juntos. El trigger de cargos conserva la auditoría de la entidad; el acuse del productor no se modifica.

La referencia estable es discipline:<sanctionId>:fine:v1. Repetir el mismo payload recupera el mismo acuse; otra clave con la misma sanción y términos recupera el mismo cargo. Un contenido diferente con la misma clave se rechaza. Cambiar los términos de una sanción ya cobrada genera FINE_ALREADY_CHARGED, sin otra deuda. El importe de un cargo disciplinario no se modifica desde Tesorería.

La migración aditiva 20261201010000_pdgld77_disciplinary_fines excluye sanction_id no nulo de los dos índices por concepto/periodo/destinatario. Dos sanciones diferentes pueden coincidir en periodo sin confundirse. Conserva el UNIQUE de sanction_id y las restricciones de cargos manuales/automáticos anteriores; impide combinar una sanción con plan u origen automático. No crea tablas, ledger alternativo ni infraestructura.

Los futuros escritores de recursos deben compartir el bloqueo del expediente antes de cambiar su exigibilidad. Las tablas de sanciones y auditoría existentes permanecen inmutables. Ningún consumidor debe corregirlas para cambiar un cargo ni inventar un acuse para una resolución histórica sin referencia.

## Preview, Production y Docker

Antes de migrar, comprobar que no existen charges con sanction_id y billing_plan_id/automation_source simultáneos. Si existen, detener el despliegue y revisar su origen, sin borrar ni regularizar datos automáticamente.

La migración no modifica RLS ni grants. El plan del backend en scripts/preview/runtime-plan.mjs necesita INSERT de charges.sanction_id, sin UPDATE de esa columna; SELECT mínimo de appeals(id,ruling_id,suspends_sanction) y appeal_decisions(appeal_id,outcome). Son privilegios de conexión privada, no roles de usuarios, y mantienen la autorización RF22 en servidor. El perfil limitado y RLS se verifican con PostgreSQL desechable. Antes de habilitar en Preview/Production, aplicar/verificar ese plan mediante el procedimiento administrativo existente y el despliegue manual de migraciones; nunca conceder acceso público o ejecución financiera a Comisión para resolver un fallo de ACL.

Docker conserva RLS deshabilitado por decisión del proyecto. No se ejecutan pruebas ni SQL contra Supabase de producción. No se generan resoluciones locales ficticias para presentarlas como decisiones oficiales.
