# Contrato de publicación del portal público (PDGLD-81 / PDGLD-186)

Estado: contrato de producto y avance de implementación local. Cada capacidad conectada se indica a continuación.

Avance local: los resultados y los partidos de una **programación operativa aprobada** pueden prepararse, aprobarse y publicarse por separado; la consulta anónima lee solo las copias `PUBLISHED`. El portal filtra el calendario publicado por fecha, categoría y equipo, y muestra el resultado publicado en lugar de la ficha de programación del mismo partido. Al preparar cada partido, el programador puede incluir u ocultar la cancha y solicitar seguimiento en vivo; presidencia ve esas elecciones antes de aprobarlas. Una reprogramación o un partido que queda pendiente sincroniza la copia previamente publicada dentro de la misma transacción; una cancelación la retira de la consulta. Con seguimiento aprobado, el guardado de un evento actualiza una proyección provisional y la confirmación de la cédula la sustituye por una publicación oficial cuando se cumple la separación de funciones. La consulta pública también lee una copia publicada de tabla validada. La persona con permiso de publicación puede retirar la versión vigente de programación, resultado o tabla con motivo; se registran responsable y fecha. La base local contiene publicaciones ficticias Premier autorizadas solo para demostración. La política completa de campos por liga aún no está conectada. Faltan recorrido y pruebas de PostgreSQL de esta integración.

## Decisiones y autorizaciones pendientes

| Tema | Decisión vigente | Pendiente para habilitarlo en cada liga |
| --- | --- | --- |
| Autoridad | El programador propone resultados publicables, presidencia aprueba la primera publicación y Secretaría o presidencia publica; quien propuso no publica su propia versión. La corrección de marcador requiere Secretaría. | Confirmar en la liga quién ocupa esas cuentas y registrar la aprobación de la selección de campos, no solo el permiso técnico. |
| Campos de resultados | Equipos, jornada, categoría, marcador y estado son indispensables. El PO pidió fecha, cancha, cronología durante el partido y alineaciones; las publicaciones oficiales incluyen cronología y alineaciones tras la confirmación. | Presidencia puede aprobar seguimiento provisional por partido al revisar la programación. Falta la política general versionada de campos por liga. |
| Tabla | Se presenta completa únicamente desde una versión validada y publicada. | Confirmar la autoridad que valida cada tabla y su corte oficial; una tabla recalculada no reemplaza automáticamente la publicada. |
| Programación | La liga podrá decidir fecha, cancha y otros campos públicos dentro de la lista permitida. | Definir y aprobar esa selección antes de conectar la publicación de programación. |
| Lista de sancionados | **Excluida del portal público.** Una tarjeta en la cronología deportiva no equivale a una sanción firme. | Decisión expresa del PO y autoridad de la liga sobre finalidad, destinatarios, campos mínimos, vigencia, rectificación y retirada; revisión de privacidad y permisos. Solo entonces crear un tipo de publicación separado. |

Resolver un expediente o imponer una sanción no crea una publicación. Las páginas anónimas solo consultan tipos `SCHEDULE`, `RESULTS` y `STANDINGS` con estado `PUBLISHED`; no consultan `sanctions`, `disciplinary_cases`, resoluciones ni archivos privados. No reutilizar el detalle privado del expediente como respuesta pública.

## Regla de producto

La administración de la liga elige qué campos de programación y resultados se muestran, a partir de una lista permitida por el servidor. La tabla de posiciones se muestra completa con todas sus estadísticas deportivas públicas. La presidencia aprueba la selección y la publicación inicial. La selección no admite nombres arbitrarios de columnas ni datos privados.

Después de publicar un contenido, un cambio **oficial** en su fuente actualiza automáticamente el portal con la misma selección aprobada. Cada actualización genera una nueva versión pública y conserva la anterior para auditoría; la consulta anónima entrega únicamente la versión pública vigente. No se consulta la tabla interna en vivo ni se modifica una publicación histórica. Una cédula sin confirmar puede actualizar **solo la cronología provisional expresamente aprobada** después de guardarse en el servidor; no actualiza la tabla ni crea un resultado oficial. Una captura sin acuse, una propuesta en revisión o una tabla solo calculada no actualizan el portal.

Cambiar la selección de campos, incluir otro tipo de contenido o ampliar el público requiere una nueva revisión y aprobación de presidencia. Si la fuente deja de ser oficial, queda anulada o se retira la autorización, el contenido se retira de la consulta pública inmediatamente. Una nueva versión de resultado no altera automáticamente una tabla publicada: la tabla cambia cuando existe una nueva versión **validada** de clasificación.

