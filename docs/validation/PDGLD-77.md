# PDGLD-77 · PDGLD-176

## Ajustes de presentación reportados · 28/11/2026

Se corrigió la compresión de nombres de cancha en las reglas de calendario: los objetos anidados ya no crean nuevas columnas dentro de otras columnas. Se conservan etiquetas, orden y nombres, con ancho disponible para los tramos y sus canchas. No cambian reglas ni datos persistidos.

La hidratación fallaba por diferencias de ICU entre Node y Chrome en `Intl.DateTimeFormat.formatRange`. Las fechas civiles de cargos se componen ahora con partes numéricas gregorianas en UTC y separadores explícitos (`01/01/2027 al 28/02/2027`). No se ocultó el error con `suppressHydrationWarning`.

La sección semanal se llama «Cargos semanales por generar». Explica que la configuración guarda destinatario, importe y fechas habilitadas; para crear una deuda hay que elegir siete días y vencimiento. No se añadió generación automática ni registro de pagos. El diálogo y la revisión explican el efecto antes de confirmar.

Pasaron typecheck, lint, `npm run test:billing` (19/19 en PostgreSQL 15 real, sesión y Chrome) y `npm run test:billing-ui`. La prueba nueva hidrata HTML generado por Node en Chrome, impide depender de `formatRange`, comprueba fechas y mide nombres de cancha a 390/1440 px en ambos temas con el CSS compilado del proyecto. Es una prueba de componentes con datos sintéticos; el recorrido de billing usa backend/base reales. La nueva prueba está incorporada al job `billing` del workflow. PostgreSQL 17 no se repitió para estos cambios de presentación; su evidencia anterior pertenece a la corrección de autorización.

Capturas de componentes en `.artifacts/billing/presentation/reglas-*.png`; las de listado/detalle con backend se regeneraron en `pdgld176/pg15/`. Se conservan las decisiones y pendientes de PDGLD-27. Sin commit ni push.

## Corrección de la revisión del PR #74 · 27/11/2026

La revisión de `49ab72a` identificó un caso omitido: una deuda existente desaparecía para Tesorería al desactivar el club. Se corrigieron el catálogo y la resolución de contexto para `billing:READ`, conservando concesiones vigentes y los controles de liga, temporada y pertenencia. Las escrituras continúan bloqueadas para un club inactivo y sus equipos; no se reactivan asignaciones de club ni se amplían lecturas de otros módulos.

La nueva regresión crea cargos de club/equipo, corrige un importe con motivo, desactiva ambos clubes y consulta por HTTP el listado, filtro y detalle/historial, además de comprobar el saldo y evento privados. Verifica rechazo de alta, corrección y generación, otra liga, invitado y Comisión. También verifica la resolución operativa normal, la pérdida de la asignación de un delegado de club inactivo y que ni cargos ni su historial se modifiquen por consultar.

Base de esta corrección: `49ab72a` con `origin/develop=60dfa29` integrado localmente sin commit. Se conservan las correcciones de foco y el módulo de bitácora de PDGLD-91. La batería actual añade un caso al runner existente, por lo que quedan 18 casos y el contenedor de pruebas (19 tests). **PostgreSQL 15.19: 19/19; PostgreSQL 17.12: 19/19**, ambos con sesión HTTP real, backend limitado, RLS y exit 0. [Resultado PG15](pdgld176/pg15/results.json) · [Resultado PG17](pdgld176/pg17/results.json). Se regeneraron los JSON/capturas al ejecutar los comandos de la sección siguiente. Pasaron `npm run typecheck`, `npm run lint`, `npm run test:audit` (4/4), `npm run test:ci` en Linux (99/99) y `npm run test:authorization` (ambos reportes: 55/55 y 63/63). Esta última conserva los casos de baja/reactivación de club, ámbitos, revocación en la misma sesión, cuentas y afiliaciones.

Durante la ejecución se detectaron una descarga transitoria fallida de Google Fonts y una carrera del harness entre el foco inicial del diálogo y la validación. Se conserva el foco inicial seguro y ahora la prueba lo espera antes de intentar validar; no se cambió el diseño ni se omitió la comprobación de foco del error. La suite posterior de PostgreSQL 15 completó el recorrido y el caso nuevo con sesión, backend, RLS y base reales.

El verde de CI y las 18 comprobaciones de la entrega anterior no cubrían esta regresión. La corrección actual aún no se publicó ni se ejecutó en Actions. Las multas desde resolución oficial de PDGLD-27 continúan pendientes/bloqueadas; esta corrección y una eventual integración parcial **no permiten cerrar toda PDGLD-77**.

## Estado y versión de la entrega inicial · 26/11/2026

Trabajo sobre `feat/PDGLD-77-cargos-tesoreria`, HEAD inicial `b10a752`, con `origin/develop` actualizado e integrado localmente desde `373ee72`, sin commit de integración. La revisión manual de PDGLD-174/175 **no se realizó** según informó Víctor. Continuó la automatización a petición suya; esa aceptación humana permanece pendiente.

