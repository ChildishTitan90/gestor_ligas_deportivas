# PDGLD-78 · Pagos manuales · Preparación 29/11/2026

**Etapa actual: PDGLD-179 (02/12/2026).** Pruebas e integración en curso; resultados y continuidad en [PDGLD-179](PDGLD-179.md). El registro histórico de entregas anteriores se conserva debajo.

**Decisión vigente sobre temporadas cerradas:** solo se permite pagar un adeudo pendiente de un cargo existente, hasta su saldo. Continúan consulta e historial. Correcciones y reversiones quedan bloqueadas; un cargo saldado no admite otro pago. Esta precisión de Víctor sustituye la respuesta inicial de «únicamente consulta».

Rama comprobada: `feat/PDGLD-78-pagos-manuales`, HEAD `13e05a4`, sin cambios locales al iniciar y 0/0 frente a `origin/develop` tras fetch. PDGLD-77 y liguilla ya están integrados. Leídas PDGLD-78/177/178/179 y las guías del proyecto. Esta entrega cubre interfaz y backend conectados; PDGLD-179 y su batería completa quedan para la segunda etapa. No hacer commit, push, merge ni cambios en Jira. No generar capturas, videos ni evidencia binaria.

**Decisión vigente, corrección explícita de Víctor:** Tesorería revisa/aprueba/rechaza comprobantes. Secretaría no consulta ni gestiona cargos, y no accede a comprobantes o su revisión. Los apartados históricos que asignaban revisión a Secretaría quedan sustituidos por esta decisión; sus pagos ya aplicados conservan autor e historial. El delegado sigue presentando y consultando envíos de su propio club.

## Contrato propuesto sobre el modelo existente

- Registrar: UUID estable de intención, cargo, importe decimal normalizado, fecha efectiva, método admitido, referencia externa cuando corresponda, comprobante privado vinculado y motivo. La identidad, ámbito, moneda y saldo vigente se resuelven en servidor.
- Consultar intención: mismos datos/huella y UUID, comprobación actual de identidad y ámbito; devuelve confirmado con folio/pago y saldo oficial, no aplicado, rechazado o incierto. La recuperación no registra otro pago.
- Revertir: pago existente y motivo obligatorio; conservar fila original, evidencia y autor; insertar `payment_voids` y acuse dentro de la misma transacción.
- Reemplazar: reversión y nuevo pago atómicos conforme a la política confirmada; no sobrescribir el movimiento original.
- Respuestas: importe aplicado, folio interno, saldo oficial como cadena, identificación del movimiento y comprobante consultable solo por Tesorería autorizada. Nunca entregar claves de Storage ni URL arbitraria enviada por el cliente.

## Hallazgos reutilizables

`payments` ya exige importe positivo Decimal(12,2), referencia única, fecha, método CASH/TRANSFER/OTHER y autor; enlaza `files`. `payment_voids.payment_id` es único. La existencia de esos métodos en SQL no decide cuáles habilitar en producto. El folio interno y la referencia bancaria deben distinguirse; revisar si hace falta una columna aditiva para esta última.

`readChargeBalanceForActor` ya suma pagos no revertidos con Prisma.Decimal y devuelve saldo preciso. `lock_charge_for_payment` bloquea el cargo; tomar primero el bloqueo RF22, después intención y cargo, y recalcular movimientos válidos. Correcciones de cargo con cualquier pago siguen bloqueadas conforme a PDGLD-77.

Reutilizar `createSupabasePrivateDocumentStorage` y `validatePrivateFileContent`: lectura acotada, bucket privado, PDF/JPEG/PNG, validación real de contenido/hash y límite técnico compartido de 10 MiB. La clave de objeto debe incluir contexto y propietario resueltos por servidor. Subir archivo no confirma un pago. Storage y PostgreSQL no constituyen una transacción distribuida.

RF22 ya concede billing CREATE/READ/UPDATE a Tesorería y READ contextual a delegados. READ de estado no concede automáticamente comprobantes ni acceso a movimientos privados. No otorgar registro de pagos a Comisión/Secretaría.

## Decisiones confirmadas por Víctor

1. Pagos positivos hasta el saldo; rechazar sobrepagos y cargos cancelados, sin saldos a favor.
2. Reversión con motivo y conservación del original; reemplazo atómico (reversión + pago nuevo); no equivale a devolución bancaria.
3. Comprobante privado obligatorio PDF/JPEG/PNG, máximo 10 MiB. Métodos Efectivo y Transferencia; referencia externa obligatoria para transferencia. Folio interno independiente.

Aceptación: «se ve bien lo que propones», 29/11/2026. El modelo SQL histórico admite OTHER y comprobante NULL; esto no habilita esas variantes para nuevos movimientos.

## Siguiente paso

Implementados contratos Zod, servicio transaccional, upload/descarga privada y controles desde el detalle actual. Humo mínimo aprobado con PostgreSQL 15 desechable, RLS, rol backend limitado, NextAuth, HTTP, Chrome y Storage de pruebas reales. No es la aceptación completa PDGLD-179. Detenerse aquí para la revisión manual de Víctor.

### Continuidad técnica

- `payment-schemas.ts`: comandos REGISTER/REVERSE/REPLACE con UUID de intención, saldo esperado y motivo. Identidad, contexto y saldo se resuelven en servidor.
- `server/payment-service.ts`: RF22 compartido → advisory de intención → cargo FOR UPDATE → pago. Decimal, huella, acuse confirmado o rechazo persistente por intención. Consultar no escribe un pago; NOT_APPLIED es una observación temporal, y el reenvío mantiene los mismos datos.
- `server/payment-receipts.ts`: prefijo por liga/temporada/cargo/actor/intención, contenido/hash real, propiedad, clave inmutable y descarga con autorización renovada. Subida y pago son fases diferentes; archivo pendiente se conserva para reintentar. No hay eliminación automática de pendientes ni transacción distribuida.
- `server/payment-queries.ts`: separa consulta de saldo de inspección de movimientos/comprobantes. Reutiliza billing CREATE/UPDATE de Tesorería; no añade concesiones humanas ni registro a Comisión. READ conserva consulta histórica de clubes inactivos; la escritura mantiene las restricciones operativas de PDGLD-77.
- `components/payment-workspace.tsx`: FormDialog y SelectField, captura/revisión/acuse, saldo estimado con enteros de centavos, errores con foco, prevención de doble envío, consulta/reenvío de intención incierta. Captura en memoria de la página, no borrador persistente: salir/recargar pierde captura y muestra advertencia.
- Migración aditiva `20261129010000_pdgld178_manual_payments`: referencia externa y vínculo de reemplazo; comprobante único; guardas SQL de importe/saldo, método, fecha, evidencia y reversión. No modifica migraciones previas ni borra datos. Preflight Docker: cero comprobantes compartidos y cero secretos MFA heredados. Aplicada al Docker manual, junto con las migraciones previas de liguilla y MFA que faltaban; 66 migraciones al día. Verificado RLS local sin cambios (deshabilitado en files/payments/payment_voids).
- `scripts/preview/runtime-plan.mjs`: INSERT limitado por columnas en payments/payment_voids; sin UPDATE/DELETE financieros. RLS se conserva en Supabase; Docker manual permanece sin RLS. El humo activa RLS solo en su contenedor desechable.
- `.env.example`: configuración sin secreto. Bucket `comprobantes-pagos` creado/verificado en Supabase de pruebas (`loaztwwpwsaqzdtdtvvj`), privado, 10 MiB, PDF/JPEG/PNG. Configurado solo en `.env.local`; no se tocaron otros buckets, imágenes ni producción.

