# PDGLD-17/80: credenciales de jugadores

## Continuidad y alcance vigente

Trabajo iniciado el 5 de diciembre de 2026 en `feat/PDGLD-17-80-credenciales-jugadores`. La primera entrega de vistas y contrato fue ampliada expresamente por el usuario para implementar el backend y los cambios necesarios de Supabase. El usuario aprobó una sola fotografía: opcional al registrar, aprobada y obligatoria para emitir una credencial utilizable en cancha. También autorizó `react-qr-code`.

Se implementan emisión automática, PNG privado versionado, consulta/descarga/impresión, verificación pública mínima y confirmación de identidad en alineaciones online/offline. Se conservan las reglas de elegibilidad existentes; no se implementan todas las transiciones deportivas ni plantillas generales de PDGLD-17/80.

Sin commit, push, merge, cambios en Jira ni despliegue de aplicación. No se ejecutaron APIs reales de CURP/INE ni se guardaron capturas, videos o PDFs de prueba en el repositorio. Los proveedores externos se probaron exclusivamente con transporte sintético.

**Portal de Checo:** se inspeccionó el PR #80 mediante su referencia Git (`cd5ebcd` en la revisión). No se modifican sus rutas, componentes ni servicios del portal. La verificación se incorpora como recorrido independiente `/verify/player-credentials/[token]`; el vínculo de regreso usa el portal existente. Las antiguas rutas propuestas `/futbol/credentials` fueron retiradas del trabajo local.

Preparación realizada: `AGENTS.md`, `CLAUDE.md`, skills instaladas `frontend-design`, `impeccable`, `web-design-guidelines`, `ui-guardrails`, referencias Prisma 7 y documentación instalada de Next.js 16.4.6 para estructura, páginas/layouts, Route Handlers, seguridad de datos e imágenes. Se conservan Geist, Tailwind 4, temas, tokens y componentes compartidos. El detector ejecutable de Impeccable no estuvo disponible; no se declara aprobado ni se instaló otro motor. Por instrucción humana, las decisiones y continuidad se concentran únicamente en este documento.