Las pruebas usan Node.js 24.9.0, Next.js 16.4.6, NextAuth 4.24.15, Prisma 7.10.1 y Chrome 158.0.8127.37 real. Cada ejecución crea un contenedor PostgreSQL exclusivo, con datos en tmpfs y puerto loopback dinámico, aplica todas las migraciones, carga una fixture sintética con la matriz RF22 real y levanta la aplicación con `gestor_ligas_preview`, sin superusuario ni BYPASSRLS. RLS está activo en las tablas de esa base. El ámbito por persona se verifica en los servicios con sesión; las políticas SQL pertenecen al backend privado, no identifican al usuario de NextAuth.

La base habitual de Docker, sus clubes/cuentas, las fotos y los documentos de Storage se conservan. Esta suite no usa Supabase ni proveedores CURP/INE, correo o almacenamiento remoto. No añade migraciones ni pagos funcionales.

## Casos y evidencia reproducible

`npm run test:billing` ejecuta PostgreSQL 15. `npm run test:billing -- --postgres=17` ejecuta PostgreSQL 17. Requieren Docker y Chrome; `CHROME_BIN` permite indicar su ejecutable. No reciben una conexión externa ni leen `.env` para elegir la base. Las credenciales desechables viven en el temporal del SO y se eliminan al terminar. Cada ejecución detiene su Next.js/Chrome y elimina solamente su contenedor identificado por etiqueta de propietario.

La suite tiene 17 casos y el contenedor de pruebas, con comprobaciones HTTP directas contra las Server Actions reales. Las referencias se capturan del navegador compilado, sin endpoints especiales de prueba.

| Comportamiento | Comprobación |
| --- | --- |
| Cargo pendiente y precisión | Alta sin pagos; saldo exacto; `0.01`, máximo `9999999999.99`, coma y ceros iniciales; rechazos por cero, negativo, tercer decimal, exponente y desbordamiento. PostgreSQL también rechaza cero/desbordamiento. |
| Autoridad y contexto | Sesiones reales de Tesorería, delegado, otra liga, invitado y Comisión; anónimo, UUID inexistente, equipo/temporada inconsistente, identificadores ajenos y revocación con la misma sesión. |
| Intención y unicidad | Reenvíos concurrentes del mismo UUID con acuse idéntico y sin auditoría adicional; UUID reutilizado con otro contenido rechazado; dos generaciones con distintas intenciones y mismo periodo crean una deuda. INSERT concurrente directo comprueba ambos índices de club/equipo. |
| Semanal | Guardar plan no crea cargos; otro periodo produce otro cargo; repetir recupera el existente; siete días inclusivos y ventana del plan se validan. |
| Corrección e historial | Un ganador por versión; motivo, autor y valores anteriores conservados; cualquier pago bloquea corrección y sus movimientos se conservan. |
| Atomicidad | Trigger de fallo instalado solo en la base desechable después del efecto y antes del acuse: rollback de cargo/plan, historial y operación. La conciliación confirma NOT_APPLIED y permite el mismo intento. |
| Consultas/consumidores | Coherencia entre importe/saldo persistidos, detalle y consulta privada; delegado limitado a su club; evento CHARGE_CREATED con UUID estable y autorización. No acredita la entrega de avisos de PDGLD-83. |
| Interfaz real | Menú → captura → revisión → cancelación/confirmación → acuse → detalle → corrección; plan/generación/repetición. Validación y foco, retorno con Escape, descarte, captura conservada tras rechazo, Tab dentro del diálogo, escritorio/móvil y claro/oscuro. |
| Transporte interrumpido | CDP corta la respuesta después de comprobar el commit real; la consulta recupera el mismo cargo. Otro corte antes del envío permite consultar NOT_APPLIED y reenviar exactamente la misma intención. El transporte se altera deliberadamente; sesión, servicios y base son reales. |
| RLS/ACL | Backend limitado con RLS activo; sin INSERT de pagos, DELETE de cargos, cambio de destinatario ni lectura del ledger de Prisma. |

Matriz final aprobada el 26/11/2026 (America/Mexico_City): PostgreSQL **15.19, 18/18** y PostgreSQL **17.12, 18/18**, sin omisiones, ambos con exit 0. Los JSON enumeran los 17 casos y el runner cuenta además su contenedor de pruebas. [Resultado PG15](pdgld176/pg15/results.json) · [Resultado PG17](pdgld176/pg17/results.json). Cada versión conserva ocho capturas: listado/detalle a 390 y 1440 px en claro/oscuro. Ejemplos: captura retirada por limpieza, captura retirada por limpieza y captura retirada por limpieza.

## CI y regresión

El job `billing` de `.github/workflows/ci-cd.yml` ejecuta el runner en matriz 15/17 y sube evidencia sintética. `CI listo para integrar` depende de `billing` y exige `BILLING_RESULT=success`; no hay `continue-on-error`. `test:ci` incluye una comprobación del workflow y ejecuta su shell real con success/failure/cancelled/skipped para comprobar el bloqueo. Una prueba fallida de la suite propaga exit 1 al runner.

