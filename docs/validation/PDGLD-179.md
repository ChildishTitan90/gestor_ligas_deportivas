# PDGLD-179 · Aceptación de pagos manuales

02/12/2026 · Rama `feat/PDGLD-78-pagos-manuales`, base `0c6e7ca` (PDGLD-27 integrado). Fetch inicial de `origin/develop`: 0/0. Se conservan los cambios y correcciones de PDGLD-177/178. Sin commit, push, merge, cambios de Jira, producción ni base habitual.

## Regla confirmada y cambios

Una temporada cerrada permite **pagar únicamente el adeudo pendiente de un cargo existente**, hasta su saldo. No admite correcciones/reversiones de pagos. Se conserva consulta, historial y conciliación de intenciones ya confirmadas. La autorización y el bloqueo de saldo cero siguen siendo de servidor.

- Servicio: cierre comprobado en preflight y dentro de la transacción de corrección; cargo cancelado rechazado antes de consultar Storage. No se cambian permisos humanos.
- Migración nueva `20261202010000_pdgld179_closed_season_debt_payments`: sustituye únicamente las dos guardas de dependencia financiera. El baseline bloqueaba también liquidar un adeudo cerrado. La excepción conserva bloqueo de cargo, Decimal, tope de saldo, comprobantes y unicidad; prohíbe reversión/reemplazo cerrado incluso por SQL. No altera migraciones anteriores ni borra datos.
- Interfaz: explica el bloqueo de correcciones en temporada cerrada y refresca capacidades tras ese rechazo. Conserva FormDialog, SelectField, ProcessSteps, captura y consulta de incertidumbre; no reconstruye las vistas aprobadas.
- El recorrido detectó una carrera después del acuse: podía abrirse el siguiente pago mientras `router.refresh()` aún mostraba el saldo anterior. Ahora las nuevas operaciones esperan a que la lectura incorpore el pago/reversión confirmado; se explica la actualización y se permite volver a solicitarla. La validación de saldo en servidor no se modifica.
- `tests/integration/manual-payment-acceptance.mjs`: criterios SQL/HTTP, fallos inyectados y Storage de pruebas real. `tests/e2e/manual-payment-journey.mjs`: recorrido con sesión real, 1000/300/700, saldo, reversión, doble clic y respuesta perdida después del commit.
- Se reutilizan `payments-smoke.test.mjs`, `payment-submission-journey.mjs`, autorización y la matriz de cargos/multas. Se retira la generación de capturas de los recorridos de cargos utilizados en esta entrega.
- El runner crea PostgreSQL sin volúmenes, reconstruye migraciones y aplica ACL/RLS del perfil privado `gestor_ligas_preview`. `UPDATE(id)` permite bloquear filas; no permite modificar importes y la guarda SQL mantiene inmutable el historial.

## Comandos y CI

```powershell
npm run test:payments -- --postgres=15
npm run test:payments -- --postgres=17
npm run test:billing -- --postgres=15
npm run test:billing -- --postgres=17
npm run test:billing-ui
npm run typecheck
npm run lint
npm run test:ci # Linux: el workflow utiliza sh y pruebas de enlaces simbólicos
```

`test:payments` incluye la regresión del motor de autorización en otra base propia del mismo contenedor desechable, sin heredar la matriz RF22 de los recorridos. Se conserva la configuración original de sus pruebas y sus aserciones; no se conceden permisos para hacerlas pasar. Para depurar solo los criterios nuevos: `npm run test:payments -- --postgres=15 --manual-only`; CI ejecuta el recorrido completo, sin esa opción. La espera de PostgreSQL comprueba TCP, evitando confundir el servidor transitorio de inicialización de Docker con el servidor definitivo.

Storage requiere exclusivamente el proyecto de pruebas `loaztwwpwsaqzdtdtvvj`, bucket privado `comprobantes-pagos`, límite 10 MiB y PDF/JPEG/PNG. En local el runner toma solo sus tres variables de `.env.local`; nunca toma conexiones SQL de ese archivo. Los PDFs/PNG ficticios se generan en memoria y se retiran únicamente los objetos de la ejecución, incluidos pendientes sin metadata. No se generan screenshots, videos, archivos PDF, volcados ni grandes logs en el repositorio.

Se observaron respuestas inciertas transitorias de Storage real durante el desarrollo. Las subidas de preparación permiten un único reenvío explícito con la misma intención/bytes, comprobando cero pagos/acuses financieros previos y una metadata final. No se reintentan automáticamente escrituras financieras ni se omiten fallos: los escenarios de fallo inyectado comprueban su UNCERTAIN original sin este helper. Tras interrumpir una ejecución se retiraron 19 claves exactas acreditadas por cargo propio, actor, ID de objeto y SHA-256; no se borraron prefijos completos.

