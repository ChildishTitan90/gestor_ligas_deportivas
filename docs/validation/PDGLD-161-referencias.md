# PDGLD-161 — Referencias y consumidores pendientes

Fecha: 2026-11-30.

## Prueba ejecutada

Comando: `node scripts/test-discipline-isolated.mjs`.
PostgreSQL 15 desechable con migraciones. Salida 0: 15 pruebas reportadas (14 subpruebas y contenedora), cero fallos y omitidas.
Archivo: `tests/integration/disciplinary-cases.test.ts`.

Para FINE de equipo (123.45 MXN) y TEAM_WITHDRAWAL se comprobaron:
- Dos envíos simultáneos y un reenvío posterior devuelven la misma referencia; una sanción y un acuse por resolución.
- Consulta posterior y consulta del acuse recuperan el mismo contenido, sujeto, reglamento y artículo.
- Importe decimal conservado exactamente y sanción de referencia sin bloqueo de participación.
- Otro contenido con la misma operación produce conflicto; otra liga no puede recuperar la referencia.
- Rechazar no emite referencia.
- Comparación completa antes/después de charges, payments, team_withdrawals, withdrawal_decisions, withdrawal_match_effects, teams y season_teams: ningún cambio.

## Entrega pendiente por historia

| Consumidor | Trabajo que debe retomar |
| --- | --- |
| PDGLD-28 | Consumir SANCTION_ISSUED; definir unidades oficiales computables, saldo y cumplimiento por partidos/jornadas/tiempo. Bloquear la sanción y evitar doble descuento en concurrencia. Mantener historial ante correcciones. |
| PDGLD-88 | Recursos con autoridad distinta, plazo y política aprobados; conservar resolución original y coordinar recálculo atómico e idempotente con PDGLD-28. Presentar recurso no suspende automáticamente. |
| PDGLD-77 | Consumir FINE_REFERRAL mediante un escritor autorizado: definir deudor, periodo y vencimiento; usar charges.sanction_id único y acuse propio. No generar pagos automáticamente. |
| PDGLD-87 | Consumir TEAM_WITHDRAWAL_REFERRAL: documento, autoridad y fecha efectiva, simulación de efectos y aprobación versionada. Implementar idempotencia persistente antes de ejecutar bajas. |

Contratos detallados: [referencias de multa/baja](../architecture/disciplinary-referrals.md) y [vigencia y efectos](../architecture/disciplinary-effects-contract.md). Las referencias no son consumidores ni colas activas; sus estados PENDING describen la emisión y no deben reescribirse en el acuse original.

## Límites

Datos sintéticos y servicios reales sobre conexión administrativa aislada. Almacenamiento simulado en el caso de descarga de la suite. No se probó Preview/RLS remoto, navegación ni multa dirigida a jugador en este caso. Las pruebas no demuestran funcionamiento de consumidores pendientes. No se consultó develop ni se hizo commit/push.
