# Referencias disciplinarias para PDGLD-77 y PDGLD-87

Productor integrado localmente el 29/11/2026 y probado en PostgreSQL 15 el 30/11/2026; consumidores pendientes. No se aplicaron migraciones ni se modificaron módulos consumidores.

## Frontera acordada

PDGLD-27 aporta la resolución y una referencia estable; PDGLD-77 crea el cargo, PDGLD-87 tramita y aprueba la baja deportiva. La Comisión no registra pagos, crea deudas directamente, desactiva equipos, libera reservas ni modifica resultados mediante esta referencia.

`src/features/discipline/referral-contract.ts` define contratos estrictos y su lector de validación. No es un endpoint ni concede autoridad. Exige resolución y sanción persistidas, expediente, liga/temporada, sujeto, reglamento/versión, artículo/revisión y fecha de emisión. Los datos deben proceder del acuse inmutable, no de la propuesta del navegador ni del catálogo actual.

Las referencias son `discipline:<sanctionId>:fine:v1` y `discipline:<sanctionId>:withdrawal:v1`. Son estables entre reintentos; no usar UUID nuevos en cada entrega. Un mismo identificador con contenido diferente requiere conflicto, no sobrescritura.

## Multas → PDGLD-77 (Víctor)

`FINE_REFERRAL`: importe como cadena decimal exacta con dos decimales y moneda MXN, sujeto PLAYER o TEAM y estado PENDING_BILLING_INTEGRATION. No contiene pago, fecha límite inventada ni destinatario de cobro inferido.

Reutilizar `charges.sanction_id`, que ya es único, y el escritor/permiso de tesorería. La sanción debe corresponder a multa y a la resolución autorizada del mismo ámbito. Crear cargo y acuse en una transacción; ante concurrencia o reenvío devolver el cargo existente tras validar contenido. Un cargo nace pendiente de pago.

Coordinar con Víctor antes de modificar su módulo:
- Servicio consumidor y autoridad para ejecutar la entrega disciplinaria.
- Mapeo de sancionado a deudor autorizado: PLAYER no equivale automáticamente a deuda del club. No deducirlo del equipo de la incidencia.
- Concepto, periodo, vencimiento y política de corrección/cancelación.
- Compatibilidad de cargos disciplinarios con los índices únicos de concepto/periodo/destinatario: dos sanciones distintas no deben confundirse ni sobrescribirse por compartir periodo.
- Comportamiento ante recurso/revocación y pagos existentes, sin borrado ni condonación implícita.

## Bajas → PDGLD-87 (Sergio)

`TEAM_WITHDRAWAL_REFERRAL`: inscripción de equipo (season_teams.id), resolución, artículo y estado PENDING_WITHDRAWAL_REVIEW. No equivale a baja aprobada ni fija fecha efectiva o efectos retroactivos.

Reutilizar `team_withdrawals.ruling_id` y `article_id`. La tabla requiere documento; no fabricar uno ni reutilizar evidencia privada como oficio oficial sin regla. PDGLD-87 debe obtener documento, autoridad por tipo y política, simular partidos/tablas/reservas afectados y confirmar la versión antes de ejecutar. La aprobación voluntaria por Presidencia no implica autoridad automática para una baja disciplinaria.

La tabla no declara unicidad de ruling_id: preparar protección persistente de idempotencia por origen/inscripción o acuse al implementar esa UH, coordinando migración/permisos. El string de referencia por sí solo no impide dos bajas. La ejecución y auditoría deben ser atómicas. Conservar la resolución original y no sustituir el trámite deportivo por desactivación administrativa de PDGLD-121.

## Productor integrado en PDGLD-160 (probado en servidor)

`decideCaseForActor` admite FINE y TEAM_WITHDRAWAL desde reglas/artículos aprobados. Solo deriva cuando `blocksParticipation=false`: una multa o propuesta de baja no bloquea por sí sola. Si la regla exige otro efecto adicional, permanece EFFECT_PENDING para no omitirlo silenciosamente. La modificación de cantidad no aplica a importes ni a bajas.