El workflow real añade `test:payments` a `billing` PostgreSQL 15/17. Falta de credencial o fallo de suite impiden pasar `CI listo para integrar`; no hay omisión ni `continue-on-error`. El secreto de Actions **`SUPABASE_TEST_STORAGE_SERVER_KEY`** ya se configuró al atender la revisión del PR #78, desde la clave local del proyecto de pruebas validado, cifrada con la clave pública de GitHub. La API confirmó el guardado y su metadata; nunca se imprimió el valor. Sigue pendiente la corrida remota con la corrección de esquema publicada.

## Evidencia y límites

Corridas completas finales: **pagos 18/18 y motor de autorización 12/12 por versión**, con PostgreSQL **15.19 / 17.12**. Los 18 incluyen 17 subcasos y su contenedor; la regresión de transferencias/tarjeta y el recorrido inicial se ejecutan dentro de ese contenedor, sin contarlos como tests unitarios adicionales. Duración de aceptación completa: ~205 s / ~187 s, más preparación y autorización. Ambas corridas reconstruyeron todas las migraciones, incluida la nueva excepción de cierre, y terminaron con retirada de recursos propios.

Node 24.9.0, Next 16.4.6, React 19.3.0, Prisma Client 7.10.1, Chrome headless instalado. Presentación/hidratación aislada: 1/1; controles CI Linux: 104/104, incluida propagación del fallo/cancelación/omisión al check requerido. Typecheck aprobado. Lint: 0 errores, 20 advertencias preexistentes en fixtures disciplinarias.

| Criterio | Estado PostgreSQL 15/17 | Evidencia concreta |
| --- | --- | --- |
| 1. Parcial/total, precisión y límites | Cumplido | 1000.00−300.00=700.00; −700.00=0.00; 0.30−0.10−0.20=0.00; máximo 9999999999.99 y límites inválidos. SQL y consumidor Decimal. |
| 2. Importe, fechas y comprobantes inválidos | Cumplido | POST real rechaza cero/negativos/precisión/exponente, fecha inexistente/futura, transferencia sin referencia, evidencia ausente/dañada/MIME falso/>10 MiB. |
| 3. Misma intención | Cumplido | Dos POST simultáneos, un pago, un acuse y un evento de inserción; consulta/reenvío recuperan el mismo resultado. |
| 4. Clave con contenido distinto | Cumplido | Motivo alterado produce OPERATION_KEY_REUSED explícito; el movimiento original se conserva. |
| 5. Concurrencia y sobrepago | Cumplido | Dos claves de 700.00 sobre 1000.00: una confirma, otra BALANCE_CHANGED; PostgreSQL paga 700.00 y conserva 300.00. 300.01 se rechaza. |
| 6. Respuesta perdida tras commit | Cumplido | Chrome descarta la respuesta real después del commit, consulta la intención y recupera el acuse; un único pago. |
| 7. Reemplazo/reversión | Cumplido | 300.00→250.00 atómico; original íntegro, autor, motivo, vínculo y archivo descargable. Dos reversiones concurrentes producen un único efecto. También reversión desde Chrome. |
| 8. Fallos parciales y archivos | Cumplido | Fallo final de auditoría y entre reversión/reemplazo revierte dinero/efectos. PUT confirmado con INSERT de metadata fallido deja objeto recuperable; mismo UUID y limpieza final. |
| 9. Autorización directa | Cumplido | Otra liga, delegado, GUEST, Comisión y sin sesión: POST de dinero/upload y GET privado rechazados 403/401. Secretaría cubierta por regresión de transferencias. |
| 10. Privacidad del delegado | Cumplido | Consulta propia con importe/saldo; HTML/Flight sin referencia bancaria privada, ID de archivo manual ni clave Storage; descarga financiera denegada. |
| 11. UUID y destinatario manipulados | Cumplido | Archivo de otra intención/cargo, cargo de otra liga y campos actorId/recipient rechazados; sin nueva deuda/pago ni documentos ajenos. |
| 12. Pagos, inactivos y cierre | Cumplido | Cargo pagado no admite otro pago ni modificación. Inactivo conserva consulta histórica y bloquea escritura. Cierre activo real con fecha/historial: liquida deuda, rechaza corrección/reversión API y SQL. |
| 13. Sobrepagos y cancelación | Cumplido dentro de la política | Sobrepago y cargo cancelado rechazados. No se habilitan saldos a favor, devoluciones ni cancelaciones de deuda cobrada; esas extensiones permanecen pendientes. |