## Fuente oficial y campos permitidos

| Tipo | Fuente mínima para publicar y actualizar | Campos que la liga puede habilitar |
| --- | --- | --- |
| Programación | Propuesta aprobada para operar y partido con fecha, horario y cancha confirmados; una reprogramación debe quedar confirmada por la autoridad operativa | Liga, temporada, categoría, grupo, jornada, equipo local, visitante, fecha y hora con zona horaria, cancha, estado público |
| Resultado | Partido finalizado, cédula confirmada y resultado oficial vigente | Identificación pública del partido, marcador local y visitante, estado de resultado |
| Clasificación | `standing_versions` con estado validado por la liga | Vista completa y fija: liga, temporada, categoría, grupo, jornada de corte, posición, equipo, PJ, PG, PE, PP, GF, GC, diferencia y puntos |

Los identificadores de liga/temporada/categoría/grupo/jornada y de la entidad origen se usan para filtrar y enlazar. No se envían identificadores de usuario, CURP, INE, domicilios, finanzas, expedientes, archivos privados ni datos personales ajenos al partido. La lista de sancionados permanece deshabilitada hasta autorización específica.

El detalle de partido ya puede publicar **cronología y alineaciones confirmadas** cuando la liga habilite expresamente esos campos. Se obtienen de la cédula oficial confirmada, nunca de la captura local todavía sin acuse. La cronología incluye minuto, tipo de evento, equipo y nombre deportivo del jugador cuando corresponda. Las alineaciones reutilizan los titulares y la geometría de formación confirmados del trabajo de cédula de PDGLD-18; la vista pública es de solo lectura y no incorpora su editor ni sus controles privados. No se publican fotografías, edades, documentos, firmas, observaciones privadas ni datos de rendimiento no aprobados. `projectConfirmedReport` prepara exclusivamente la proyección oficial permitida; la consulta anónima lee esa versión publicada, nunca la cédula completa.

### Cronología durante el partido (decisión del PO, 2026-12-03)

El capturista `DATA_ENTRY` o un árbitro con designación efectiva ya puede usar **Captura en vivo** mientras el partido está en curso. El reloj calcula minuto y segundo; al agregar un evento en ese modo, la pantalla envía un guardado al servidor. También puede capturarlo en el dispositivo sin conexión y sincronizarlo después. Por tanto, la cédula arbitral **no es requisito para registrar el evento en el momento**. Si la publicación de programación del partido incluye la política `liveEvents` aprobada por presidencia, el guardado con acuse reemplaza la copia pública provisional en la misma transacción.

La **proyección provisional** copia solo eventos deportivos permitidos y marcador derivado de goles, después de recibir acuse del servidor. La pantalla dice «En vivo · datos provisionales», muestra la última actualización y consulta nuevas versiones cada 15 segundos mientras está visible. Una operación aún local o sin guardado confirmado no aparece públicamente. Al corregir o retirar un evento, se sustituye la proyección provisional con control de versión. Al confirmar la cédula, se publica el resultado y cronología oficiales bajo la política previamente aprobada, siempre que quien capturó sea una persona distinta del publicador autorizado; de lo contrario, el partido queda como finalizado con resultado pendiente de publicar. No se expone el borrador completo, firmas, observaciones ni incidentes privados. La consulta usa `no-store` hasta comprobar la invalidación de caché. El catálogo actual ya incluye gol y asistencia; **la falta común queda fuera de este cambio**, como indicó el PO.

La configuración de campos es por tipo de contenido y por liga. En **programación** son obligatorios liga, temporada, categoría, jornada, local, visitante, estado y fecha/hora cuando el partido esté programado. La cancha se muestra por defecto y la administración puede desactivarla; grupo, fase y número de partido son opcionales. Si el estado es «pendiente de reprogramar», fecha, hora y cancha se entregan como `null` y nunca se conserva públicamente el horario anterior. En **resultados** son obligatorios liga, temporada, categoría, jornada, local, visitante, marcador y estado oficial; la administración puede activar fecha/hora, cancha, grupo y fase. No se permite publicar un resultado con marcador incompleto. La zona horaria acompaña siempre a cualquier fecha/hora habilitada. En **clasificación** no hay selección: se muestran posición, equipo, PJ, PG, PE, PP, GF, GC, diferencia y puntos, junto con el contexto de liga, temporada, categoría, grupo y corte de la tabla. Los filtros técnicos usan identificadores internos, pero la respuesta anónima solo entrega etiquetas públicas y el identificador de la versión publicada.

