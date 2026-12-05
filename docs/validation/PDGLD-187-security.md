# PDGLD-187 · Seguridad del portal público

## Reglas conectadas en local

| Entrada | Control |
| --- | --- |
| `/futbol` sin sesión | Solo lee publicaciones `PUBLISHED` con tipos `SCHEDULE`, `RESULTS` y `STANDINGS`. Valida esquema estricto, entidad de origen y referencia de versión; no entrega `public_data` completo ni campos de archivos. La página usa lectura dinámica sin caché persistente. |
| `/portal/publications` por URL directa | Exige sesión operativa y una concesión de los perfiles de programación, presidencia, secretaría o superadministración. La Comisión disciplinaria no obtiene borradores deportivos por su permiso `portal:CREATE` para sanciones. |
| Listas de administración | Filtran por liga y perfil. Los partidos pendientes de propuesta se consultan solo con `SCHEDULER`. Los botones de aprobar y publicar se muestran según la concesión de la misma liga. |
| Acciones directas | Proponer exige `SCHEDULER`, aprobar exige presidencia y publicar o retirar exige presidencia, secretaría o superadministración. Cada acción comprueba el recurso, la liga, la temporada, el rol y la persona dentro de la transacción. Una concesión ligada a un club no sirve para estas acciones de liga. |
| Retirada | Exige motivo y guarda responsable y fecha. El portal deja de servir la versión retirada; se invalida `/futbol`. |
| Archivos | El portal no publica rutas ni claves de almacenamiento ni ofrece descarga de firmas, cédulas o evidencias. Las rutas privadas existentes exigen sesión y autorizan de nuevo el archivo y su recurso aun cuando se invoquen por URL directa. |

## Retirada y datos privados en local (2026-12-04)

`node --conditions=react-server --import tsx scripts/check-portal-withdrawal-local.mts` creó una publicación temporal de resultado con una fuente oficial vigente en `gestor_ligas_dev`, para un partido que antes no aparecía en el portal. La consulta pública y una petición HTTP anónima mostraron ese partido. Secretaría inició una sesión local y usó el formulario real `Retirar publicación` con motivo. La respuesta fue `result=withdrawn`; PostgreSQL guardó estado `WITHDRAWN`, motivo, responsable y fecha. La consulta y una petición HTTP posterior ya no contenían el partido. La respuesta pública incluyó `Cache-Control: no-store`, sin forzar una petición especial sin caché desde el cliente. Al terminar, se eliminó la publicación temporal; las publicaciones previas permanecieron intactas.

La respuesta anónima no contenía el ID de la cédula, el ID del proponente, claves de almacenamiento, campos de firmas ni enlaces a rutas privadas. Peticiones anónimas directas a firma de cédula y documento de jugador respondieron `401` JSON; la ruta de evidencia disciplinaria respondió `403` JSON. Se usaron identificadores de archivo ficticios: esto comprueba rechazo antes de entregar archivos, pero no sustituye la prueba de Storage remoto con un archivo real y cuentas de otros ámbitos.

## Comprobaciones pendientes

- Verificar los mismos rechazos en Preview remoto. En local ya se ensayaron formularios firmados con cuentas sin permiso, de otra liga y de delegado de club.
- Repetir concurrencia y reenvíos con el rol limitado y RLS. Las pruebas locales de PostgreSQL 15 y 17 descritas abajo usan los servicios y una conexión propietaria; no acreditan los permisos de Preview.
- Vic debe aplicar `scripts/preview/runtime-plan.mjs` en Preview remoto y comprobar allí lectura, aprobación, publicación, retirada y denegación por URL directa. El cambio local del plan no modifica Preview por sí mismo.
- Verificar las rutas de archivos privados en Preview con Storage real. No se agregaron archivos públicos al portal.

## Reintentos, concurrencia y versión obsoleta en PostgreSQL 15 y 17 local (2026-12-04)

Se ejecutó `node --conditions=react-server --import tsx scripts/check-portal-concurrency-local.mts` sobre `gestor_ligas_dev`, PostgreSQL 15.19. Se repitió en PostgreSQL 17.12 con una copia temporal de esa base en un contenedor de memoria, eliminado al terminar. En ambas versiones, el script creó una publicación temporal de resultado y comprobó que una referencia de origen obsoleta devuelve `SOURCE_CHANGED` sin sacar el borrador de `DRAFT`. Luego lanzó dos aprobaciones, dos publicaciones y dos retiradas simultáneas, además de reenviar cada acción. En cada par hubo una operación aceptada y un conflicto de serialización controlado (`P2034`); el reenvío dejó el mismo estado. Solo hubo una publicación vigente del partido, enlazada a la anterior. La retirada conservó motivo, responsable y fecha. Al terminar se restauró la publicación de demostración y la consulta pública coincidió con su estado previo.