Fuentes de evidencia ejecutables: `manual-payment-acceptance.mjs`, `manual-payment-journey.mjs`, `payments-smoke.test.mjs` y `payment-submission-journey.mjs`. La regresión de cargos/multas aprobó 31/31 en cada versión antes de la migración nueva; las corridas completas finales de pagos reconstruyeron también esa migración en ambas versiones y probaron los pagos, saldo, correcciones y bloqueo de cargos correspondientes.

Se distinguen pruebas con backend/BD/Storage reales de la presentación aislada con datos sintéticos. El corte de respuesta se inyecta **después** de recibir el resultado del commit real; no simula un pago persistido. Los pagos con tarjeta de demostración continúan siendo una regresión separada, sin cobro bancario.

Pendientes de publicación: acuse remoto de CI con la corrección del índice; plan existente de ACL/RLS y bucket antes de Preview/Production. Sobrepagos, saldos a favor, devoluciones bancarias y cancelación de deuda cobrada no se habilitan. No se declara terminada PDGLD-78.

Plan de seguridad de la migración nueva para Preview/Production: aplicar únicamente mediante el procedimiento manual revisado del proyecto, después de CI y revisar la decisión de cierre. No crea tablas ni modifica RLS, roles, ACL o RF22; conserva las políticas privadas de payments/payment_voids/files y el resto de guardas de temporada. El rol backend necesita únicamente las lecturas y columnas INSERT/bloqueo ya previstas en `runtime-plan.mjs`, sin UPDATE de importes ni DELETE. Verificar en destino las dos guardas, historial inmutable y la exclusión de anon/authenticated. No se aplicó esta migración a bases habituales ni Supabase.

## Retomar

La implementación y aceptación local están preparadas para revisión. Revisar el diff y la migración de cierre; después, cuando Víctor indique publicar, exigir un acuse verde remoto del workflow completo. El secreto de Actions ya está configurado. Aplicar migraciones solo mediante el flujo autorizado. No comenzar variantes financieras pendientes ni cerrar Jira automáticamente.

Último fetch de `origin/develop`: `0c6e7ca`, 0/0; el diff conserva los cambios de PDGLD-27/MFA/liguilla y las correcciones aprobadas. No hay cambios preparados para commit ni publicaciones.

Demostración reproducible: `npm run test:payments -- --postgres=15` crea sesión y cargo propios, recorre captura → revisión → acuse → parcial 700.00 → liquidación 0.00 → historial/reversión y consulta de saldo. El caso de cierre liquida el adeudo de otra temporada realmente cerrada y rechaza correcciones/reversiones. El runner elimina esos usuarios, contenedor y comprobantes al terminar; no deja credenciales ni una BD habitual modificada para demostración manual posterior.

## Revisión PR #78 · base cae91a2 · 02/12/2026

- Se declaró `@@unique([charge_id], map: "payment_submissions_one_pending_per_charge", where: raw("(status = 'PENDING'::text)"))` en Prisma. La migración aplicada permanece intacta; no se elimina ni recrea el índice en bases habituales.
- El runner de Tesorería ahora exige `prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --exit-code` después de desplegar migraciones y antes de preparar datos. El control de CI comprueba que ese paso esté conectado.
- Se configuró `SUPABASE_TEST_STORAGE_SERVER_KEY` en los secretos del repositorio GitHub, desde el Storage de pruebas verificado. Se cifró localmente con la clave pública de GitHub; PUT confirmado y metadata consultada, sin imprimir/versionar credenciales. Vercel no participa en esta configuración.
- Validación: Prisma validate/generate y typecheck aprobados. PostgreSQL 15 desechable: migraciones aprobadas, esquema anterior reproduce diff=2, corrección devuelve diff=0; índice UNIQUE/PENDING verificado en PostgreSQL. PostgreSQL 17 pendiente: faltaba la imagen local y su descarga no finalizó; se detuvo el cliente propio de descarga. No se afirma una nueva comprobación en 17.
- Controles del runner en Windows: 2 aprobados, 1 omitido porque requiere sh/Linux; lint de archivos afectados aprobado. La imagen Linux también faltaba y su descarga no finalizó, sin nueva ejecución Linux aprobada.
- La repetición ampliada de pagos pasó autorización (12/12) y HTTP, pero falló el recorrido de navegador por timeout al descargar Geist desde fonts.gstatic.com y falló la limpieza por timeout de conexión a Storage. Se retiraron después los dos comprobantes exactos acreditados por la BD propia. Se conserva el rechazo del test y se garantiza `db.end()` en un finally independiente si falla la limpieza; no se relajan aserciones ni se cambia la fuente visual. No sustituir estos resultados por los de la aceptación histórica anterior.
- Sin commit/push, nueva migración, base habitual ni producción modificadas. El próximo CI del PR requiere publicar esta corrección de esquema; configurar el secreto no actualiza el commit remoto.