### Plan de seguridad y publicación pendiente

Antes de Preview/Production: preflight de recibos duplicados y secretos MFA históricos; aplicar por los mecanismos revisados del repositorio; actualizar ACL del rol backend mediante runtime-plan y comprobar RLS de payments/payment_voids/files y sus políticas privadas. No conceder INSERT/SELECT financiero a anon/authenticated ni nuevos grants RF22. Crear/verificar el bucket privado con los mismos límites y sin políticas de cliente; mantener la clave exclusivamente en servidor. Este trabajo no despliega ni aplica migraciones a Supabase.

### Validación ejecutada · 29/11/2026

Node 24.9.0, Next 16.4.6, React 19.3.0, Prisma 7.10.1; PostgreSQL 15 (`postgres:15`) desechable y Chrome headless. Comandos:

```powershell
npm run typecheck
npm run lint
node --test scripts/ci/delegate-preview-privileges.test.mjs scripts/ci/production-plans.test.mjs
node scripts/test-billing-isolated.mjs --payments-smoke
```

- Typecheck y lint generales: aprobados.
- Controles de ACL y plan de migraciones: 20/20 aprobados. Se ajustó la regresión de PDGLD-77 que antes prohibía todo INSERT de pagos; sigue prohibido UPDATE/DELETE. Las fixtures SQL históricas de cargos y separación de funciones (`authorization-engine.test.ts`) ahora adjuntan metadatos explícitamente sintéticos y no pretenden demostrar una integración de Storage. Estas suites completas no se ejecutaron en esta etapa; se conserva su objetivo para la regresión de PDGLD-179.
- Humo integrado: 1 escenario aprobado, ~30 s, con registro parcial 125.50/500.00 → saldo 374.50, reenvío/consulta con mismo acuse, rechazo de misma clave con distinto motivo, delegado rechazado al registrar/descargar, comprobante descargado byte por byte, reemplazo por 100.25 → saldo 399.75, reversión → saldo 500.00 y conservación de dos pagos/dos reversiones.
- Chrome: cancelación sin envío, validación y foco en primer campo inválido, captura real de archivo, revisión del saldo 449.90 para pago 50.10, confirmación por Enter. Se corta deliberadamente la respuesta del fetch **después del commit real**, se muestra resultado pendiente y la consulta recupera el acuse sin reenviar el pago. Sin errores de hidratación/ejecución detectados. Geometría del diálogo sin desborde en claro/oscuro y 390/1440 px; esto no sustituye una revisión visual humana.
- El humo usa el bucket de pruebas real; crea comprobantes PDF ficticios en memoria y elimina únicamente sus objetos propios al terminar. Contenedor sin volúmenes y compilación temporal propios retirados. No llama CURP/INE, no toca producción ni genera capturas, videos o binarios en el repositorio.
- La prueba detectó y permitió corregir la ACL de `created_at` que Prisma inserta al crear pagos/reversiones. No se ampliaron permisos humanos ni UPDATE/DELETE financieros.
- `prisma migrate deploy` en Docker local verificado: aprobado. No se ejecutó en Supabase. El login local respondió HTTP 200.
- Fetch final de `origin/develop`: sigue en `13e05a4`, 0/0 respecto de HEAD; revisión de diff conserva MFA, liguilla y cargos ya integrados. Sin commit, push, merge ni cambios de estado en Jira.

### Recorrido manual para Víctor