Un campo desactivado de programación o resultados se omite de la respuesta pública, no se oculta solo con CSS. Los campos indispensables para comprender una fila (equipos y fecha en programación; equipos y marcador en resultados) forman un bloque mínimo indivisible. La clasificación siempre entrega todas las columnas deportivas enumeradas, sin selector para ocultarlas.

## Autoridad y transiciones

| Acción | Autoridad propuesta | Efecto |
| --- | --- | --- |
| Proponer programación publicable | Programador con `portal:CREATE` en su liga | Crea borrador con referencia a la propuesta operativa y selección de campos; no expone datos |
| Preparar resultados o clasificación para publicar | Sistema, al confirmarse un resultado o validarse una tabla oficial | Crea borrador asociado a esa fuente y atribuye la propuesta a quien la oficializó; no requiere conceder `portal:CREATE` a Secretaría |
| Revisar y aprobar selección/publicación inicial | Presidencia con `portal:APPROVE` en la misma liga | Registra actor, fecha, motivo y versión de política; rechaza campos fuera de lista |
| Publicar por primera vez | Secretaría o presidencia con `portal:PUBLISH` en esa liga; Superadmin conserva su permiso | Exige aprobación previa; el proponente no publica su propia propuesta, incluso si acumula roles |
| Sincronizar cambio oficial | Servicio, bajo la política previamente aprobada | Verifica la nueva versión oficial, crea proyección y versión pública atómicamente, registra origen y actor de la aprobación de la fuente; no amplía campos |
| Retirar | Secretaría o presidencia con `portal:PUBLISH` en esa liga; Superadmin conserva su permiso | Exige motivo, registra actor/fecha, invalida versión pública y caché; no borra historial |

Secretaría **no aprueba** la selección ni la publicación inicial: la matriz actual le concede `portal:PUBLISH`, no `portal:APPROVE`. Su descripción «revisa» se interpreta como revisión operativa antes de pulsar Publicar, sin sustituir la aprobación formal de presidencia. Superadmin puede publicar o retirar, pero su permiso `PUBLISH` tampoco sustituye la aprobación de presidencia. La separación de funciones compara la persona efectiva, no solo el UUID de cuenta.

Para resultados y tablas, presidencia aprueba la publicación inicial del borrador preparado por el sistema. Secretaría, presidencia o Superadmin pueden publicarlo si son una persona distinta de quien oficializó el resultado o validó la tabla. Si Secretaría fue esa persona, debe publicar presidencia u otra persona autorizada. Las actualizaciones posteriores se realizan automáticamente conforme a la política inicial aprobada, con la identidad y versión de la fuente registradas; no se crea una aprobación humana ficticia ni se omite la separación de funciones de la primera publicación.

La sincronización automática no concede un permiso `PUBLISH` al actor que corrige la fuente. Es un efecto del permiso de publicación ya aprobado, limitado al mismo contenido, liga y lista de campos. El servicio debe reconocer cambios oficiales a través de los servicios de programación, resultados y clasificación, no mediante una escritura directa en el navegador.

## Eventos que cambian el portal

| Evento de origen | Efecto público autorizado |
| --- | --- |
| Se aprueba una propuesta de programación y se confirman sus partidos | Prepara la primera versión; solo aparece tras aprobación de presidencia y publicación por un actor distinto del proponente |
| Se confirma una reprogramación, aplazamiento o cancelación autorizada | Actualiza el partido publicado bajo la política vigente; si queda pendiente, muestra ese estado sin fecha ni cancha anteriores |
| Se guarda un evento durante un partido en curso | Si el seguimiento del partido fue aprobado y publicado, sustituye la cronología y el marcador provisionales; una captura solo local no aparece |
| Se confirma una cédula y el partido queda finalizado con resultado oficial | Publica el resultado bajo una política de seguimiento previamente aprobada, si hay separación de funciones y ninguna revisión específica pendiente; de otro modo queda pendiente de publicación. Actualiza el ya publicado si corresponde |
| Se confirma una corrección oficial del resultado o una incomparecencia | Sustituye la versión pública del resultado y conserva la anterior en auditoría; la tabla publicada espera su propia validación |
| Se valida una nueva `standing_version` | Actualiza la tabla completa, con su corte y referencia exacta; un recálculo `CALCULATED` no activa el cambio |
| Se anula la oficialidad, se retira la publicación o se revoca la política | Retira inmediatamente el contenido afectado de la consulta anónima y del caché |