### Corrección de catálogo · base 83a0cc0 · 02/12/2026

El TypeError de `catalog-accounts.test.mjs` al leer users UPDATE era un fallo en cascada: la primera subprueba seguía exigiendo 127 entradas y fallaba antes del seed, mientras el catálogo vigente tiene 130 (127 + 4 concesiones de comprobantes - billing READ de Secretaría). Se actualizan el conteo inicial y el del acuse; la suite no continúa si falla la preparación y la consulta previa al caso del último gestor exige explícitamente que exista el permiso. Se conservan 409/LAST_PERMISSION_MANAGER y la comparación íntegra de rollback/auditoría. Se corrige la misma expectativa obsoleta en demo-seed y se comprueban sus cuatro concesiones financieras autorizadas y la exclusión de Secretaría. Sin cambios a permisos efectivos, servicios ni migraciones. Por instrucción de Víctor no se ejecutan tests, lint ni typecheck locales en esta corrección; validación pendiente en GitHub.

### Corrección de navegación y aislamiento · base 83a0cc0 · 02/12/2026

- Se leyeron los logs del [job de migraciones PostgreSQL 15 del PR #78](https://github.com/ChildishTitan90/gestor_ligas_deportivas/actions/runs/47010314319/job/143926156908): los 403 de cuentas aparecen tras abortar la instalación del catálogo por 130 frente a 127. Se conserva la corrección anterior; no se amplían permisos para aceptar esos 403.
- Defecto funcional distinto: `canReadPaymentInbox` aceptaba APPROVE contextual sin liga ni club, pero `paymentInbox` lo rechazaba. Ambas funciones reutilizan ahora `inboxApprovalGrants`, con el mismo filtro de ámbito. La navegación también incluye la consulta del contador en el manejo de `AuthorizationError`; perder autorización de la bandeja omite solo esa opción y conserva Cargos cuando sigue autorizado. Otros errores siguen propagándose.
- `authorization-public-navigation.test.ts` incorpora regresión HTTP con sesión y PostgreSQL: READ de Cargos + APPROVE contextual sin ámbito mantiene `/access` y Cargos, oculta Pagos por revisar y muestra acceso denegado al abrir su URL; asignar una liga permite la bandeja. Es código de integración real preparado para el runner existente, **no ejecutado en esta corrección**.
- Los otros dos fallos de navegación tenían aislamiento defectuoso: el caso de autoridad global dependía de que otra suite instalara `leagues:CREATE` y, si fallaba, dejaba activa su asignación SUPERADMIN. Ahora prepara explícitamente esa concesión y elimina su asignación exacta en `finally`; las concesiones temporales se restauran en orden inverso. Se mantienen las aserciones de permisos, privacidad y revocación con la misma sesión.
- Revisión estática del diff; sin tests, lint, typecheck, cambios de BD ni nueva ejecución remota por instrucción de Víctor. Retomar publicando cuando lo indique y revisar el siguiente CI completo de PostgreSQL 15/17; no declarar aprobada esta corrección hasta ese acuse.
- Fetch final de `origin/develop`: `0c6e7ca`; rama 2 commits por delante y ninguno pendiente de integrar. Sin cambios preparados para commit, commit ni push.

### Conteo de tablas del seed · 02/12/2026

`tests/integration/seed.test.ts` espera 116 tablas: 114 integradas (incluidas `payment_submissions` y `billing_bank_accounts` de PDGLD-78) y dos privadas de MFA. La búsqueda de 112/114 en `tests/` no encontró otros conteos que requirieran cambio. Por nueva indicación expresa de Víctor se ejecutó `npm run test:seed`: migraciones y generación de Prisma correctas en PostgreSQL 15 desechable; seed/integridad/rollback/idempotencia 19/19 y demo/permisos 7/7, sin omisiones, salida 0. El runner detuvo su contenedor sin volúmenes; no se usó la BD habitual. PostgreSQL 17 queda para CI. Fetch final: `origin/develop` sigue en `0c6e7ca`, rama 3 commits por delante y ninguno pendiente de integrar. Sin commit ni push.