Servidor preparado en [localhost:3000](http://localhost:3000/login). Usar la cuenta existente `tesoreria-local` y su contraseña actual; no se crearon cuentas ni se cambiaron contraseñas en esta entrega. Si la cuenta tiene segundo factor activo, completar el desafío vigente.

1. Entrar a **Cargos**, abrir [Monarcas Morelia · Inscripción](http://localhost:3000/treasury/charges/2f3e1f40-244f-407c-bd8c-70eae8dfd555) (cargo local 125.75 MXN) o [Pumas · Cancha](http://localhost:3000/treasury/charges/b25af84b-259e-4f35-a917-336d4433e071) (75.50 MXN). Consultar el saldo actual antes de capturar: las pruebas manuales sí persistirán en Docker.
2. **Registrar pago**: importe parcial menor o igual al saldo, fecha efectiva no futura, Efectivo o Transferencia (con referencia), PDF/JPG/PNG ficticio admisible y motivo. Revisar destinatario, importe y saldo estimado; confirmar y esperar el acuse.
3. Cerrar el diálogo y comprobar saldo, folio, responsable, motivo y descarga privada. Registrar el resto del saldo para probar pago total si se desea.
4. **Reemplazar pago** con un nuevo comprobante y motivo; comprobar que el original queda revertido y el movimiento nuevo enlaza al original. **Revertir pago** exige motivo y conserva evidencia/historial. La reversión no devuelve dinero bancario.
5. Probar cancelar y descartar, errores de importe/fecha/archivo, ambos temas, móvil y teclado. Con una cuenta delegada autorizada comprobar consulta del estado sin expediente privado; otros clubes no deben ser accesibles.

El diálogo conserva captura y archivo solo en memoria mientras siga montada la página. Salir/recargar advierte pérdida de captura; no hay borrador persistente entre recargas. Tras una respuesta incierta, mantener la página, consultar resultado y solo reenviar los mismos datos cuando se ofrezca. Si se pierde la página, consultar primero el historial oficial y el folio antes de intentar otro registro.

### Pendientes y siguiente etapa

Esperar revisión manual y correcciones de Víctor. No comenzar automáticamente PDGLD-179. Pendientes de esa etapa: matriz 15/17, concurrencia/sobrepago simultáneo, rollback inyectado, revocaciones y alcance exhaustivos, archivos ajenos/corruptos, incertidumbre y reintentos concurrentes, regresiones completas y conexión del nuevo runner al workflow/check requerido. El humo nuevo es opt-in local con acceso a Storage de pruebas; no se declara ejecutado en CI ni se agregan secretos al workflow en esta etapa.

Publicación en Preview/Production pendiente del plan anterior. No se desarrolla PDGLD-79 completo, multas de PDGLD-27, pasarela, saldos a favor ni devoluciones bancarias. El saldo reutilizable de PDGLD-77 se mantiene para PDGLD-79; refleja pagos vigentes y excluye reversiones.

## Ampliación autorizada · transferencia del delegado y tarjeta demo · 29/11/2026

Víctor aprobó «me parece perfecto el plan dale»: delegado presenta comprobante privado de su club; Secretaría recibe una bandeja/contador y aprueba o rechaza con motivo; la aprobación registra el pago y reduce saldo de forma atómica. Esta decisión sustituye el alcance anterior que dejaba a Secretaría solo lectura y al delegado solo consulta. No se concede billing CREATE/UPDATE a estos roles: se añade payment-submissions CREATE/READ contextual al delegado y READ/APPROVE a Secretaría. Tesorería conserva altas directas, correcciones y reversiones.

En curso:
- Nueva migración 20261129020000_pdgld78_payment_submissions, aún sin aplicar a Docker manual: tabla de trámite payment_submissions (no otro ledger financiero) y cuenta receptora billing_bank_accounts. Reutiliza payments/payment_voids/files. Instalación de permisos auditada, idempotente y sin restaurar concesiones revocadas.
- Rutas API de presentación, consulta de la misma intención, revisión y comprobante; rechazos de negocio cercados por intención. Orden RF22 → intención → cargo → solicitud; verificación de Storage fuera de la transacción, reautorización antes de efectos.
- Bandeja /treasury/payments, historial en el cargo y configuración de cuenta /treasury/charges/bank-account. No inventar datos bancarios: mientras no se configuren se indica su ausencia. El aviso es bandeja/contador al consultar/refrescar; no se envían correos ni push.
- Tarjeta es exclusivamente demostración local en el navegador, con saldo/historial separados del oficial. Datos permitidos: 4242 4242 4242 4242 o 5555 5555 5555 4444, 12/30, 123. Solo se guarda una referencia de ejemplo por usuario; nunca PAN/CVV, sin envío a APIs. Giro mediante las caras de la guía INE, frente para número/fecha y reverso al enfocar CVV; respeta movimiento reducido. Se validará la persistencia de la referencia y ausencia de escrituras financieras.
- Humo existente ampliado con tests/e2e/payment-submission-journey.mjs, sesión/SQL/Storage reales para transferencia y controles de tarjeta de demostración. Sin capturas ni binarios. Primera ejecución detectó que los grants debían usar el instalador auditado ya existente; corregido antes de aplicar a una base persistente.

Siguiente paso: completar humo, corregir, actualizar plan de seguridad con checksum exacto, aplicar solo a Docker local, verificar cuentas actuales y documentar recorrido manual. No commit/push/merge/Jira; no producción ni pasarela real. Seguir pendientes la aceptación humana y PDGLD-179 completo.

### Resultado de la ampliación y acceso local

La ampliación está implementada y disponible para revisión manual. La migración 20261129020000_pdgld78_payment_submissions se aplicó únicamente a Docker local; hay 67 migraciones al día. Se comprobó el instalador RF22 y se verificaron los grants nuevos de delegado-local-01 (CREATE/READ contextual) y consulta-local (READ/APPROVE). No se alteraron contraseñas, clubes ni documentos anteriores.

El primer servidor manual conservaba el cliente Prisma anterior y devolvía la pantalla de indisponibilidad; se reinició solo el proceso Next del proyecto previamente iniciado por el agente, después de verificar ruta y PID. Después se comprobó con sesión real y Chrome propio que el cargo local de Monarcas (2f3e1f40-244f-407c-bd8c-70eae8dfd555) muestra Informar transferencia y Pagar con tarjeta · Demostración. Esta comprobación local no creó pagos.

El humo ampliado `node scripts/test-billing-isolated.mjs --payments-smoke` pasó en PostgreSQL 15 desechable con rol limitado/RLS, NextAuth y Storage de pruebas reales (~56 s de escenario): conservó la regresión mínima de Tesorería y comprobó envío pendiente sin reducir saldo, consulta idempotente, clave con contenido distinto rechazada, permisos y archivo de otro ámbito denegados, dos aprobaciones simultáneas aplicadas una sola vez, consulta del resultado y recorrido real delegado → bandeja de Secretaría → acuse de aprobación persistido.

La tarjeta usa transporte completamente simulado en cliente: giro al enfocar CVV y retorno al número, movimiento reducido, geometría 390/1440 y temas, aprobación demo y referencia de tarjeta ficticia recuperada del navegador. Se verificó que el contador de pagos de PostgreSQL no cambió y que localStorage solo conserva el identificador público de la tarjeta de ejemplo, sin PAN ni CVV. No se integra Stripe/Mercado Pago ni se realizan cobros. Las transferencias, en cambio, sí persisten y se aplican al saldo oficial solo tras revisión autorizada.

Recorrido para Víctor:
1. Delegado: entrar como delegado-local-01 (contraseña actual de demostración), ir a Cargos → Monarcas → Informar transferencia. La referencia muestra «Ej. 1234567 o clave de rastreo…». Capturar importe/fecha/referencia/motivo, adjuntar comprobante y revisar antes de enviar. Confirmar que queda Pendiente de Secretaría y la deuda no disminuye.
2. Secretaría: entrar como consulta-local → Pagos por revisar. El contador corresponde al ámbito autorizado y se actualiza al consultar/refrescar la app; no es un aviso push o por correo. Abrir archivo, revisar contra el movimiento bancario y aprobar/rechazar con motivo. El diálogo conserva el acuse hasta cerrarlo; después se actualiza la bandeja. Aprobar actualiza payments y la solicitud en una transacción; rechazar conserva evidencia sin crear un pago.
3. Delegado: volver al cargo y consultar decisión, motivo, responsable y saldo. Puede acceder a los comprobantes presentados de su club mediante el permiso acotado; no a otros clubes ni al expediente general de pagos de Tesorería.
4. Tarjeta demo: elegir Pagar con tarjeta · Demostración → Agregar tarjeta de ejemplo. Escribir uno de los números de ejemplo, 12/30 y 123. Ver giro por foco, guardar referencia ficticia, revisar y probar aprobado/rechazado/pendiente. El saldo oficial permanece intacto. La referencia guardada es propia de esta cuenta/navegador, no un token de una pasarela. Se puede olvidar la tarjeta y reiniciar el saldo demo desde el diálogo.
5. Tesorería: conserva Registrar pago/Reemplazar/Revertir y configura la cuenta receptora desde Cargos → Cuenta receptora. No se inventó cuenta ni CLABE local: mientras no se publique se muestra la ausencia. No efectuar transferencias reales a números de ejemplo.

Seguridad de Preview/Production: checksum exacto del plan privado en scripts/ci/production-plans.mjs, tablas sin grants API y RLS condicional de Supabase, runtime-plan con INSERT/UPDATE por columnas y sin DELETE; solicitudes terminales inmutables y relación SQL obligatoria entre aprobación, pago, cargo, importe, fecha, referencia y comprobante. El instalador de permisos se ejecuta una vez usando el actor del seed aprobado y no restaura concesiones retiradas. No se aplicó a Supabase ni se cambiaron datos de producción.

Quedan pendientes la revisión manual de Víctor, la matriz completa PDGLD-179 y sus escenarios exhaustivos/CI. Los comandos de humo son opt-in locales; esta entrega no se declara aceptada por CI ni cerrada en Jira.

### Ajuste solicitado por Víctor: cuenta receptora ficticia

Se habilitó BILLING_DEMO_ENABLED=true únicamente en .env.local. Cuando no hay cuenta real publicada, el delegado ve Banco de demostración, beneficiario Liga Municipal · Cuenta ficticia y CLABE de ejemplo 000000000000000000, con aviso explícito «Solo para pruebas. No realices transferencias reales a estos datos». Es una referencia visual de demostración, no un registro bancario publicado ni una conexión con un banco. Si Tesorería configura una cuenta real, esa configuración tiene prioridad. .env.example deja la demostración deshabilitada por defecto. No se guardó una cuenta ficticia como cuenta real en PostgreSQL y no se ejecutaron transferencias.

Comprobación final del ajuste: Chrome con sesión real de delegado-local-01 confirmó en el cargo local de Monarcas ambas opciones de pago y, al abrir Informar transferencia tras la hidratación, la cuenta ficticia y su aviso de no transferir. Typecheck y lint generales pasaron; el lint de los últimos tres archivos ajustados también pasó. Los 20 controles de ACL/migraciones pasaron y el fetch final de develop conserva 0/0 en 13e05a4. Sin commit, push, merge ni modificaciones de producción. No se generaron capturas.

### Tarjeta aprobada y visible para Tesorería · ajuste de Víctor

Nueva petición: la tarjeta ficticia debe aprobarse siempre y permitir presentar el recorrido completo hasta Tesorería. Se retiraron el selector de rechazo/pendiente y el saldo aislado en localStorage. Se mantiene la animación y el guardado exclusivo de referencias de tarjetas ficticias, sin enviar PAN/CVV.

El acuse se guarda en servidor como CARD_DEMO_PAYMENT en audit_logs (una intención/huella estable), sin insertar ni modificar payments, payment_voids o cargos. Las lecturas autorizadas del listado y detalle componen el saldo compartido de demostración y muestran Pago total · Simulado cuando llega a cero; el detalle muestra también saldo sin simulaciones y el historial con delegado, importe, tarjeta ficticia y folio. No es una pasarela ni un pago bancario. La consulta/reintento concilia el mismo acuse tras respuesta perdida; monto y destinatario se validan bajo el bloqueo del cargo. Un importe inválido o un usuario sin permiso no se aprueban por tratarse de una demo.

El endpoint está deshabilitado fuera del entorno local: exige BILLING_DEMO_ENABLED=true, NODE_ENV distinto de production y DATABASE_URL de localhost/127.0.0.1 con nombre gestor_ligas_dev o el patrón exacto del contenedor desechable. No crea un segundo modelo financiero ni necesita migraciones nuevas. Es una proyección identificada para la presentación que ahora puede consultar Tesorería, no dinero recibido por la Liga.

En curso la repetición del humo: conserva pruebas de transferencias y añade acuse de tarjeta compartido tras corte de respuesta, reenvío/misma clave con contenido distinto, saldo total simulado visible en listado/detalle de Tesorería y preservación de payments. Se ajustó la espera de foco de la prueba a requestAnimationFrame antes de comprobarlo.

Resultado del ajuste de tarjeta compartida: pasó `node scripts/test-billing-isolated.mjs --payments-smoke` en ~62 s de escenario con NextAuth, Chrome, PostgreSQL 15/RLS y Storage de pruebas reales. Se acreditó el giro/foco, el acuse compartido tras pérdida deliberada de respuesta, deduplicación y rechazo de clave con contenido distinto. Un cargo sintético de 125.75 quedó con saldo de demostración 0.00 y Tesorería lo vio en listado/detalle como Pago total · Simulado, con @delegate176 como autor; payments conservó cero movimientos en ese cargo. Las transferencias y la regresión mínima de Tesorería también pasaron.

Se comprobó por separado, sin conexiones SQL, que el servicio rechaza antes de Prisma destinos remotos, nombres de base ajenos, NODE_ENV=production y flag de demo deshabilitado. Typecheck y lint generales aprobados. Sin migraciones nuevas para este ajuste, sin datos de producción ni cobros reales. No se ejecutó automáticamente el pago simulado en el cargo local de Víctor: debe hacerlo el delegado durante la revisión manual. Las entradas antiguas que solo existían en localStorage no se convierten en acuses del servidor.

Para la presentación: delegado-local-01 → Cargos → Monarcas → Pagar con tarjeta · Demostración → tarjeta de ejemplo → importe total del saldo (precargado) → revisar → Simular pago aprobado → esperar acuse. Después tesoreria-local → refrescar Cargos → Monarcas: Pago total · Simulado / saldo de demostración cero y movimiento con autor. El detalle conserva visible el saldo sin simulaciones. Ambos usuarios mantienen sus contraseñas actuales. No commit/push/merge ni cierre de historia; revisión humana y PDGLD-179 completo siguen pendientes.

### Corrección solicitada: cargo cubierto no admite otro pago

Se unificó el saldo disponible de la operación con el mostrado en pantalla: en el entorno de demostración descuenta también las tarjetas ficticias confirmadas; fuera de ese entorno conserva el saldo contable real. readPaymentWorkspace ya no concede canRegister si no hay saldo y la UI oculta Registrar pago, muestra Cargo cubierto y evita el texto contradictorio de que no hay pagos cuando existe la tarjeta simulada.

El servidor vuelve a comprobar el saldo bajo el bloqueo del cargo, antes de leer el comprobante y de nuevo antes de escribir. CHARGE_SETTLED rechaza un alta nueva sobre un cargo cubierto, cercando la intención rechazada; consultar o repetir una operación ya confirmada sigue recuperando su acuse. El mismo saldo limita importes parciales, nuevas transferencias y su aprobación. Las correcciones/reversiones trazables existentes se conservan y payments sigue sin recibir los pagos de tarjeta ficticia.

Se extrajo el cálculo contable a server/payment-balance.ts para reutilizarlo sin ciclos; card-demo.ts calcula el disponible de demostración y payment-service.ts mantiene la exportación previa de paymentBalance para sus consumidores. No se requieren migraciones nuevas.

Verificación local con sesión real de tesoreria-local en Monarcas: cargo cubierto=true, Registrar pago visible=false, sin modificar movimientos. En curso la regresión HTTP/Chrome/PostgreSQL 15: comprueba botón ausente y POST directo/repetido rechazado con CHARGE_SETTLED, además de los recorridos anteriores. Typecheck y lint aprobados en este ajuste.

### Presentación refinada para la demostración

Se simplificó el lenguaje del checkout y del detalle para seguir un recorrido de producto: Pagar con tarjeta → Agregar tarjeta → Revisar pago → Pagar → Pago aprobado; al cubrir el importe aparece Cargo pagado y no se permite otro registro. Se mantienen los pasos, la tarjeta que gira al enfocar CVV y los acuses/permisos reales del backend de pruebas.

Se retiraron las repeticiones de «simulado» en títulos y acciones. La interfaz conserva un indicador discreto y visible Modo de pruebas; el checkout explica junto a él que no se realizarán cobros reales. El saldo sin operaciones de prueba y su explicación se agrupan en Información del entorno de pruebas. Los datos ficticios de tarjeta quedan en una ayuda desplegable. No se presenta una integración bancaria inexistente como cobro real ni se envían/guardan PAN/CVV. El listado y el historial conservan su identificación de pruebas.

La corrección de cargo cubierto ya pasó el humo anterior (~80 s de escenario): botón ausente, POST directo y reenvío rechazados con CHARGE_SETTLED y ningún movimiento adicional, además de transferencias y tarjetas. Se repite ahora el recorrido con los textos simplificados. No hay cambios de migraciones ni de datos de producción para estos ajustes.

Resultado final del refinamiento: humo integrado aprobado (~83 s de escenario), incluida la identificación visible de Modo de pruebas, tarjeta animada, acuse compartido, transferencias/revisión, saldo total y bloqueo HTTP de un segundo registro. Typecheck y lint generales aprobados. Fetch/comparación final de origin/develop: 0/0 en 13e05a4; diff sin errores de espacio y sin cambios preparados para commit. La vista local de Monarcas con tesoreria-local también se verificó: cargo cubierto y Registrar pago ausente. Sin commit/push, sin cobros ni cambios en producción. Se conserva la pausa para revisión manual del usuario antes de PDGLD-179 completo.

### Correcciones de revisión manual: cargo pagado, filtro e historiales

Estado vigente del recorrido: un cargo saldado no admite otro registro de Tesorería ni otra transferencia/tarjeta del delegado. La vista oculta las entradas y muestra Pagado junto al saldo. El servidor rechaza un envío directo/repetido con CHARGE_SETTLED antes de exigir un comprobante nuevo y vuelve a verificar bajo bloqueo; las consultas de intenciones ya confirmadas conservan su acuse.

Modificar cargo queda bloqueado con cualquier pago asociado, incluyendo abonos parciales y tarjetas confirmadas en el entorno local de pruebas. queries.ts determina la capacidad con los movimientos existentes; service.ts comprueba la misma regla dentro de la transacción tras bloquear el cargo. CHARGE_HAS_PAYMENTS conserva importe, vencimiento, versión e historial. Los pagos revertidos también conservan el bloqueo de modificación del cargo, conforme a la regla anterior; las correcciones de pagos mantienen su recorrido con motivo.

El nuevo filtro paymentStatus=PAID/PENDING calcula importes con Prisma.Decimal sobre la colección completa autorizada antes de paginar. Cuenta solo pagos vigentes y, exclusivamente en el entorno permitido, acuses confirmados de tarjeta de prueba. La consulta usa snapshot RepeatableRead para conservar el mismo estado entre filtro, conteo y filas. No concede permisos nuevos. Pagado se destaca con texto, check y tokens positivos en listado/detalle; conserva Modo de pruebas cuando corresponda.

TransferHistory y CardDemoHistory no muestran bloques vacíos. Un cargo pagado únicamente con tarjeta no muestra Transferencias informadas vacía; un cargo con transferencias conserva su historial y no muestra tarjeta vacía. No se borraron registros.

Última corrección visual solicitada: se eliminaron los paneles duplicados Cargo pagado/Estado del cargo. PaymentWorkspace no dibuja un bloque sin movimientos ni acciones disponibles; conserva los movimientos contables existentes y un formulario/acuse o intención incierta en curso. El indicador de Pagado permanece junto al saldo, con Modo de pruebas cuando corresponda. No hay un bloque Movimientos sin simulaciones. Chrome local con la sesión del delegado de Monarcas confirmó la ausencia de esos bloques y del historial vacío de transferencias.

Archivos principales de estas correcciones: server/card-demo.ts, payment-balance.ts, payment-service.ts, submission-service.ts, payment-queries.ts, queries.ts y service.ts; componentes charge-payment-status.tsx, charge-list.tsx, charge-details.tsx, transfer-submission.tsx, card-payment-demo.tsx y payment-workspace.tsx; página de detalle, types.ts, presentation.ts y feedback.ts. No requieren migraciones nuevas.

Verificación local de solo lectura con Chrome y sesiones reales en el cargo de Monarcas 2f3e1f40-244f-407c-bd8c-70eae8dfd555: tesoreria-local y delegado-local-01 ven Pagado y el bloqueo de modificación, sin botones Modificar cargo, Registrar pago, Informar transferencia o Pagar con tarjeta. No se modificaron sus datos durante la comprobación.

Regresión aprobada: `node scripts/test-billing-isolated.mjs --payments-smoke` (~102 s de escenario final), con PostgreSQL 15 desechable, rol limitado/RLS, NextAuth, Chrome y Storage de pruebas reales. Se amplió el recorrido existente para enviar una modificación desde una pantalla abierta antes del cobro y reenviarla por HTTP, comprobar captura/historial intactos, bloquear otra transferencia y verificar filtro/conteo/paginación/ámbito con 29 cargos. También comprobó ausencia de historiales vacíos y paneles repetidos, selección por teclado y geometría 390/1440 claro/oscuro. El primer intento detectó un selector del test que pulsaba el botón de apertura situado detrás del diálogo; se corrigió para enviar el formulario del diálogo. No fue un acuse de modificación ni se alteró el cargo.

Typecheck y lint generales aprobados en el estado final. Fetch final y comparación contra origin/develop: 0/0, base 13e05a4 más cambios locales sin commit; sin reversiones de funcionalidades integradas ni cambios preparados para commit. Sin migraciones nuevas para estas correcciones.

Para retomar: refrescar /treasury/charges y probar Estado del pago → Pagados → detalle. Mantener la pausa para revisión humana antes de la batería completa PDGLD-179/CI; este humo opt-in no acredita esa matriz ni su integración futura en CI. Sin commit, push, merge o cierre de historia; sin capturas ni cambios de producción.

### Placeholders de cuenta receptora

bank-account-form.tsx añade ejemplos en Banco, Beneficiario, CLABE y Motivo del cambio sin modificar valores existentes ni publicar una cuenta. Registro ficticio compartido por chat: Banco de pruebas; Liga Municipal de Morelia · Pruebas; CLABE 000000000000000000; motivo Configuración de cuenta ficticia para pruebas manuales. El registro cumple bankAccountSchema, incluidos 18 dígitos y dígito verificador; eso no acredita titularidad ni una cuenta bancaria operativa.

Typecheck y lint del componente aprobados. Chrome con sesión local de Tesorería confirmó los cuatro placeholders y sus etiquetas, 390/1440 claro/oscuro sin desbordamiento, Escape y retorno del foco. Comprobación de solo lectura, sin publicar ni alterar cuentas, sin capturas. Conservada la pausa para prueba manual.

### Salida tras confirmar cargos automáticos y diagnóstico local

automation-settings.tsx sustituye el formulario por el acuse confirmado y navega a /treasury/charges conservando liga/temporada. El enlace Ir a Cargos permanece como alternativa durante la navegación. Confirmado no admite otra revisión/envío desde esa instancia. Error o incertidumbre no navegan y conservan la misma intención.

Consulta local de solo lectura ante la pregunta de Víctor: la temporada 68284de3-b41c-4285-82e7-b083b0ef230f tiene regla de arbitraje habilitada, revisión 1, importe 200.00, jornadas 1–5 y vencimiento 6 días desde emisión. Sus 10 partidos están en DRAFT y hay 0 cargos REFEREE_FEE. Los borradores no son partidos programados elegibles: la generación requiere estado SCHEDULED/CONFIRMED/RESCHEDULED, fecha y cancha, fase regular y jornada dentro de la regla. No se aprobaron calendarios ni se modificaron sus datos para comprobarlo.

Se reutiliza billing-automation-journey.mjs para verificar que la respuesta perdida no navegue y que recuperar el mismo envío avance al listado sin duplicar la revisión. El recorrido ya no genera capturas binarias. Resultado: `node scripts/test-billing-isolated.mjs --automation-only` aprobado, 12 comprobaciones en PostgreSQL 15 desechable, perfil limitado/RLS, HTTP/NextAuth y Chrome (~35 s de escenario). Incluye navegación con contexto, dos envíos idénticos tras pérdida de respuesta y una sola revisión, cancelación, móvil/escritorio y temas; también programación real crea arbitraje, DRAFT/descanso no cobran, concurrencia, cambios de tarifa, rollback y exclusión de liguilla. Typecheck y lint pertinentes aprobados. La explicación de la configuración ahora menciona expresamente los partidos en borrador.

El fetch final conserva base 13e05a4 y 0/0 con origin/develop. Sin commit, push, merge, capturas ni cambios de datos locales o de producción para este ajuste; sigue pendiente la aceptación humana y la etapa completa PDGLD-179.

### Consulta explícita de configuración vigente

Corrección pedida por Víctor: al seleccionar una temporada/evento ya configurados no se abre un formulario precargado. automation-settings.tsx presenta un resumen de estado, importe, plazo, jornadas y revisión. Modificar configuración abre la edición con los valores actuales; Cancelar edición confirma descarte si corresponde, vuelve al resumen y restaura el foco. Si no hay regla, se ofrece Configurar cargos automáticos. Se conservan los controles de permiso/versión del servidor, la intención ante incertidumbre y la salida al listado solo tras acuse.

Typecheck y lint pertinentes aprobados. El diagnóstico `node scripts/test-billing-isolated.mjs --automation-only` volvió a pasar las 12 comprobaciones en PostgreSQL 15 desechable con RLS, HTTP/NextAuth y Chrome (~35 s de escenario). El recorrido comprueba consulta sin campos, edición explícita, cancelar/rechazar descarte, reapertura con valores guardados, foco, cancelación del diálogo, recuperación idempotente y navegación posterior al listado.

Comprobación adicional de solo lectura con tesoreria-local en la temporada local: regla de arbitraje de 200.00 visible como resumen; edición por teclado y cancelación con retorno del foco; 390/1440 y claro/oscuro sin desbordamiento. No se guardaron cambios ni se generaron cargos locales durante esta comprobación. La primera comprobación temporal leyó el título del resumen en lugar del contenedor; se corrigió el selector y se repitió satisfactoriamente. Sin capturas ni modificaciones de producción; se mantiene la revisión humana pendiente.

Placeholders por concepto en charge-capture.tsx: inscripción, arbitraje, cancha y multa muestran un ejemplo propio en Motivo del cargo; sin selección hay una ayuda general. Typecheck y lint pertinentes aprobados. Chrome local con sesión de Tesorería comprobó los cuatro cambios de ejemplo, motivo vacío sin precarga, conservación del texto al cambiar de concepto y 390/1440 claro/oscuro sin desbordamiento. No se envió el formulario ni se crearon cargos. La multa continúa bloqueada por PDGLD-27; el ejemplo no aporta una resolución oficial.

transfer-submission.tsx añade ejemplos específicos de los cuatro conceptos en Motivo o aclaración de Informar transferencia, mediante un mapa tipado por concepto. Typecheck y lint pertinentes aprobados. Chrome con sesión local del delegado verificó el ejemplo de cancha con motivo vacío, 390/1440 claro/oscuro sin desbordamiento y cierre por Escape. No se enviaron formularios, comprobantes ni pagos; la comprobación renderizada correspondió a cancha, y el resto de variantes se revisó en código/tipos.

### Bloqueo de tarjeta con transferencia pendiente

Petición de Víctor: impedir tarjeta después de presentar un comprobante. DelegatePaymentOptions coordina los controles actuales sin duplicar sus servicios: captura/resultado incierto bloquean el cambio de método y una solicitud PENDING persistida mantiene el bloqueo tras refrescar. La pantalla explica que Secretaría debe revisar el comprobante. El callback de TransferSubmission conserva el bloqueo durante la llegada del acuse/refresh y consulta el estado actualizado de esa solicitud para liberarlo tras la decisión. Se mantienen montados los diálogos y la consulta de operaciones anteriores.

card-demo.ts comprueba solicitudes PENDING del cargo después de autorizar y bloquear la misma fila utilizada por envío/revisión. Una tarjeta nueva se rechaza con TRANSFER_PENDING y conserva el rechazo por intención en audit_logs. Consultar/repetir una tarjeta ya confirmada recupera su acuse; una intención rechazada no se aplica automáticamente después de aprobar/rechazar la transferencia. Tras revisión, una intención nueva puede pagar solo el saldo disponible. No convierte la tarjeta ficticia en un movimiento bancario ni modifica permissions, esquema o migraciones.

Se amplió el humo existente con bloqueo HTTP directo/repetido, ausencia de nuevos acuses de tarjeta, persistencia del bloqueo tras recarga, bloqueo durante captura y tras acuse, aprobación parcial y rechazo que liberan una intención nueva. Resultado: `node scripts/test-billing-isolated.mjs --payments-smoke` aprobado (~92 s de escenario), PostgreSQL 15 desechable con RLS/perfil limitado, HTTP/NextAuth, Chrome y Storage de pruebas reales. Conservó además los recorridos de tarjeta, respuesta perdida, transferencias, revisión, filtros, edición bloqueada de cargos pagados y teclado/temas/móvil. Typecheck y lint pertinentes aprobados. Sin cambios financieros de los registros locales para las pruebas.

Se mantienen base 13e05a4 y 0/0 contra origin/develop al fetch final, sin commit, push, capturas ni modificaciones de producción. No se ejecutó la batería completa PDGLD-179; la revisión manual sigue abierta.

### Responsable corregido: Tesorería y retiro de Cargos de Secretaría

Se corrigieron los textos del envío, pasos, acuse, estado PENDING, historial, bloqueo de tarjeta y bandeja. La autorización sigue siendo por permiso/acción/ámbito de servidor, sin reglas de rol en los controles. La matriz inicial ahora concede payment-submissions READ/APPROVE a TREASURER y retira billing READ y payment-submissions READ/APPROVE de SECRETARY. No se cambian los permisos contextuales del delegado ni se concede registrar pagos a Comisión.

La migración adicional 20261129030000_pdgld78_treasury_transfer_review conserva intactas las migraciones anteriores. Cambia concesiones de roles con bloqueo RF22 y auditoría, y guarda un marcador de instalación nuevo. La función privada install_treasury_transfer_review_permissions se integra al seed; el instalador anterior se convierte en una entrada compatible a la corrección, para que no restaure el acceso equivocado de Secretaría. Repetir cualquiera de ellos no restaura revocaciones posteriores. No crea tablas ni cambia políticas RLS/ACL de datos: los instaladores permanecen sin EXECUTE para PUBLIC, anon, authenticated, service_role y el backend Preview. La conexión de migraciones propietaria los ejecuta; la aplicación sigue usando sus permisos por columnas actuales.

Plan Preview/Production: aplicar la migración adicional mediante el flujo habitual con el migrador y comprobar las concesiones de ambos roles. RLS de Supabase y grants de las tablas privadas se conservan; no hace falta un plan de tabla nueva. No se ejecutó contra Supabase. Docker local mantiene su decisión de RLS deshabilitado.

Aplicada únicamente en gestor_ligas_dev tras comprobar destino localhost y que la única migración pendiente era la corrección nueva. Verificado: Secretaría sin concesiones de billing/payment-submissions; Tesorería con READ/APPROVE de comprobantes y su ámbito original. No se alteraron solicitudes, archivos, pagos, saldos, contraseñas ni autores previos.

Prueba local con tesoreria-local: Pagos por revisar visible, comprobante privado respondió HTTP 200 y diálogo Revisar transferencia accesible. No se aprobó ni rechazó ningún comprobante del usuario. Con consulta-local se verificó ausencia de navegación de cargos/pagos, detalle directo denegado y comprobante privado HTTP 403.

Resultado final: `node scripts/test-billing-isolated.mjs --payments-smoke` aprobado (~106 s de escenario) en PostgreSQL 15 desechable con perfil limitado/RLS, NextAuth, Chrome y Storage de pruebas reales. Comprueba upgrade desde concesiones anteriores, no restaurar permisos revocados al repetir instaladores, función privada, revisión/archivo por Tesorería y denegación a delegado, Secretaría y Tesorería de otra liga, aprobación concurrente aplicada una vez con autor de Tesorería, acceso desde detalle y bandeja, sin navegación/consulta de cargos para Secretaría y las regresiones de tarjeta/transferencias/filtros. Un intento intermedio detectó interferencia entre cookies cambiadas artificialmente por la prueba y una respuesta tardía de SessionActivity; se dejó la comprobación negativa de Secretaría al final, fuera del checkout, y se repitió satisfactoriamente. La comprobación local con sesiones independientes también pasó.

Typecheck y lint generales aprobados; 20 controles de planes de migración y ACL Preview aprobados. Fetch final: 0/0 con origin/develop en 13e05a4; diff sin errores de espacio ni archivos preparados para commit. No se ejecutó PDGLD-179 completo ni se cerró la historia.

Para probar manualmente: tesoreria-local → Pagos por revisar → Revisar comprobante → vista previa integrada → motivo → Revisar decisión → Aprobar y registrar pago o Rechazar comprobante → acuse. También se puede abrir el cargo y usar el historial de transferencias; Ver comprobante consulta el archivo sin decidir sobre el pago. Solo aprobar registra el pago; el importe total cubierto deja Pagado, un abono conserva saldo pendiente. consulta-local conserva sus funciones de Secretaría y pierde Cargos/Pagos por revisar. Refrescar para actualizar una sidebar persistente. Se mantiene la pausa de revisión humana, sin commit/push ni cierre de historia.

### Vista previa dentro de la revisión y motivos por decisión

Revisar transferencia ahora carga el comprobante autorizado dentro del diálogo: iframe PDF o imagen con ajuste/zoom, reutilizando PrivateDocumentMedia extraído del visor privado existente. Se retiró el enlace de pestaña nueva de la bandeja y del historial. Los registros ya revisados y los envíos consultables por el delegado conservan Ver comprobante en un diálogo de consulta sin aprobación. No se agregaron dependencias, tablas, migraciones ni permisos.

TransferReceiptPreview consulta el endpoint binario privado con credenciales same-origin, cache no-store e identidad esperada. El servidor comprueba esa identidad opcional contra la sesión y conserva autorización de archivo/ámbito, validación y headers privados. Nunca expone una URL de Storage; el Blob vive solo durante la vista, aborta cargas al cerrar, se revoca y vuelve a autorizar al abrir/reintentar. Las decisiones conservan sus servicios e idempotencia anteriores. Error de vista previa no borra motivo/decisión ni afirma un pago.

El placeholder de aprobación propone cotejar importe/referencia con el movimiento bancario; el de rechazo explica una discrepancia. Son ayudas de texto, no motivos precargados. Las imágenes usan alt, los PDF título accesible, y carga/error/reintento conservan el foco del proceso. La visualización de PDF depende del visor nativo del navegador, como el componente compartido anterior.

Comprobación local con tesoreria-local y el comprobante pendiente del usuario: PDF embebido en el diálogo, sin enlaces externos ni pestañas nuevas, placeholders al cambiar decisión, 390/1440 y claro/oscuro sin desbordamiento, cierre por Escape/retorno del foco y Blob revocado. No se aprobó/rechazó el comprobante y no se guardaron capturas.

La regresión existente del visor privado compartido pasó con transporte sintético: imagen/PDF, zoom, cierre por teclado, vencimiento y acceso denegado sin descargar. El humo `node scripts/test-billing-isolated.mjs --payments-smoke` pasó (~104 s de escenario) con HTTP/NextAuth/PostgreSQL 15/Storage de pruebas reales: PDF/PNG en el diálogo, errores de transporte simulados con reintento conservando captura, placeholders y motivo conservado al cambiar decisión, identidad esperada/ámbito, consulta sin acciones financieras de archivos ya revisados, Blob revocado, foco y revisión persistida. La fixture PNG se genera en memoria para cumplir la decodificación estricta; no se guarda en el proyecto. El fallo de transporte se mantiene hasta el reintento para que React Strict Mode no lo consuma durante un montaje cancelado. Se corrigió además el clic programático del test para enfocar el control antes de pulsarlo, reproduciendo el foco del recorrido real.

Typecheck y lint generales aprobados, junto con el lint del recorrido ajustado. Fetch final: 0/0 contra origin/develop en 13e05a4; diff sin errores de espacio ni archivos preparados para commit. Sin nuevas migraciones para la vista previa, sin capturas, sin commit/push y sin decisiones sobre comprobantes del usuario ni cambios de producción. La validación completa PDGLD-179 y la aceptación humana siguen pendientes.

### Un comprobante pendiente por cargo y rechazo visible (29–30 de noviembre de 2026)

Mientras existe una transferencia PENDING, Informar transferencia y Pagar con tarjeta quedan bloqueados. Ver envío y Ver comprobante conservan la consulta del envío original; las intenciones inciertas mantienen consulta/reintento con su misma clave. El servidor comprueba el cupo antes de subir otro archivo y antes de crear la solicitud, autorizando cada acceso y serializando las creaciones con el bloqueo del cargo existente. Una intención rechazada por TRANSFER_PENDING no se aplica después de que Tesorería resuelva el envío anterior.

La migración aditiva 20261129040000_pdgld78_one_pending_transfer crea un índice único parcial sobre charge_id para status PENDING. Impide que dos operaciones creen comprobantes simultáneos en revisión y conserva los comprobantes aprobados/rechazados. No crea tablas ni modifica RLS o grants. Plan Preview/Production: comprobar primero cargos con más de un PENDING y resolverlos mediante revisión autorizada antes de desplegar; la migración no elimina ni rechaza registros automáticamente. Se conserva el flujo manual de despliegue de migraciones, sin ejecutar SQL en Supabase.

Aplicada el 30 de noviembre únicamente en Docker local gestor_ligas_dev: se comprobó destino localhost, historial sin fallos y que esta era la única migración pendiente. Duplicados previos: 0. Se verificaron la entrada de migración terminada y el índice único parcial instalado. No se modificaron comprobantes, archivos, pagos, saldos ni la decisión local de RLS deshabilitado. El primer intento no se ejecutó porque la revisión automática alcanzó su límite de uso; al retomar se inició Docker Desktop, que estaba apagado, y se completó mediante el mismo control de aprobación.

Si Tesorería rechaza el comprobante, no se registra un pago y el saldo no cambia por ese rechazo. El delegado ve un aviso destacado con Comprobante rechazado, el motivo exacto de Tesorería y la acción Enviar otro comprobante. El historial conserva autor, motivo y archivo; el estado y el motivo del rechazo se distinguen con texto, icono y los tokens danger/danger-surface de ambos temas. Una corrección crea un envío nuevo, conservando el rechazado. Una revisión pendiente posterior o un cargo saldado dejan de mostrar el aviso de corrección vigente.

Verificación: npm run typecheck y npm run lint generales aprobados; lint del recorrido ajustado aprobado. Los 20 controles de planes de migración y ACL Preview pasaron. node scripts/test-billing-isolated.mjs --payments-smoke pasó (~112 s de escenario): PostgreSQL 15 desechable, perfil limitado con RLS, HTTP/NextAuth, Chrome y Storage de pruebas reales. Se verificaron dos envíos concurrentes con un solo PENDING, protección SQL directa por el índice, rechazo de otra subida sin metadata nueva, reintentos/consulta de la intención original, bloqueo de ambos métodos tras recargar y rechazo seguido de un comprobante corregido sin borrar el anterior ni registrar pagos. Se conservaron las regresiones de autorización, revisión, tarjeta ficticia, pagos, filtros y respuesta perdida.

Comprobación de lectura con delegado-local-01 sobre el rechazo ya decidido por el usuario en Monarcas Morelia: aviso con el motivo No se ve claro el comprobante, acciones disponibles, historial distinguible, apertura de la captura y Escape con retorno del foco. En 390/1440 y claro/oscuro no hubo desbordamiento; contraste mínimo del título 6.29:1 y del cuerpo 10.83:1. Se inspeccionaron dos vistas renderizadas guardadas únicamente en el temporal del sistema, fuera del proyecto. No se enviaron comprobantes, decisiones ni pagos sobre los datos locales durante la comprobación.

Para probar: refrescar el detalle del cargo rechazado con el delegado, leer el motivo y abrir Enviar otro comprobante. Tras enviar la corrección y recibir el acuse, refrescar: el envío estará pendiente y no permitirá otra transferencia ni tarjeta hasta la decisión de Tesorería. La validación completa PDGLD-179 y la aceptación humana siguen pendientes; no se hace commit, push ni cierre de historia.

### Cargos por multa conectados · 1 de diciembre de 2026

La rama incorpora develop 0c6e7ca con PDGLD-27 y conecta su referencia persistida de multa con el escritor de cargos. Se conservan todas las correcciones de pagos anteriores. El nuevo cargo disciplinario nace con saldo pendiente y puede usar los mismos recorridos autorizados de pago/transferencia; emitirlo no crea un pago. Víctor definió que el club de la inscripción sancionada asume la multa del jugador, y el equipo asume la propia. Contrato, migración, validación, limitaciones y pasos en docs/architecture/billing-disciplinary-fines.md y docs/validation/PDGLD-77.md. No se avanza a la aceptación final PDGLD-179 ni se despliega en Supabase.