Comprobados: `npm run lint`, `npm run typecheck`, `test:theme` (7), `test:affiliation-review` (31), `test:database-config` y `test:team-registration`. `test:preview-runtime` terminó con 126 aprobadas y 2 omisiones explícitas que corresponden a comprobaciones originales de migración/seguridad en el otro perfil. `test:ci` pasó en Linux con el repositorio montado en solo lectura (99/99). En Windows, la suite general de CI contiene requisitos POSIX y pruebas de symlinks que fallan también fuera del sandbox; la ejecución Linux acreditada conserva esos controles, sin omitirlos ni debilitarlos.

El workflow y su gate se comprobaron localmente. La revisión recibida informa CI completo verde para `49ab72a`; ese resultado no cubría el caso de club inactivo. La corrección local posterior aún necesita publicarse y ejecutar Actions; no se atribuye el verde anterior a los cambios nuevos.

## Ajustes y pendientes

Se completó el plan privado de Preview con lectura de conceptos/planes, INSERT limitado de planes/cargos y acuses con `correlation_id`, UPDATE de importe/vencimiento/versión y bloqueo de planes. El diálogo de generación/corrección asocia su error al campo, indica `aria-invalid` y conserva su aspecto y foco. No se reemplazaron vistas ni controles compartidos.

**No aceptado: multa desde resolución oficial válida y reenvío sin duplicarla.** PDGLD-27 está pendiente de una referencia verificable con vigencia/exigibilidad. La prueba solo acredita el rechazo de FINE, incluidos reenvíos y planes legados; un UUID o una fixture no acredita esa integración. Falta acordar automatización de arbitraje por partido y su evento, tarifa/reparto y cancelaciones. No se inventó calendario ni tarifario.

Preview/Production necesitan revisar y aplicar su plan de ACL/RLS privado antes del despliegue autorizado; solo se probó su provisión en PostgreSQL desechable. La unicidad original por `sanction_id` se conserva. PDGLD-78/79/82 pueden consumir la consulta privada de saldo; sus recorridos completos no están implementados por esta entrega. PDGLD-83 aún debe implementar descubrimiento/entrega y deduplicación de avisos.

Para retomar: ejecutar ambos comandos, revisar los JSON y las capturas, realizar la prueba humana en el Docker habitual con [la guía local](local-app-data.md), acordar el contrato con PDGLD-27 y revisar el PR hacia develop. No cerrar PDGLD-77/176 por la parte protegida o por CI únicamente. [Borrador del PR](PDGLD-77-pr.md).

## Demostración manual pendiente