Al validar, guarda resolución, sanción de origen y `new_data.referral` en el acuse `audit_logs` de `disciplinary_case_operations`, en una única transacción. El importe se conserva como Decimal en la sanción y cadena exacta en la referencia. El rechazo no produce referencia. `RESOLVED` significa decisión disciplinaria emitida, no cargo o baja ejecutados.

El acuse tiene id igual a operationId/rulingId; `entity_id` es caseId. El reenvío con la misma operación y contenido devuelve la referencia persistida; contenido distinto se rechaza. `readCaseReceiptForActor` y `readCaseReferralForActor` permiten recuperarla con los permisos privados existentes. El historial también la muestra. No se creó cola, envío remoto, cargo, pago ni registro en team_withdrawals.

## Instrucciones para quien retome PDGLD-77/87

1. Consumir el formato `disciplinaryReferralSchema` y conservar reference/sanctionId/rulingId/caseId; no generar otra referencia en un reintento.
2. El origen confiable es el acuse persistido, no JSON del navegador. Verificar relaciones, ámbito y política vigente para ejecutar el trámite. No entregar a Tesorería el expediente privado completo. El lector actual requiere permisos de consulta de disciplina; el consumidor debe implementar su acceso mínimo con su propio permiso, sin conceder permisos generales a tesorería por conveniencia.
3. PDGLD-77: implementar el adaptador en su módulo con destinatario, vencimiento y periodo aprobados, reutilizando el escritor de cargos y `charges.sanction_id` único. No registrar pagos. Revisar la colisión entre dos multas distintas del mismo concepto/periodo.
4. PDGLD-87: usar resolución y artículo como sustento, obtener documento/autoridad/fecha efectiva, simular efectos y confirmar una operación idempotente. No usar la desactivación administrativa como baja deportiva.
5. Registrar acuse del consumidor separado del acuse de origen. No editar la auditoría original para cambiar su estado; consultar el cargo/trámite enlazado para mostrar ejecución. `PENDING_*` en la referencia describe su estado al emitirla, no un estado mutable del consumidor.
6. Si falla el consumidor, reintentar esa referencia sin emitir otra resolución. Si cambia o se revoca la sanción, aplicar contrato de corrección/recurso con historial; no borrar el origen. Para resoluciones antiguas sin referencia, regularización explícita: no inferir reglas históricas del catálogo actual.
7. Ejecutar las comprobaciones de cada consumidor antes de dar por terminada la integración. Las pruebas del productor no demuestran ejecución de cargos ni bajas.

## Verificación del productor y pendientes

El 30/11/2026 pasó la suite aislada: 15 pruebas reportadas, cero fallos. Se verificaron FINE de equipo por 123.45 MXN y TEAM_WITHDRAWAL, referencia única en reenvíos simultáneos/secuenciales, lectura persistida, rechazo sin referencia, conflicto de contenido y denegación de otra liga. Se compararon las tablas completas de cargos, pagos, bajas y equipos antes y después, sin cambios. Véase [evidencia](../validation/PDGLD-161-referencias.md). No demuestra todavía multas a jugadores, Preview/RLS ni recorrido visual. No se ejecutaron TypeScript ni ESLint en esta comprobación. Con consumidores disponibles quedan: importe exacto, ámbito ajeno, sanción/resolución discordante, referencia repetida, dos multas distintas del mismo periodo, rollback, recurso/revocación, baja sin documento/autoridad, simulación sin efectos y aprobación obsoleta. Comprobar ausencia de escrituras a pagos y de bajas automáticas desde Comisión.

Fuentes consultadas: [PDGLD-77](https://victoranhernandez.atlassian.net/browse/PDGLD-77), [PDGLD-87](https://victoranhernandez.atlassian.net/browse/PDGLD-87), `prisma/schema.prisma`, `src/features/billing/server/service.ts` y `src/features/discipline/server/cases.ts`.
