# Contrato de resolución y efectos: PDGLD-27 → PDGLD-28/88

Fecha: 29/11/2026. Preparación local, pendiente de pruebas por instrucción expresa de Sergio. No acredita implementación de PDGLD-28 ni PDGLD-88.

## Productor preparado

`effects-contract.ts` define `sanctionIssuanceSchema` versión 1. Al validar o modificar una propuesta, `decideCaseForActor` conserva `issuance` dentro del acuse de `disciplinary_case_operations`, en la misma transacción de resolución, sanción e historial. El rechazo no produce sanción ni contrato de emisión.

Incluye identificadores de operación/expediente/resolución/sanción, liga y temporada, sujeto, artículo/revisión y reglamento/versión, unidad, cantidad efectivamente aplicada, inicio/fin y bloqueo. La propuesta original y la modificación permanecen separadas en el mismo acuse. No incluye evidencias ni documentos privados.

La referencia estable es `discipline:<sanctionId>:issued:v1`. Un reenvío con la misma operación y contenido recupera el acuse existente, no vuelve a crear sanción ni efecto. Otro contenido con la misma operación se rechaza. Esto reutiliza el control existente; no se ha vuelto a probar después del cambio.

`readCaseIssuanceForActor(actorId, caseId, rulingId)` entrega el contrato con autorización de consulta y vínculo de resolución/sanción. Es una función interna de servidor: el actor procede de sesión, no del cliente. No amplía la lectura de expedientes a delegados. La consulta específica del recurso de un delegado se implementará en PDGLD-88 bajo su matriz, sin exponer este expediente completo.

No es una cola ni un consumidor activo. Los campos `fulfillmentIntegration` y `appealIntegration` indican explícitamente que faltan sus historias. Los acuses anteriores o de rechazo devuelven null: no inventar un contrato histórico usando el catálogo actual. Planificar una regularización explícita si se requiere.

## Unidades y trabajo de PDGLD-28

| Unidad | Emisión actual | Consumidor pendiente |
| --- | --- | --- |
| MATCHES | Cantidad e inicio; fin nulo. | Determinar encuentros oficiales computables, registrar una unidad por partido autorizado y calcular saldo. |
| MATCHDAYS | Cantidad e inicio; fin nulo. | Determinar jornadas computables; no descontar una vez por cada partido de la misma jornada. |
| DAYS | Inicio y fin calculados según la regla explícita actual ELAPSED_24_HOURS. | Consultar el intervalo y presentar zona horaria; si la Liga requiere días civiles, versionar la política y adaptar cálculo, sin equipararlos a 24 horas. |

No se resta tiempo por el mero cierre de un encuentro. No confundir cantidad original/aplicada con saldo restante. Los bloqueos existentes consultan `sanctions` y sus fechas; un fin nulo por partidos/jornadas NO demuestra cumplimiento ni desbloqueo automático.

Reutilizar `sanction_fulfillments` y sus índices únicos existentes por `(sanction_id, match_id)` y `(sanction_id, matchday_id)`. No crear otra tabla equivalente. El índice impide duplicados de una misma unidad, pero NO basta para evitar consumir de más dos encuentros distintos en paralelo: PDGLD-28 deberá bloquear la sanción en la transacción, revalidar evento oficial y política, comprobar saldo y registrar cumplimiento con auditoría. La operación no debe aceptar ambos identificadores para una misma unidad ni descontar por captura informal.

Un reprocesamiento del mismo partido/jornada no añade otra unidad. Corrección o anulación requiere efecto compensatorio o historial de recálculo aprobado; no borrar físicamente el cumplimiento ni reescribir alineaciones históricas. Definir el modelo aditivo correspondiente con Víctor al implementar esa historia.

La consulta común para programación/alineación deberá indicar bloqueo, sujeto/ámbito, resolución, artículo/version y razón. Los consumidores existentes de programación y elegibilidad deben pasar a ese contrato; todavía no se migraron ni se duplicó su lógica en esta preparación.

## Recursos y trabajo de PDGLD-88

La presentación de un recurso no suspende la sanción por sí sola. Confirmar plazo, cómputo, autoridad revisora y efecto pendiente mediante PDGLD-69. La persona revisora debe diferir de quien sancionó incluso si usa otra cuenta/rol. Conservar la resolución original.

La decisión futura de recurso debe aportar identificador estable de decisión, versión esperada, resolución/sanción de origen, política/version y nueva resolución cuando corresponda. PDGLD-28 deberá registrar un acuse único de recálculo ligado a esa decisión dentro de la transacción; no usar un UUID nuevo en cada reintento. Recurso resuelto y nuevo efecto deben confirmar o revertirse juntos. No se implementó aún este consumidor ni su restricción de unicidad.

Notificación: contrato separado de PDGLD-83. Publicación: PDGLD-81 y campos autorizados. Ninguna se activa desde esta preparación.

## Decisiones pendientes, sin valores por defecto

Qué encuentros computan; descansos, incomparecencias, anulaciones y reprogramaciones; alcance por inscripción/equipo/categoría; cuándo empieza a contar cada unidad; plazos y efecto del recurso. El contrato de emisión no sustituye esas decisiones ni habilita el descuento ambiguo.

## Verificación diferida

No se ejecutaron pruebas, TypeScript, ESLint, migraciones ni cambios remotos. Preparar al final: emisión original/modificada/rechazada; reenvío y rollback; lectura por otro ámbito; acuse anterior sin contrato; partidos vs jornadas; concurrencia de eventos diferentes; fechas/zona horaria; corrección/anulación y recálculo de recurso una sola vez. Las últimas verificaciones corresponden a los consumidores cuando existan.

Referencias: https://victoranhernandez.atlassian.net/browse/PDGLD-28 y https://victoranhernandez.atlassian.net/browse/PDGLD-88.