La sincronización debe ser idempotente por tipo, entidad, versión de origen y política. Una actualización oficial y el retiro de la versión anterior se registran como una sola operación; si falla, se reintenta sin duplicar publicaciones. Mientras se reintenta, la versión anterior solo puede seguir visible si la fuente anterior continúa siendo oficial y vigente. Si perdió esa condición, la lectura pública debe ocultarla de inmediato y mostrar «Información temporalmente no disponible» para ese contenido. El error queda visible para la administración con entidad, versión y causa, sin revelar detalles internos al visitante. La publicación de resultados y la de clasificación son independientes: una tabla antigua debe mostrar su fecha de corte y no presentarse como actualizada por el resultado nuevo.

## Versiones y respuesta pública

Cada versión pública conserva tipo, liga, temporada, entidad origen, identificador y versión/huella de origen, versión de política de campos, proyección `public_data`, estado, autor, revisor, publicador inicial o causa de sincronización, fecha, motivo y vínculo con la versión pública anterior. La respuesta pública solo incluye la proyección aprobada, su identificador de versión pública y fecha de actualización. El historial completo queda en la administración y la auditoría.

Para una misma entidad y tipo solo hay una versión pública vigente. Crear la nueva versión y retirar la anterior sucede en una transacción; un reenvío con la misma versión de origen no duplica publicaciones. Un cambio concurrente se vuelve a validar antes del commit. La consulta pública rechaza o ignora versiones en borrador, revisión o retiradas, incluso por URL directa. El caché se indexa por versión pública y se invalida al actualizar o retirar; hasta demostrar esa invalidación, la lectura pública debe usar `no-store`.

`publications` ya contiene `DRAFT`, `REVIEW`, `PUBLISHED`, `WITHDRAWN`, `public_data` y referencias a partido/tabla/jornada. La migración de retirada añade motivo, autor y fecha para las retiradas manuales; las sustituciones automáticas y versiones históricas anteriores conservan esos campos vacíos. Las nuevas versiones de programación y resultados guardan `source_ref` y `previous_publication_id`; el historial muestra la fuente y el enlace. Las versiones anteriores conservan la fuente en `public_data.source` sin alterar sus filas auditadas. Antes de aprobar o publicar, el servidor compara la copia revisada y su referencia con la fuente oficial vigente, incluidos los reintentos. Aún faltan la política versionada de campos por liga y las pruebas de permisos de Preview. La vista `public_portal_publications` por sí sola no valida la lista de campos ni la vigencia.

### Forma de la respuesta anónima

La API entrega `{ versionPublica, actualizadoEn, temporada, categoria, tipo, datos }`. Para programación, `datos` contiene filas con `{ jornada, local, visitante, estado, fechaHora, zonaHoraria, cancha? }`; `fechaHora` y `cancha` son `null` si el encuentro espera reprogramación. Para resultados, cada fila contiene `{ jornada, local, visitante, golesLocal, golesVisitante, estado }` y solo los campos opcionales habilitados. Para clasificación, cada fila contiene `{ posicion, equipo, pj, pg, pe, pp, gf, gc, dg, puntos }`. `datos` puede ser una lista vacía solo cuando existe una publicación vigente que efectivamente no contiene filas; sin publicación autorizada se devuelve `404` con código `PUBLICATION_NOT_AVAILABLE`. Una versión retirada o no vigente devuelve el mismo código para evitar que una URL directa exponga su historial. Un fallo temporal al sincronizar una fuente que ya no es válida devuelve `503` con código `PUBLICATION_TEMPORARILY_UNAVAILABLE`. Ningún error entrega datos internos o una copia antigua desautorizada.

## Casos para revisar en pantalla

1. Sin publicación: «La liga aún no ha publicado esta información»; nunca mostrar datos internos como relleno.
2. Publicación vigente: indicar temporada, jornada de corte y «Actualizado» con fecha; filtros por fecha, categoría y equipo.
3. Cambio de fuente no oficial: la versión pública anterior continúa, sin etiquetar el borrador como actualización.
4. Cambio oficial sincronizado: se ve la nueva versión y la anterior queda solo en historial interno.
5. Retirada o pérdida de oficialidad: deja de aparecer en listado, detalle y caché; un enlace directo devuelve estado no disponible.
6. Error de sincronización: no mostrar datos a medio actualizar; registrar el fallo para la liga y conservar o retirar la versión previa según la vigencia de la fuente.

Los datos Premier locales son sintéticos. Algunas copias están marcadas como publicadas dentro de esa liga de demostración para revisar el aspecto y los filtros; no son autorizaciones de una liga real ni evidencia del recorrido remoto de Preview.