1. Abrir [Tesorería → Cargos](http://127.0.0.1:3000/treasury/charges) con `tesoreria-local`. Las contraseñas/cuentas existentes no se modificaron; consultar [los datos locales](local-app-data.md). Si el servidor está detenido, ejecutar `npm run dev` desde el proyecto con su configuración Docker habitual.
2. Crear un cargo de prueba para un club afiliado, con concepto Cancha, modalidad Único, importe ficticio `65.25` MXN, periodo `01–07/04/2027`, vencimiento `15/04/2027` y motivo explícito de prueba. Elegir una combinación todavía no utilizada; si ya existe, se recupera o se rechaza por datos distintos. Revisar destinatario/importe, cancelar la primera confirmación y confirmar después. El acuse lleva al detalle; pagos sigue en cero.
3. Modificar ese cargo a `70.50` con otro motivo. Consultar el historial y comprobar antes/después/autor. La operación queda bloqueada si hay cualquier pago asociado.
4. Guardar un plan semanal para un equipo dentro de una ventana explícita. Verificar que aún no crea cargos. Generar siete días inclusivos con vencimiento futuro, repetir exactamente ese periodo y comprobar el mismo cargo; generar otra semana y comprobar otro cargo.
5. Entrar como delegado del club para consultar su ámbito y con Disciplina/invitado para comprobar denegación. Multa explica el bloqueo de PDGLD-27. Para las pérdidas de respuesta, carreras y rollback usar la suite desechable, que deja sus efectos de prueba fuera de esta base manual.

La revisión visual automatizada conservó los tokens, la jerarquía y la composición aprobadas. No sustituye la prueba humana ni la aceptación reglamentaria. Se comprobó de nuevo `origin/develop=373ee72` al finalizar; sus correcciones de cédula y pruebas siguen integradas localmente, sin commit, push ni merge de PR.

## Registro histórico de PDGLD-175

## Estado actual

La entrega conecta las vistas aprobadas de PDGLD-174 con consultas y escrituras reales. Conserva el shell, los selectores y los diálogos compartidos. La rama parte de `345e244`. `origin/develop` continúa en `0bded09` en la última revisión.

El usuario cambió el destino de la preparación a su Docker habitual y pidió datos para recorrer todos los módulos implementados. La URL vigente es [localhost:3000/treasury/charges](http://localhost:3000/treasury/charges). Usa `tesoreria-local` y la contraseña sintética de la guía de autenticación. La [guía de datos locales](local-app-data.md) contiene las cuentas por rol, clubes, jugadores, árbitros, documentos y recorridos.

Funcionan en el recorrido mínimo ejecutado con NextAuth y PostgreSQL 15 de Docker: alta única, consulta, detalle, corrección de importe con motivo e historial, guardado de plan semanal, generación de un periodo y recuperación del mismo cargo al repetir ese periodo. El ejemplo persistente es inscripción de Monarcas Morelia por 125.75 MXN tras corregir 100.50 MXN. Pumas tiene un plan de cancha de 75.50 MXN y el periodo 04–10/01/2027, con vencimiento 15/01/2027. Los importes son datos ficticios de prueba.

La captura semanal guarda un plan. La generación ocurre desde el listado para cada periodo de siete días dentro de la ventana. El usuario aceptó esta generación manual y el bloqueo de modificaciones cuando existe cualquier pago. Propuso automatizar arbitraje por partido. Falta concretar su devengo, importes y relación con programación/resultado.

La multa permanece bloqueada en servidor hasta que PDGLD-27 publique una resolución verificable y exigible. Las consultas de saldo y evento confirmado para las historias consumidoras están definidas. [Integridad, contratos y seguridad](../architecture/billing-integrity.md)

## Archivos y comprobaciones de esta entrega

- `src/features/billing/server/` contiene autorización, catálogo, consultas, servicio transaccional y consultas para consumidores. `actions.ts` obtiene acuses reales. Las rutas y componentes existentes consumen esos datos.
- `prisma/migrations/20261125010000_pdgld175_charge_integrity/` añade unicidad y protección de correcciones/pagos. Se aplicó a Docker local después de comprobar que no había duplicados. El plan de ACL/RLS remoto queda documentado para revisión.
- Los scripts `seed-treasury-demo.mts`, `seed-app-local-scenarios.mts`, `seed-local-competition.mts`, `seed-local-player-photos.mts` y `seed-local-private-documents.mts` preparan y conservan los escenarios locales. Los PDFs nuevos se cargaron únicamente al Storage de pruebas autorizado. Las dos fotos originales se conservaron.
- Pasaron TypeScript y ESLint de los archivos afectados durante la implementación. Se recorrió el flujo mínimo en Chrome con sesión real y se guardaron capturas en `.codex-attachments/pdgld-77/175-docker-detalle.png` y `175-docker-generacion.png`.
- La batería final de concurrencia, rollback, revocación, claves reutilizadas con otro contenido y regresión sigue pendiente para PDGLD-176, después de la prueba manual solicitada.

## Para retomar

Primero recoger la prueba manual del usuario en Docker. Revisar la corrección del cargo y generar otro periodo del plan de Pumas, por ejemplo 11–17/01/2027, con vencimiento 22/01/2027. Repetir el periodo debe recuperar el mismo cargo. Usar Secretaría para consulta y un delegado para comprobar el alcance de su club.

Después cerrar decisiones de integración de multas y de arbitraje por partido, revisar el plan privado de permisos y desarrollar la etapa de tests de PDGLD-176. La historia permanece abierta. Esta entrega conserva los cambios sin commit ni push.

## Registro histórico de PDGLD-174

## Para revisar

- Rama `feat/PDGLD-77-cargos-tesoreria`. Base inicial `origin/develop` en `0bded09`, con el refactor de gestión integrado. [Historia](https://victoranhernandez.atlassian.net/browse/PDGLD-77) · [Contrato y vistas](https://victoranhernandez.atlassian.net/browse/PDGLD-174)
- Vista previa local en [Tesorería → Cargos](http://127.0.0.1:3177/treasury/charges). En esta instancia aislada, entra con `tesoreria-174` para consultar y simular el alta, `consulta-174` para solo lectura, o `disciplina-174` y `delegado-174` para probar la denegación. Las cuentas usan la contraseña de la sección «Demostración manual desechable» de la [guía de autenticación](../authentication.md#demostración-manual-desechable). En el servidor habitual de desarrollo usa una cuenta operativa con `billing:READ` y `billing:CREATE`, según la acción.
- En **Cargos**, filtra por Apertura de prueba para ver inscripción de Atlético Vista Verde y arbitraje de Mirador Juvenil. Abre el detalle de la inscripción para ver el cambio de vencimiento y su motivo. En Clausura de prueba, el cargo de cancha para Deportivo Mirador muestra un pago parcial de ejemplo. Filtrar por Multa muestra el estado vacío. [Error simulado del listado](http://127.0.0.1:3177/treasury/charges?demo=error)
- En **Nuevo cargo**, selecciona Apertura de prueba, Equipo, Mirador Juvenil, Arbitraje y Semanal. Usa importe `175,50`, vencimiento de referencia `20/11/2026`, periodo `09/11/2026–29/11/2026` y un motivo de prueba. Revisa el destinatario, el importe por semana y la ventana. Confirma en el diálogo. Repite con modalidad Único y destinatario Club. La opción Multa explica el vínculo pendiente y bloquea la revisión.
- Las variantes [rechazo](http://127.0.0.1:3177/treasury/charges/new?response=error), [acuse perdido](http://127.0.0.1:3177/treasury/charges/new?response=uncertain) e [intento sin aplicar](http://127.0.0.1:3177/treasury/charges/new?response=retry) conservan la captura. En los dos casos inciertos, usa **Consultar resultado**. El último habilita el reintento con los mismos datos e identificador una vez conciliado. La captura vive en la página hasta que sales o recargas.

## Verificación local

- Chrome con sesión NextAuth y PostgreSQL 17 aislado. Se comprobó el acceso directo sin sesión, el alta de Tesorería con ámbito de liga, la consulta de Secretaría y la denegación para Disciplina y Delegación. También se comprobó el detalle ausente.
- Con datos y respuestas de cargos sintéticos se recorrieron filtros y retorno desde el detalle, vacío, error, validación de importe y multa bloqueada, alta única y semanal, foco inicial y devolución de foco con Escape, doble pulsación, respuesta incierta, consulta y reintento. Se revisaron claro y oscuro en escritorio de 1440 px y móvil emulado de 360 y 390 px. PostgreSQL conservó cero cargos, planes y pagos tras la prueba.
- Capturas locales en `.codex-attachments/pdgld-77/`: listado claro y oscuro, detalle con historial, revisión semanal, diálogo de confirmación, respuesta incierta y resultados de ambas modalidades. La carga de navegación usa la convención `loading.tsx` de Next.js.
- Pasaron `npm run typecheck`, ESLint para los archivos afectados, 16 comprobaciones del contrato y las 31 pruebas de `npm run test:affiliation-review` tras reutilizar la advertencia de salida.

## Contrato propuesto

| Operación | Entrada y autoridad | Salida o error |
| --- | --- | --- |
| Consulta de listado | `billing:READ` y ámbito efectivo. Temporada, destinatario, concepto y mes opcionales. El mes filtra por solapamiento con el periodo. | Resumen del cargo con contexto autorizado, importe, periodo, vencimiento y proyección de pagos/saldo. Colección vacía, denegación o error de consulta. |
| Consulta de detalle e historial | ID de `charges`; `billing:READ` autorizado contra la temporada y el club resuelto. | Datos del cargo, versión, emisión, proyección de pagos/saldo y eventos con fecha, actor visible, motivo y cambios pertinentes. Denegación o recurso ausente según la política de exposición acordada. |
| Alta única o solicitud semanal | `billing:CREATE` en el ámbito resuelto. `operationId` UUID, `seasonId`, destinatario discriminado, código de concepto, importe decimal, fechas de periodo/vencimiento, modalidad y motivo. | Acuse `CONFIRMED` tras aplicar la operación, con los IDs de cargos. Rechazo explícito por validación, permisos, contexto cambiado, duplicado, política pendiente o resolución indisponible. Un timeout deja el resultado sin confirmar. |
| Consulta de operación | Mismo `operationId`, con identidad y alcance revalidados en servidor. | Acuse existente, intento confirmado como no aplicado o resultado aún incierto. Solo un resultado conciliado habilita el reintento de la misma intención. |
| Corrección futura | `billing:UPDATE`, ID, versión esperada, motivo y operación estable. | Nueva versión con historial, conflicto de versión, denegación o bloqueo por política de pagos/cancelación. |

`charge_concepts` contiene `REGISTRATION`, `REFEREE_FEE`, `VENUE` y `FINE`. El servidor resolverá `charge_concept_id` por código. Para club, `charges.club_id` y `season_id` remiten a la afiliación. Para equipo, `season_team_id` corresponde a la inscripción de ese equipo en temporada. Liga y categoría salen de las relaciones, y para comprobar el equipo RBAC recibe `teams.id`. El club tiene alcance de temporada. La categoría se muestra para el equipo.

El baseline usa `Decimal(12,2)`, monto positivo y `MXN`. La captura conserva cadenas decimales normalizadas y el formato solo representa lo que admite el esquema actual. Los importes son ejemplos. La fecha de emisión se resolverá en servidor y el baseline exige que el vencimiento sea igual o posterior. La demostración valida el orden de fechas del periodo sin definir un calendario de Liga.

`billing_plans` modela `ONCE` y `WEEKLY`, importe y ventana. `charges` tiene unicidad por plan e inicio de periodo y por `sanction_id`. Sigue pendiente concretar la unicidad por concepto/destinatario/periodo entre solicitudes distintas y el acuse de la operación. Para multa, PDGLD-27 debe entregar una referencia de resolución verificable que se pueda enlazar a la sanción del esquema. El vínculo y su autorización se resuelven en servidor al integrar.

`charge_balances` calcula saldo descontando pagos vigentes. Crear un cargo no registra un pago. `charges` ya dispara el trigger de auditoría y exige `app.user_id` y `app.reason` transaccionales. La revisión futura debe evitar duplicar ese evento y acordar cómo vincularlo al acuse. Identidad, concesiones, datos crudos de auditoría y finanzas quedan en gestión. El acceso de demostración exige una concesión real de Cobranza sin restricción a un club, porque la muestra abarca varios clubes ficticios. La consulta oficial futura de PDGLD-77 debe restringir al delegado a su propio club.

## Punto de reanudación

- Rutas en `src/app/(management)/treasury/charges/`. Contratos y vistas en `src/features/billing/`. La navegación usa los permisos efectivos existentes. [Diseño del recorrido](../design/treasury-charges.md)
- Pendientes de decisión de Liga: tarifas, política monetaria y precisión, vencimiento, día y cortes de la recurrencia, y corrección o cancelación de cargos con pagos. La vista semanal presenta la ventana solicitada. No calcula ocurrencias ni total acumulado.
- Al retomar, recoger comentarios de interfaz y acordar las reglas pendientes antes de conectar transacciones, idempotencia, controles de ámbito por registro y auditoría. Validar persistencia, concurrencia y rollback en su etapa de integración. [Implementación PDGLD-175](https://victoranhernandez.atlassian.net/browse/PDGLD-175) · [Aceptación PDGLD-176](https://victoranhernandez.atlassian.net/browse/PDGLD-176)
## Ampliación de automatización · 28/11/2026

Versión: HEAD 523c935 más cambios locales sin commit; rama feat/PDGLD-77-cargos-tesoreria. Revisión final de origin/develop: 60dfa29, sin commits pendientes de integrar. Se conservan las correcciones anteriores y no se cierra la historia.

Decisiones confirmadas por Víctor: club al aprobar afiliación; equipo al inscribirse; arbitraje por equipo/jornada programada, devengado al programar; tarifas nuevas solo sobre jornadas no cobradas; liguilla manual. Programar toda la fase regular emite sus cargos en ese momento, con vencimiento desde la emisión. El formulario y la revisión lo explican.

### Qué funciona realmente

- Configuración con sesión en /treasury/charges/automation y API /api/v1/billing/automation: revisión, motivo, revisiones inmutables, acuse e intención recuperable.
- Hooks transaccionales en aprobación de afiliación, inscripción, materialización/activación de calendario, programación individual y reprogramación. Mandato vigente de Tesorería y autorización real del destinatario; sin nuevos permisos financieros a Secretaría, delegados o Programación.
- Cargos y auditoría reales en el modelo existente. Unicidad por origen, incluso para jornadas distintas con fechas iguales; exclusión PostgreSQL entre cargos manuales y automáticos del mismo contexto/periodo. Sin pagos implícitos ni reescritura de cargos emitidos.
- Reconciliador HTTP privado con secreto, entorno y proyecto. Instalador de Supabase Cron con TLS, Vault y comprobación del contrato desplegado. No existe otra implementación financiera SQL/Edge.
- Presentación: fechas hidratables, reglas anidadas legibles, generación semanal manual identificada y origen automático visible en listado/detalle.

Migraciones nuevas 20261128010000_billing_automation y 20261128020000_billing_matchday_identity aplicadas al Docker local conservando 53 cuentas, 26 clubes y los 2 cargos anteriores. No se habilitaron tarifas ni se sembraron nuevas deudas en esa base. El diff Prisma contra Docker no detectó diferencias. El servidor local se reinició para cargar el cliente regenerado.

Archivos principales: features/billing/automation.ts, server/automation-service.ts, server/charge-writer.ts, components/automation-settings.tsx, las rutas de gestión/API, hooks de clubs/matches/scheduling, schema/migraciones, runtime-plan.mjs y el plan exacto de seguridad de producción. Detalles y contrato: [emisión automática](../architecture/billing-automation.md).

### Validación

Las pruebas automatizadas usan PostgreSQL desechable; la prueba manual usa el Docker existente. El backend automatizado corre como gestor_ligas_preview con RLS, sin propietario/BYPASSRLS ni registro de pagos. HTTP y NextAuth son reales; los cortes de transporte son deliberados. La fixture de etapa/partidos identifica datos sintéticos.

- Matriz completa PostgreSQL 15.19 y 17.12: 30/30 en cada versión (29 casos y su suite). La última repetición PG17 pasó tras liberarse un bloqueo transitorio de Windows al guardar una captura; no se omitió ninguna comprobación.
- Subconjunto de automatización PG15: 12/12, incluidos 280 cargos para 20 equipos en 14 jornadas, doble jornada con fechas iguales, exclusión manual/automático, rollback y respuesta perdida.
- test:ci en Linux: 100/100. Conserva el job billing de matriz y su agregación al check requerido; fallo/cancelación/omisión del job impiden pasar el gate. No se ejecutó Actions remoto porque no se publicó la rama.
- test:billing-ui: 1/1; test:match-transitions: 7/7. Typecheck y lint finales correctos. Prisma generate/validate correctos; diff final contra Docker sin diferencias.
- Chrome con sesión/backend: revisión, Escape, retorno de foco, conservación de captura, respuesta perdida tras commit y reintento idéntico; claro/oscuro y 390/1440. El runner espera la consulta inicial de sesión para evitar que otra respuesta de arranque sustituya la cookie CSRF del login.

Evidencia: [resultados PG15](pdgld176/pg15/results.json), [PG17](pdgld176/pg17/results.json), captura retirada por limpieza, captura retirada por limpieza, y las capturas de listado/detalle e hidratación del mismo directorio.

### Recorrido manual y reanudación

1. Entrar en http://localhost:3000 como tesoreria-local → Cargos → Cargos automáticos.
2. Elegir temporada y evento. Definir importe/plazo y, para arbitraje, jornada inicial/final regular; revisar y confirmar. No hay tarifas predeterminadas.
3. Aprobar una afiliación nueva con consulta-local o inscribir un equipo nuevo con su delegado. Consultar el cargo generado en Tesorería. Las afiliaciones/inscripciones anteriores no se cobran retrospectivamente.
4. Programar partidos con programador-local. Revisar arbitraje por equipo/jornada y repetir la operación sin cargos nuevos. Subir tarifa desde una jornada aún no cobrada; los cargos emitidos conservan importe/historial.
5. Liguilla oficial: repetir prueba conjunta cuando se integre el PR #75; esta entrega solo acredita exclusión del contrato PLAYOFF_8 y de partidos con etapa.

### Lo que falta fuera de local

No se instaló ni activó Cron en Supabase. Se prepararon secretos independientes y certificado de pruebas en .env.local ignorado por Git, sin imprimir sus valores. Falta BILLING_CRON_TEST_DATABASE_URL y la referencia/conexión administrativa de producción. Vercel respondió HTTP 200, pero falta publicar el nuevo endpoint y configurar sus variables por deployment. Pruebas necesita una URL conectada a pruebas; no dirigir su Cron a producción. Computer Use terminó porque no pudo verificar la URL de Chrome en Windows y no dio acceso al dashboard.

Con esos accesos y el backend desplegado, ejecutar el instalador primero sin --apply y después con --target=test --apply; verificar acuse/resultado y repetir para production. El instalador no habilita tarifas. Revisar concesiones del rol privado de Production y ambas migraciones mediante el flujo manual existente. Sin commit/push/merge ni despliegue desde esta sesión.

Multas PDGLD-27 siguen bloqueadas; una fixture no demuestra resolución oficial. Tampoco se anulan deudas por cancelación/retiro/incomparecencia ni se modifican cargos con pagos sin la regla correspondiente.

## Limpieza de artefactos · 28/11/2026

Las 28 capturas generadas de esta historia se borraron por petición de Víctor. Las futuras salidas de pruebas pertenecen a `.artifacts/billing/`, ignorado por Git. Los JSON de resultados permanecen en docs como registro de la versión probada. Las siguientes ejecuciones escriben capturas y resultados en `.artifacts/billing/`; CI los adjunta como artefactos del job. El runner retira su compilación temporal al terminar. Se eliminaron las cachés inactivas, conservando `.next` del servidor y los worktrees reales.

También se retiraron las otras cinco capturas generadas de docs/validation (PDGLD-96 y PDGLD-151); no son entradas de pruebas ni recursos de la aplicación. Se conservan las fixtures y los documentos.

## Integración de multas PDGLD-27 · 1 de diciembre de 2026

Se actualizó origin/develop y se incorporó 0c6e7ca (PR #77) en la rama de trabajo feat/PDGLD-78-pagos-manuales mediante avance rápido, sin commit nuevo. Se resolvieron las coincidencias de navegación, pruebas ACL y registro visual conservando Disciplina y los cambios de pagos. No se hicieron push, cambios de Jira ni despliegues.

El bloqueo general por ausencia de PDGLD-27 queda sustituido por el consumidor de FINE_REFERRAL versión 1. El origen es el acuse persistido de una decisión emitida, nunca una propuesta ni el JSON del navegador. Víctor confirmó que la multa PLAYER se cobra al club de la inscripción sancionada; TEAM al mismo equipo. El servidor verifica relaciones, tipo/importe, versión y ámbito; el formulario solo ofrece referencias autorizadas sin cargo, fija el importe y permite capturar periodo/vencimiento/motivo.

Se reutilizan charges, sanctions, Decimal(12,2), el escritor de cargos, la clave de operación y la auditoría existentes. Cada sanción tiene un solo cargo por charges.sanction_id UNIQUE. Dos sanciones distintas del mismo periodo/destinatario se cobran por separado; una repetición compatible recupera el cargo y una incompatible se rechaza. Cargo y acuse son atómicos. La Comisión no registra pagos ni recibe permisos de Tesorería. El detalle conserva la referencia y el historial sin exponer anexos disciplinarios.

Archivos principales: server/disciplinary-fines.ts dentro de billing, service.ts, charge-writer.ts, queries.ts, schemas.ts/types.ts y los componentes charge-capture/form/details. La migración aditiva 20261201010000_pdgld77_disciplinary_fines ajusta los índices por periodo y prohíbe mezclar sanción con plan/origen automático. El plan del backend agrega INSERT de charges.sanction_id y lecturas mínimas de appeals/appeal_decisions; no agrega UPDATE de origen ni permisos humanos. Detalles y plan Preview/Production en docs/architecture/billing-disciplinary-fines.md.

Migración aplicada únicamente en Docker local gestor_ligas_dev tras verificar destino, historial, única migración pendiente y cero orígenes incompatibles. Verificados ambos índices parciales y la restricción validada; no se crearon cargos, pagos o sanciones locales ni se cambió RLS. La base local no contiene resoluciones disciplinarias emitidas: el selector permanecerá vacío hasta emitir una mediante el flujo de Comisión. No se fabricaron resoluciones oficiales ni se ejecutó SQL en Supabase.

Pruebas nuevas integradas en tests/integration/billing-fines.mjs y tests/e2e/billing-fine-journey.mjs, llamadas por la suite normal de test:billing, ya incluida en el job billing PostgreSQL 15/17 y el check requerido. El modo --fines-only acorta comprobaciones ajenas para diagnóstico; no sustituye el recorrido de CI. La integración usa decideCaseForActor real con fixtures identificadas, HTTP/NextAuth, perfil limitado con RLS y Chrome. Una fixture de sanción aislada no acredita por sí sola la integración; aquí se comprueba la decisión persistida del productor y el cargo del consumidor. El fallo de un caso impide seguir y propaga exit distinto de cero.

El diagnóstico --fines-only --postgres=15 pasó: multas TEAM/PLAYER, importe exacto, deudor, dos sanciones coincidentes, reenvío/consulta, clave reutilizada, concurrencia y UNIQUE SQL, propuesta/rechazo sin deuda, sustitución/suspensión/revocación, rollback final y privacidad. Chrome recorrió selección de resolución, importe de solo lectura, revisión, cancelar/foco, confirmación y detalle persistido sin pagos implícitos, en 390/1440 y ambos temas. Los intentos intermedios detectaron requisitos incompletos de una inscripción sintética y dos mutaciones que las restricciones de historial/catálogo rechazan; se corrigieron las fixtures para respetar esas invariantes, sin deshabilitar triggers.

Typecheck general aprobado. Lint general terminó con cero errores y veinte advertencias ya presentes en las dos fixtures disciplinarias integradas desde develop; no se alteraron para silenciarlas. Test de presentación/hidratación y 22 controles pertinentes de ACL/planes/runner pasaron; un control de shell se omite en Windows por su plataforma. La ejecución general de test:ci en Windows encontró limitaciones preexistentes de rutas/symlinks y del runner que exige Linux; se contrasta por separado en Linux. El resultado de la matriz completa y de ese contraste se registra al terminar.

Para probar: Comisión emite una resolución FINE desde incidencia y reglamento válidos → Tesorería entra a Cargos/Nuevo cargo → elige temporada y equipo, o club para multa de jugador → Multa → resolución emitida → periodo/vencimiento/motivo → revisar/confirmar → consultar detalle y saldo pendiente. Reenviar recupera el mismo cargo. Propuestas, referencias antiguas ausentes o revisiones no exigibles permanecen bloqueadas.

Pendientes delimitados: regularización explícita de resoluciones antiguas sin referencia; ajuste/cancelación de deudas ya emitidas ante recurso PDGLD-88, especialmente con pagos; aceptación humana y despliegue administrativo de migración/ACL. No se condona ni borra deuda automáticamente, no se cierra la historia ni se inicia una pasarela de pago. Para retomar, revisar este registro y el contrato de integración, confirmar matriz final y probar el recorrido anterior con una resolución nueva.

### Resultados finales de esta integración

- `node scripts/test-billing-isolated.mjs --postgres=15`: 31 comprobaciones reportadas, cero fallos, ~199 s de escenario. HTTP/NextAuth/PostgreSQL/RLS y Chrome reales.
- `node scripts/test-billing-isolated.mjs --postgres=17`: 31 comprobaciones reportadas, cero fallos, ~196 s de escenario, con el mismo perfil limitado. Ambas versiones conservan generación semanal/automática, recuperación, rollback, permisos y lectura de deuda de clubes inactivos.
- `npm run test:ci` en contenedor oficial node:24 Linux, proyecto montado solo en lectura y contenedor sin red: 103 aprobadas, cero omitidas o fallidas. Incluye el control que hace fallar el check si falla/cancela/se omite Tesorería. No equivale a una ejecución remota de GitHub Actions: no hubo push.
- `npm run test:billing-ui`: aprobado en Chrome, con fechas hidratables y CSS real; transporte sintético de componentes, separado del recorrido HTTP/base anterior.
- `npm run typecheck`: aprobado al finalizar. Una ejecución concurrente con el arranque de Next encontró tipos generados todavía en reconstrucción; se repitió tras el arranque y terminó correctamente. Lint de archivos afectados: sin errores ni advertencias; lint general: cero errores y las veinte advertencias preexistentes de fixtures disciplinarias.

Se inspeccionaron visualmente las capturas de multa 390/claro y 1440/oscuro de la ejecución real. Los cuatro tamaños/temas pasaron además geometría, selección, revisión, confirmación y detalle persistido. La regresión de configuración automática detectó que el listado conserva diálogos cerrados con textarea: se corrigió la comprobación para exigir ausencia de la captura visible, conservando verificación de ruta, contexto, acuse y payload idéntico tras respuesta perdida. No se retiró el control funcional ni se cambió su servicio.

Las ejecuciones locales del runner ahora guardan evidencia únicamente en su temporal propio y lo retiran al concluir; CI conserva .artifacts/billing para su upload existente. La prueba de presentación también persiste capturas solo en CI. No se dejan imágenes nuevas en el proyecto. El proceso del primer intento de presentación, bloqueado por el sandbox, se cerró de forma específica; su repetición autorizada pasó. La aplicación local quedó disponible en http://localhost:3000, comprobada con HTTP 200.

Versión de referencia: origin/develop 0c6e7ca; revisión final sin avance pendiente y sin diff preparado para commit. Se mantienen la rama de pagos y el trabajo local anterior. Sin commit/push/merge de PR, SQL de Supabase, nuevas tarifas oficiales ni cambios de estado de Jira. La prueba humana y los pendientes delimitados arriba continúan abiertos.