Estado inicial: rama solicitada activa y árbol limpio. HEAD y `origin/develop` coincidían en `541299aef3f9ab0f5425bf169ea11d00c58093cc` (PR #78). Las actualizaciones remotas realizadas durante el trabajo mantienen esa referencia. No se descartan cambios previos.

## Modelo real y unidad de emisión

| Relación | Decisión |
| --- | --- |
| `people`, `identity_version`, cuenta `users` opcional | La persona acreditada no necesita una cuenta de acceso. La cuenta operadora no define al titular. |
| `player_registrations`: persona, temporada, equipo de origen, folio, estado y dorsal nullable | Una credencial lógica por inscripción de origen/temporada, con versiones. Nunca una credencial global por persona. |
| Unicidad parcial persona/temporada mientras no haya baja | No crear una inscripción por cada categoría. Una nueva inscripción tras una baja tiene su propio contexto. |
| Equipo/club, temporada/grupo/categoría | Se usan las relaciones autorizadas existentes para resolver las etiquetas. |
| `player_category_participations` con `origin_registration_id` | Las participaciones superiores autorizadas se incluyen en la instantánea de la inscripción de origen. No se inventa otro dorsal. |
| `jersey_number` en la inscripción | Se muestra como dorsal de origen; null significa «Sin asignar» y no bloquea emisión. El dorsal del partido sigue separado. |
| `player_documents` PHOTO, `files`, recibos de confirmación y revisión | Se reutiliza `currentPlayerPhotos`: fotografía confirmada, VALIDATED, no sustituida y de la identidad vigente. Nunca se usa la imagen de la INE como retrato. |
| `official_documents` requiere plantilla y archivo y atiende otros documentos generales | Se conserva intacta. Este incremento usa `player_credentials` para el PNG y la instantánea inmutables; no obliga a implementar todas las plantillas ni otra infraestructura de almacenamiento. |

## Contrato implementado

Contratos compartibles en `src/features/players/credential-contract.ts`, sin imports de Prisma runtime, sesiones ni secretos.

### Credencial completa y estados

La instantánea contiene foto aprobada, nombre, liga, club/equipo/categoría de origen, temporada, dorsal habitual nullable, folio documental `CD-<UUID>`, folio de inscripción, versión, documento previo, fecha de emisión, fin de vigencia y participaciones superiores autorizadas. Conserva referencias internas de inscripción, contexto, identidad y fotografía. No incluye CURP, INE, nacimiento, contacto, domicilio ni expediente completo.

Se distinguen tres dimensiones:

1. **Versión emitida:** PNG e instantánea inmutables. Descargar no regenera la imagen ni cambia los datos. Una nueva emisión conserva la anterior.
2. **Estado documental actual:** NOT_ISSUED, CURRENT, REVIEW_REQUIRED, EXPIRED o REVOKED. Un QR de versión anterior indica SUPERSEDED. Cambios en identidad, foto, dorsal o participaciones dejan la versión pendiente de actualización. Baja revoca; cierre o fin calendario de la temporada vence. Fecha de referencia en America/Mexico_City.
3. **Estado deportivo:** se consulta aparte. Una suspensión no reescribe el documento ni autoriza a jugar. El servicio de cédulas sigue validando elegibilidad y permisos del partido.

La emisión exige registro ACTIVE, expediente completo según políticas aprobadas, evaluación de elegibilidad lista y fotografía aprobada. Se ejecuta después de las operaciones autorizadas de revisión documental/activación. La consulta GET no emite. Los registros antiguos pueden conciliarse con «Comprobar emisión automática». Ese POST evalúa los mismos requisitos y no permite saltarse filtros.

No hay emisión ni revocación arbitraria manual. Las modificaciones ajenas a estos puntos de entrada no crean versiones por sí mismas: el estado detecta cambios en las fuentes indicadas y requiere conciliación. El ciclo general de traslados, retiros y todas las transiciones deportivas sigue fuera de este incremento.

### Acciones y permisos existentes

| Acción | Autorización efectiva |
| --- | --- |
| Consultar credencial completa / descargar / imprimir | `players:READ`, `assertPlayerRegistrationRead` y contexto real de liga/temporada/club/equipo. El rol PLAYER conserva propiedad del registro. Sin URLs públicas de Storage. Imagen vigente y, cuando se indica, documento exacto. |
| Conciliar emisión automática | `players:READ` y `players:UPDATE` en el contexto de origen; requisitos resueltos por servidor. No recibe nombres, fotos ni roles desde el navegador. |
| Efecto automático de revisión o activación | Conserva `players:APPROVE` o `players:UPDATE` que corresponden a la operación llamadora, más READ y ámbito. No exige conceder UPDATE a quien ya tiene APPROVE para esa revisión. |
| Consultar imagen desde cédula | Acceso efectivo al partido/cédula y pertenencia a plantilla autorizada. No se concede `players:READ` global al árbitro o capturista. |
| Incorporar/sellar alineación | Autorización y elegibilidad vigentes existentes, más `identityCredentialId` de la versión actual confirmada. El servidor lo comprueba también al sincronizar; no basta con mostrar el modal. |
| Verificar QR anónimo | Token opaco aleatorio de 256 bits; búsqueda por hash. Lista pública positiva sin acceso al expediente. |

No se cambió el catálogo RBAC ni se otorgaron permisos amplios. Falta una política/permiso específico si posteriormente se desea emisión manual excepcional, revocación independiente del estado deportivo o distribución histórica general. Esas acciones no se ofrecen aquí.

### QR y privacidad

La respuesta anónima contiene exclusivamente resultado, folio, versión, liga, temporada, categoría de origen, estado documental y momento de comprobación. No expone nombre, foto, club/equipo individual, dorsal, CURP, INE, nacimiento, archivos, IDs internos ni motivos disciplinarios. Tokens desconocidos o fuentes pendientes de revisión devuelven indisponibilidad sin revelar existencia ni PII.

El QR se dibuja en UI con `react-qr-code`; `qrcode` codifica la imagen almacenada en el servidor. El enlace usa el origen configurado en `NEXTAUTH_URL`. La vista pública aplica noindex/nofollow/no-referrer y consulta dinámica. El enlace opaco aparece naturalmente en la credencial privada y en su QR; su hash se indexa en la base. No contiene PII en la URL.

La misma fotografía sirve en expediente, credencial y consultas autorizadas del partido. Subirla no autoriza publicarla. Este incremento no añade publicación al portal ni un consentimiento público implícito; cualquier trabajo de Checo sobre publicación permanece separado y apagado por defecto para estos datos.

### HTTP y persistencia

- GET `/api/player-registrations/[registrationId]/credential`: DTO privado y capacidades calculadas por servidor; no emite.
- GET de la misma ruta con `download=image&documentId=<id>`: PNG privado vigente, no-store, nosniff, attachment.
- POST de la misma ruta: conciliación automática idempotente por huella de fuentes y bloqueo de inscripción/identidad. Reutiliza protección de origen/actor y límites del cuerpo existentes.
- GET `/api/match-reports/[matchId]/players/[registrationId]/credential?documentId=<id>`: PNG autorizado por partido. Permite la versión histórica únicamente cuando figura en el sello oficial de ese partido.
- `/verify/player-credentials/[token]`: página pública con el DTO mínimo.

Migración nueva `20261206010000_pdgld17_80_player_credentials`: `player_credentials`, unicidad inscripción/versión y token, fuentes, PNG máximo 5 MiB, snapshot, emisor y fecha. UPDATE/DELETE/TRUNCATE bloqueados mediante triggers de inmutabilidad. No se editaron migraciones anteriores. El PNG se conserva en PostgreSQL para evitar incoherencias entre una subida de Storage y el acuse transaccional; las fotografías fuente continúan en almacenamiento privado existente.

Seguridad: RLS habilitado solo en Supabase, sin acceso de roles API anon/authenticated/service_role. El plan privado exacto queda registrado en `scripts/ci/production-plans.mjs`; el rol de aplicación Preview tiene lectura e inserción de columnas necesarias, sin UPDATE/DELETE. Se mantienen RBAC del servidor y auditoría de emisión.

## Recorrido y UI

1. Delegado registra al jugador y completa su expediente. Una foto opcional no bloquea la captura inicial. El expediente permite añadir/sustituir PHOTO en ACTIVE sin abrir otros documentos cerrados.
2. Cuando registro, expediente y revisión cumplen requisitos, el sistema genera la credencial. El delegado entra en **Jugadores → Credencial** y consulta, descarga PNG o imprime desde el navegador. Puede compartir la imagen privadamente con el jugador/responsable, aunque este no tenga cuenta.
3. Árbitro/capturista abre **Alineaciones**. Al marcar un jugador de inicio, banca o desde una posición del campo, aparece `FormDialog` con la imagen. La confirmación se habilita solo al cargar una credencial vigente y si el jugador es elegible. Cancelar/Escape conserva al jugador fuera de la alineación.
4. Confirmar incorpora al jugador con el ID de la versión revisada. Puede volver a consultar o reconfirmar antes del sello. La selección no implica guardado oficial; se mantienen las fases de captura/acuse de la cédula.
5. Al sellar, el servidor vuelve a verificar versión/elegibilidad. El sello conserva la referencia documental; consultar un partido sellado no sustituye su evidencia con una foto posterior.
6. La preparación offline incorpora el PNG de la versión disponible al paquete privado existente del usuario/partido. Se advierte la fecha de preparación y que no se puede comprobar vigencia sin conexión. La sincronización exige versión vigente; ante rechazo se conserva la captura para revisión.
7. Un escaneo anónimo muestra contexto y estado documental mínimo, nunca identidad. No acredita por sí solo que la persona presente sea el jugador ni que esté habilitada para ese partido.

Se reutilizan ManagementShell, ManagementPageHeader, ActionLink, SelectField y FormDialog. La nueva página no agrega shell ni main anidado. Estados de carga, vacío/no emitida, registro inaccesible, error de red/imagen, falta de permiso y versión no vigente explican el siguiente paso. La impresión se limita a la imagen autorizada; no genera un PDF automáticamente.

Las vistas iniciales `/dev/player-credentials/*` y `/dev/player-credential-check/*` fueron retiradas al completar la implementación real. También se retiraron sus componentes exclusivos, datos de ejemplo y retrato ficticio. No quedan enlaces de la aplicación a ese prototipo ni excepciones de sesión para sus rutas. La verificación real continúa en `/verify/player-credentials/[token]`.

## Bases y preparación de liberación

- **Local:** se ejecutó `migrate deploy` y `generate`. Se aplicaron la migración previa pendiente de pagos de temporada cerrada y la nueva de credenciales, sin reset ni db push.
- **Pruebas Supabase** `loaztwwpwsaqzdtdtvvj`: sesión de navegador confirmada. Consulta SELECT del ledger mostró únicamente `0_init`, `20261021170000_pdgld57_affiliation_submission`, `20261022090000_pdgld57_supabase_security`.
- **Producción Supabase** `orbqznfpeqbigyrubfkm`: sesión confirmada. La migración más reciente observada fue `20261120020000_pdgld132_pending_matches`; faltan migraciones posteriores de la rama.
- **Ambos remotos permanecen sin modificaciones por este trabajo.** No se salta el historial aplicando solo la tabla nueva, no se manipula `_prisma_migrations` y no se usa db push. La sesión del dashboard no equivale a una conexión administrativa local; no se imprimieron ni solicitaron contraseñas en chat.
- La liberación productiva establecida por AGENTS.md/docs/ci-cd.md requiere CI y ejecución manual del workflow publicado desde main. El código nuevo aún no está publicado y se mantiene la indicación de no commit/push/merge. Antes de distribuirlo debe revisarse la cadena completa pendiente, sus planes exactos de seguridad y su promoción por el flujo acordado. No se declara producción ni pruebas actualizadas.

## Comprobaciones y evidencia

Las pruebas de base usan contenedores propios desechables, sin heredar conexiones productivas ni consultar proveedores reales. La simulación de Supabase crea marcadores auth/storage y roles locales; no es una prueba contra el servicio alojado.

| Comprobación | Resultado observado |
| --- | --- |
| Prisma validate / generate | Aprobados con Prisma 7.10.1. |
| Reconstrucción completa + migrate diff | Aprobada en PostgreSQL 15 y 17; sin deriva. |
| Integración de credenciales | **10/10 en PG15 y 10/10 en PG17 con RLS simulado**. Registro sin cuenta/foto, dossier incompleto, aprobación, PNG, idempotencia/concurrencia, RBAC ajeno, QR mínimo, estados deportivo/documental separados, dorsal, versión confirmada/offline, cambio de foto, historial, inmutabilidad y roles API. Los fixtures respetan la auditoría, la baja y el dorsal inmutable; sus cambios temporales se revierten con rollback. |
| TypeScript y ESLint | Aprobados. Se retiraron únicamente las inclusiones de tsconfig que Next agregó al iniciar los servidores de prueba. |
| Cédula sintética en Chrome | **23/23 aprobadas**, usando las credenciales sintéticas del propio demo navegable. Incluye cancelar/Escape/confirmar identidad, titulares/banca, selección desde cancha, claro/oscuro, 360/390/1440 px y teclado. |
| Cédula real aislada HTTP/Preview | Una ejecución completa aprobada. Repetición posterior completó controles HTTP de sesiones/ámbito/acuse/reintentos; terminó por EBUSY al limpiar un diccionario temporal de Chrome en Windows. No se cuenta esa repetición como aprobada. Se ejecutó además la aceptación de base/Preview sin navegador para comprobar el bloqueo de fuentes al sellar. |
| Clientes/reglas de cédula | match-report-client 4/4 y match-report-tactics 23/23 aprobadas. |
| Actividad de sesión | 9/9 aprobadas. |
| Planes de producción/privilegios Preview | 21/21 aprobadas. |
| test:ci completo | No aprobado en este Windows: controles de enlaces simbólicos de diagnóstico de cuentas fallaron con EPERM. No se modificaron esos controles ajenos para ocultarlo. |
| Vistas sintéticas iniciales | Render a 320/390/1280 px en claro/oscuro, sin desbordamiento; selector/diálogo por teclado y retorno de foco aprobados. Sin capturas guardadas. No sustituye validación humana en teléfono ni backend alojado. |
| Navegador integrado con backend aislado | Login NextAuth sintético, apertura de cédula, PNG privado histórico cargado en modal, aviso de evidencia del sello y Escape con retorno al botón observados. El retrato de integración es un rectángulo sintético, sin identidad real. Un partido nuevo reprodujo correctamente los bloqueos por traslados pendientes del fixture; no se declararon elegibles por tener credencial. |
| Revisión final de origin/develop | Fetch completado; sigue en `541299aef3f9ab0f5425bf169ea11d00c58093cc`, igual a HEAD. Sin avances que integrar, sin cambios preparados para commit y sin diff en rutas/componentes del portal de Checo. `git diff --check` aprobado. |

No se declara validación real de CURP/INE, aceptación humana, integración con el PR #80 ni despliegue de Supabase. El consumo externo real permanece exclusivamente en manos del equipo.

## Revisión manual y siguiente paso

Aplicación habitual: `http://127.0.0.1:3000/players/registrations`. Con la sesión autorizada, abrir **Credencial** de una fila; si faltan foto aprobada o expediente, debe mostrar «No emitida». No se modifican los registros existentes para forzar una demostración.

Las URLs del prototipo `/dev/player-credentials` y `/dev/player-credential-check` ya no son entradas vigentes. Para revisión, usar **Jugadores → Credencial** con una inscripción autorizada, o la instancia aislada descrita a continuación.

Servidor aislado disponible mediante `node --conditions=react-server --import tsx scripts/match-reports-local.mts --serve`, puerto 3198. Es independiente de Supabase y de los registros del servidor habitual. Detenerlo elimina su base temporal. En otro arranque cambian los UUID; usar la URL que imprime la herramienta.

Pasos concretos para esta instancia:

1. Abrir `http://127.0.0.1:3198/login`. Usuarios sintéticos `arbitraje_arbitro` (cédula asignada) y `arbitraje_lector` (consulta de jugadores en la liga de prueba). Contraseña ficticia: `Arbitraje-Local-141!`. No usar cuentas reales en esta instancia. Los puertos de un mismo hostname comparten cookies; al regresar al servidor habitual puede ser necesario iniciar sesión otra vez con la cuenta real.
2. Con `arbitraje_arbitro`, abrir `http://127.0.0.1:3198/matches/836607d3-f517-48e9-8cd5-6383cb276915/report?modo=en-linea`, pulsar **Capturar cédula → Convocados y dorsales → Ver credencial** de Alonso. Debe mostrar la versión histórica del sello, incluso si el dorsal habitual actual cambió. Escape cierra y devuelve el foco.
3. Para recorrer la incorporación sin los bloqueos intencionales de los fixtures de base, abrir `http://127.0.0.1:3198/matches/report-demo/demo-018`, usar el escenario **Cédula vacía**, marcar un jugador y cancelar con Escape; repetir y confirmar. Es una simulación explícita: no emite ni guarda una credencial real. Los primeros once van al campo y los siguientes a banca.
4. Con `arbitraje_lector`, abrir `http://127.0.0.1:3198/players/registrations/bda1f46d-1730-4069-b0f7-8598be778d72/credential` (Dora Sintético). Consultar PNG real de prueba, descargar la imagen y abrir el diálogo de impresión. No se guardaron esos archivos de revisión en el repositorio. La impresión y descarga finales quedan para aceptación manual.
5. Desde esa vista, abrir **Verificación pública del QR** y comprobar la ausencia de nombre/foto/CURP/INE. Probar un token desconocido cambiando la URL: debe indicar indisponibilidad sin datos personales.
6. Repetir en claro/oscuro y móvil; revisar la fotografía y el tamaño de texto en el dispositivo real. El PNG aislado usa un retrato artificial de color; la aceptación de la fotografía aprobada real sigue siendo humana.

Estado de la entrega previa: implementación local disponible para revisión manual. El usuario autorizó después iniciar la etapa de pruebas descrita a continuación. Permanecen pendientes la aceptación humana (incluida impresión y teléfono), la promoción de las bases remotas por CI y la coordinación posterior con el portal. No continuar con publicación por iniciativa propia.

## Etapa de pruebas autorizada el 5 de diciembre de 2026

Se conservó la rama, todos los cambios previos y la restricción sobre el portal de Checo. Fetch inicial de origin/develop completado: permanece en `541299aef3f9ab0f5425bf169ea11d00c58093cc`. Las pruebas usan conexiones generadas a contenedores propios, usuarios sintéticos y almacenamiento simulado. Ninguna consulta a proveedores CURP/INE ni escritura en Supabase alojado.

Cobertura ampliada:

- `npm run test:player-credentials`: además de los casos anteriores, decodifica el QR desde los píxeles del PNG completo con jsQR (dependencia exclusiva de pruebas, 1.4.0), comprueba el último minuto de vigencia en Morelia y simula un fallo de lectura de fotografía. La emisión fallida no deja un PNG parcial; la conciliación recupera una sola versión y conserva la anterior.
- `npm run test:player-credentials:journey`: levanta Next.js en un puerto temporal y prueba sesiones NextAuth reales, consulta/descarga privadas, versión exacta, otro club, origen/actor, límites y forma del cuerpo, idempotencia, HTML/RSC público mínimo y pérdida de permiso. Chrome usa un perfil propio sin alterar la sesión del navegador del usuario; comprueba claro/oscuro, 390/1280 px, un solo main, modo de impresión, error/recuperación de imagen y navegación al QR. No genera un PDF ni guarda la imagen descargada.
- `npm run test:match-report-ui`: añade ausencia de credencial, versión vencida y error de imagen al modal. En los tres casos no puede confirmarse la incorporación y Escape conserva el jugador sin seleccionar.
- `npm run test:match-report-offline`: se amplía el recorrido con Service Worker/IndexedDB reales para abrir una credencial preparada después de cortar la red y verificar el aviso de vigencia sin comprobar. Conserva las comprobaciones existentes de sincronización, conflictos, aislamiento por cuenta y caché pública limitada.

Hallazgo y corrección: el POST de conciliación aceptaba JSON `null`, arrays o campos extra y los ignoraba. La nueva prueba reprodujo un 200 ante `null`; se incorporó `credentialReconciliationSchema` estricto, sin campos, en el contrato compartido y su validación en la entrada HTTP. No se cambian reglas deportivas ni permisos; el navegador sigue enviando `{}` y todas las fuentes se resuelven en el servidor.

Resultados de la etapa:

| Comando / comprobación | Resultado |
| --- | --- |
| `npm run test:player-credentials -- --postgres=17 --supabase` | **12/12**. Incluye QR decodificado, límite de vigencia y recuperación tras fallo. |
| `npm run test:player-credentials:journey -- --postgres=17 --supabase` | **19/19**, con sesiones/HTTP/Chrome reales y RLS simulado. La primera ejecución detectó el contrato JSON laxo; tras corregirlo pasó. Se ajustó una espera del test para observar la recuperación de imagen en la UI, no solo la llegada de sus bytes. |
| `npm run test:player-credentials:journey` (PG15) | **19/19**, con sesiones, HTTP y Chrome reales. |
| `npm run test:match-report-ui` | **27/27**. Incluye confirmación, ausencia/vencimiento/error, imagen pendiente, Escape/retorno de foco, titulares/banca, cancha y ambos temas/tamaños. |
| `npm run test:match-report-offline` | **Aprobado**, incluido build optimizado de producción y TypeScript, Service Worker/IndexedDB reales, PNG autorizado preparado y abierto sin red, reapertura, acuse SQL, reintentos, conflictos, cuenta ajena y caché limitada a recursos públicos. La lectura offline conserva el aviso de vigencia sin comprobar. |
| `node --conditions=react-server --import tsx scripts/match-reports-local.mts` | **Aprobado**: rechazo por el servicio real de cédulas, tanto online como sync, de credencial sin confirmar o versión ajena; estado antes/después idéntico, sin escrituras parciales. Regresión de elegibilidad, periodos, firmas, concurrencia y rollback también aprobada. |
| `node --test scripts/ci/production-plans.test.mjs scripts/ci/delegate-preview-privileges.test.mjs` | **21/21**. Plan exacto de migraciones y permisos mínimos preservados. |
| TypeScript y ESLint | **Aprobados** en la comprobación final, además del build de producción. |
| `npm run test:ci` | **No aprobado en Windows**: los controles generales de diagnóstico/copia aislada no pueden crear enlaces simbólicos (`EPERM`). No se cambiaron permisos del sistema ni esos controles ajenos para ocultarlo. Un control exclusivo de shell Ubuntu se omite según su diseño. |

Los comandos nuevos quedan registrados en package.json. El workflow CI existente no fue ampliado para ejecutar automáticamente la nueva suite de recorrido: estos resultados corresponden a ejecución local aislada. No se declara aprobado el check global «CI listo para integrar».

No hubo capturas, videos ni PDFs de prueba. Las imágenes se validaron en memoria; la emulación de impresión comprueba estilos/visibilidad sin invocar guardado PDF. La salida JSON de diagnóstico de la PWA usa los directorios temporales/ignorados que ya tenía su runner. La aceptación física en teléfono y la impresión real siguen siendo humanas.

La instancia manual del puerto 3198 permanece separada de estas ejecuciones temporales. Los navegadores automatizados usan perfiles propios; no sustituyen la sesión del usuario. Producción y pruebas Supabase permanecen sin escrituras, y el portal de Checo sin modificaciones.

Etapa de pruebas local completada. Próximo paso: revisión humana del resultado y, posteriormente, coordinar la promoción de migraciones por el flujo de CI ya descrito. Se mantiene la restricción de no commit/push/merge, publicación ni cambios en Jira. El CI global permanece pendiente de validación en su entorno Linux; no se cambian las protecciones para sortear las limitaciones de Windows.

## Retiro del prototipo después de las pruebas

El usuario señaló que `/dev/player-credentials/card` seguía activo. Se retiraron ambas rutas de demostración de credenciales y sus enlaces, componentes/fixtures exclusivos y retrato ficticio. Se conservan los ejemplos de cédula que ya existían y las pruebas sintéticas automatizadas; el acceso operativo sigue en **Jugadores → Credencial**, con autorización de servidor, y la verificación pública mínima en `/verify/player-credentials/[token]`.

Se eliminó únicamente la excepción de actividad de sesión del prototipo retirado. Se preservan la demostración de inscripción de equipos y el tratamiento público del QR real. HTTP local confirmó 404 en `/dev/player-credentials/card`, `/dev/player-credentials/players`, `/dev/player-credentials` y `/dev/player-credential-check/demo-v1`; la verificación real de un token desconocido responde 200 con indisponibilidad. Pruebas de sesión 9/9, ESLint y TypeScript aprobados. Se regeneraron con `next typegen` las referencias obsoletas del build offline a las páginas eliminadas. Fetch final de origin/develop sin avances: conserva `541299aef3f9ab0f5425bf169ea11d00c58093cc`; diff revisado y sin cambios preparados para commit. Ningún cambio de base, permisos ni portal público.

## Ajuste posterior del recorrido arbitral

El usuario solicitó retirar «Propuestas de programación» del árbitro salvo que tuviera un uso real. Se revisaron la bandeja y los permisos existentes: es una consulta general de propuestas de liga; REFEREE tiene scheduling:READ limitado al contexto propio. Se excluyen las concesiones contextOnly de esa bandeja, tanto en su capacidad de navegación como en la lectura de página. La cuenta que además tenga una concesión general legítima conserva el acceso; no se filtra por nombre de rol ni se cambia el catálogo RBAC. Los encuentros del árbitro siguen en Cédula arbitral. TypeScript, ESLint y diff --check aprobados; sin validación de sesión real de esta pantalla ni modificaciones de base.

## Corrección de CI del PR #81

Se revisó la ejecución [47612862887](https://github.com/ChildishTitan90/gestor_ligas_deportivas/actions/runs/47612862887), head `45960a2b54ac869bb43ed493a43872cfd1c1d220`. Aplicación y tesorería pasaron. Los seis jobs de migraciones, arbitraje y cédula (PG15/17) fallaron por tres causas compartidas:

1. `seed.test.ts` seguía exigiendo 116 tablas; ahora existen 117. Se mantiene el control de cantidad exacta y se agrega `player_credentials` al conjunto de tablas privadas cuya presencia y conservación se verifican. No se omite su snapshot ni se altera el seed de negocio. El runner permite `--postgres=15|17` con lista cerrada para reproducir ambas versiones en contenedores propios; `--existing` mantiene sus restricciones.
2. `referees-local.mts` buscaba en la bandeja vigente un intervalo fijo que finalizaba el 5 de diciembre a las 22:00 UTC. CI corrió después y recibió una lista vacía. El escenario histórico ahora localiza su intervalo persistido exacto con el cliente Preview para editarlo mediante el mismo servicio autorizado. La bandeja productiva sigue excluyendo intervalos vencidos; no se extienden artificialmente sus fechas ni se eliminan los filtros.
3. `match-reports-real.mjs` esperaba que después de «Aplicar posición» no existiera un diálogo. El nuevo modal de identidad es obligatorio. El recorrido real ahora comprueba el jugador, espera que cargue su PNG y confirma identidad para titulares y suplente. No se desactiva la validación, no se intercepta la respuesta de negocio y se conserva el resto de la captura, firmas y sincronización reales.

El fallo del seed se reprodujo localmente antes de corregirlo. Validación con datos sintéticos, contenedores propios y sin proveedores externos:

| Comprobación | Resultado |
| --- | --- |
| `test:seed -- --postgres=15` y `--postgres=17` | **Aprobados**: 19/19 del seed y 7/7 del perfil demo en cada versión; snapshots completos, rollback e idempotencia. |
| `test:referees:integration -- --postgres=15` y `--postgres=17` | **Aprobados**: permisos, disponibilidad histórica, sesión, HTTP y Chrome reales con rol Preview/RLS. |
| `test:season-identity-history` | **Aprobado** en PG15 y PG17, incluidas carreras reales, rollback e inmutabilidad. |
| Cédula PG15 (`test:pdgld149 -- --postgres=15`) | Reglas **19/19** y Chrome/firmas **28/28**. El paso de integración real pasó al repetirlo directamente con `node --conditions=react-server --import tsx scripts/match-reports-local.mts --acceptance --http --browser --postgres=15`, tras limpiar los tipos obsoletos descritos abajo. |
| `test:pdgld149 -- --postgres=17` | **Aprobado completo**: reglas 19/19, Chrome/firmas 28/28, build de producción, HTTP y recorrido real con confirmación de identidad, reapertura y recuperación de red. |
| `test:pdgld149 -- --regression --postgres=15` y `--postgres=17` | **Aprobados completos**: elegibilidad 21/21, designaciones, historial PG15/17 y firmas 13/13 en cada ejecución. |
| `test:match-report-offline -- --postgres=15` | **Aprobado** con build de producción, Service Worker, IndexedDB, corte de red, reapertura, acuse SQL, conflictos, cuenta ajena y caché limitada. |
| `test:match-report-offline -- --postgres=17` | **Aprobado completo**, con las mismas comprobaciones reales de PG15. |
| TypeScript, ESLint y diff | **Aprobados**: `npm run typecheck`, ESLint sobre los cuatro archivos de prueba/runner modificados y `git diff --check`. Se retiraron únicamente las cuatro inclusiones generadas en tsconfig. |

Incidencias locales separadas de GitHub: el primer build real PG15 encontró un validator antiguo en `.next-auth-tests-3398/dev/types` que importaba los prototipos eliminados. Se eliminó únicamente ese directorio generado, verificando su ruta absoluta dentro del workspace; la repetición del paso real pasó. Una repetición de Chrome PG17 en la sesión restringida de Windows completó sus 26 aserciones de pantalla pero falló al limpiar el navegador. Se cerraron únicamente los procesos verificados de esa ejecución y se repitió con acceso para limpiar sus propios procesos: suite completa aprobada. No se cambiaron fuentes ni controles para ocultar esas incidencias.

Revisión final de develop: `git fetch origin develop` completado; conserva `541299aef3f9ab0f5425bf169ea11d00c58093cc`, incluido íntegramente en HEAD (0 commits detrás, 2 delante). Se compararon los archivos de la rama, el diff local y el índice vacío contra esa referencia. Esta corrección modifica solamente cuatro archivos de pruebas/runners y este documento; conserva el backend, las migraciones, los permisos y el portal. Los procesos y contenedores desechables de las suites finalizaron; no se alteró la instancia manual existente.

Corrección y validación local completadas. Próximo paso: el usuario puede publicar estos cambios mediante su commit/push y revisar la nueva ejecución de CI del PR #81. No se hizo commit/push, rerun remoto, publicación, cambios en Jira, capturas, videos, PDFs ni escrituras en Supabase. Los resultados locales no equivalen a un check remoto aprobado ni a la aceptación funcional completa de las historias.