Esta prueba cubre las transiciones de servicio con una fuente oficial vigente y el caso de error por versión antigua. No comprueba el rol restringido con RLS.

## Revisión local de acciones denegadas (2026-12-04)

Se ejecutó `node --conditions=react-server --import tsx scripts/check-portal-permissions-local.mts` sobre `gestor_ligas_dev`. Con las cuentas ficticias de Premier se intentó aprobar, publicar y retirar como árbitro; aprobar, publicar y retirar una publicación de otra liga como presidencia o secretaría de Premier; y publicar como el programador que había creado la propuesta. Los siete intentos fueron rechazados. Una comparación de las publicaciones antes y después confirmó que no cambiaron estado, responsables ni datos de retirada. La prueba crea y elimina una publicación y un permiso temporales para aislar la regla del propio proponente.

La URL directa `http://localhost:3000/portal/publications` sin sesión respondió `307` hacia `/login`. El intento del programador se rechazó por falta de permiso. Después se creó una publicación temporal con la fuente oficial vigente y se le dio al proponente un rol de publicación temporal en la misma liga. El servicio rechazó su intento por identidad, mantuvo la versión en `REVIEW` y eliminó tanto la publicación como el rol de prueba.

Se inició sesión en la aplicación con las cuentas locales de árbitro, programador, presidencia y secretaría. El árbitro recibió `404` al abrir directamente `/portal/publications`. El programador vio sus propuestas sin botones de aprobar, publicar o retirar. Presidencia vio `Aprobar`, `Publicar` y `Retirar`; secretaría vio `Publicar` y `Retirar`, pero no `Aprobar`. Se pulsó `Publicar` como secretaría y `Aprobar` como presidencia sobre las versiones antiguas: ambos botones respondieron `SOURCE_CHANGED` y conservaron el estado, porque la fuente oficial ya cambió. Esos clics comprueban el enlace de los botones y el rechazo de versiones obsoletas; la denegación por identidad del proponente quedó comprobada con el servicio y una fuente vigente, no con un clic en pantalla. Se cerró la sesión de demostración al terminar.

Después se ejecutó `node --conditions=react-server --import tsx scripts/check-portal-permissions-local.mts --http`. Con una sesión real de demostración, el proponente tuvo temporalmente el botón `Publicar` sobre una versión vigente y recibió `result=not-allowed` al enviar su formulario; la versión permaneció en revisión. Con la sesión del árbitro, la URL devolvió `404` y los formularios enviados directamente para aprobar, publicar y retirar devolvieron `result=not-allowed`. Un formulario de retirada firmado por secretaría con el identificador de otra liga también fue rechazado. El script comprobó la limpieza de la publicación y el permiso temporales. Ninguna publicación existente cambió de estado.

Con `demo-delegado-a`, asignado a un club de `DEMO Liga de Fútbol Morelia`, se intentó aprobar, publicar y retirar una publicación de esa **misma liga**. Las tres acciones fueron rechazadas: pertenecer a un club no concede autoridad de publicación de liga. Su sesión recibió `404` en `/portal/publications`; al enviar directamente el formulario de retirada con un identificador de su liga recibió `result=not-allowed`. La publicación conservó su estado. Esta prueba también pasó con `--http` y no dejó datos de prueba activos.

## Preview remoto

El 4 de diciembre se comprobó que el proceso local no tiene `PREVIEW_OWNER_URL`, `PREVIEW_CA_CERT_PATH` ni `DATABASE_CA_CERT`, y que la ruta de CA predeterminada apunta a un archivo que no existe en este equipo. `scripts/preview/maintain.mjs` exige la conexión propietaria y la CA del proyecto de pruebas y no carga `.env`; por eso no se puede ejecutar aquí su `check` remoto ni aplicar el plan. El procedimiento y el proyecto permitido están descritos en `docs/validation/PDGLD-81-preview-pending.md`. La prueba local anterior no acredita RLS ni permisos del Preview remoto.

Las 15 pruebas locales de `scripts/preview/connection.test.mjs` y `scripts/ci/production-plans.test.mjs` pasaron: comprueban el proyecto permitido, TLS, la CA y las guardas de migración y provisión. `npm run typecheck` y `git diff --check` también pasaron. Estas pruebas no establecen una conexión a Preview remoto.
