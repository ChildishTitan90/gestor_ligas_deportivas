# PDGLD-159: contrato propuesto del expediente disciplinario

Estado: borrador para revisión. Este documento describe la base existente y un contrato funcional propuesto. El apartado de implementación distingue los controles locales implementados de las operaciones oficiales pendientes. Revisión del 28/11/2026 contra `origin/develop`, actualizado mediante fetch, y HEAD `ad2fb237b55457390b9950942645628cb9c71195`. Se conservan los cambios locales previos de la demostración.

## Origen y datos

La confirmación de cédula ejecuta `openIncidentCases` en la misma transacción: abre casos para expulsión directa, segunda amarilla e incidente grave. Este último requiere descripción. La referencia `CEDULA-{eventId}` es determinista y la inserción omite duplicados. Una falla aborta la transacción; no equivale a una resolución.

| Dato requerido | Fuente existente | Uso y cuestiones pendientes |
| --- | --- | --- |
| Expediente | `disciplinary_cases`: id, referencia, temporada, estado, descripción, apertura y actor | Identificar el caso en bandeja y detalle. `event_id` es nullable. |
| Incidencia y cédula | `match_events`: tipo, descripción, tiempo, equipo y alineación opcionales; relación a `match_reports` | Mostrar origen y contexto autorizado del partido, incluida fase cuando esté disponible; no suponer que todo caso tiene evento. |
| Involucrados | Equipo y alineación del evento; sanción relaciona inscripción o equipo | Identificar sujeto y alcance sin deducir personas no registradas. Definir representación de otros involucrados. |
| Evidencia | `case_evidence` relaciona expediente y `files` | Mostrar únicamente metadatos autorizados; descarga privada con autorización independiente. No exponer `storage_key`. |
| Artículo | `regulation_articles` referencia `competition_rules`, número, revisión y parámetros | Mostrar identificador, número, descripción, revisión y versión de reglas. El vínculo previo a resolución y la conservación histórica requieren diseño. |
| Propuesta | El contrato del catálogo describe objetivo, consecuencia y fuente | No existe aquí un contrato comprobado de motor para casos. Presentar solo propuestas basadas en reglas confirmadas; nunca como decisión. |
| Decisión | `disciplinary_rulings`: decisión, motivo, actor, fecha, versión y reemplazo | Mostrar historial y responsable. Determinar cómo registrar revisión, modificación justificada y rechazo. |
| Vigencia y consecuencia | `sanctions`: resolución, artículo, tipo, sujeto, inicio, fin, cantidad y monto | Mostrar los valores aplicables y su unidad; `ends_at`, cantidad y monto son opcionales. No interpretar una referencia de multa como pago ni una referencia de baja como ejecución. |

El catálogo define consecuencias por partidos, jornadas, tiempo, multa, pérdida de partido, descuento de puntos y baja; sus valores y fuente no son por sí mismos autorización para aplicar sanciones. Los ejemplos sintéticos del catálogo se identifican con `DEMO-` y no son reglas oficiales.

## Operaciones propuestas y autorización

Estas operaciones son necesidades funcionales, no endpoints existentes ni concesiones de permiso:

| Operación | Entrada mínima propuesta | Resultado y autorización necesaria |
| --- | --- | --- |
| Consultar bandeja | Contexto de liga/temporada y filtros autorizados | Lista acotada al ámbito del actor; lista vacía distinta de acceso denegado. |
| Consultar caso | Identificador de expediente | Datos y relaciones autorizadas; verificar acceso en servidor incluso por URL directa. |
| Consultar evidencia | Expediente e identificador de evidencia | Verificar ambos vínculos y permiso/ámbito antes de entregar acceso privado de duración limitada si el proveedor lo permite. |
| Revisar propuesta | Expediente y artículo/version aplicables | Propuesta explicada o indicación de regla pendiente; ninguna consecuencia aplicada. |
| Decidir | Expediente, acción, motivo, artículo/versión y consecuencia cuando proceda, versión esperada y clave estable de operación | Comisión autorizada por acción y ámbito; validar o modificar justificadamente o rechazar. La identidad y autoridad se obtienen del servidor. Persistencia real corresponde a PDGLD-160. |

El catálogo existente usa autorización en servidor y permisos de `discipline` para Comisión y `users` para Superadmin, con ámbito. Esto no demuestra que esos permisos cubran las nuevas acciones del expediente. Acordar matriz específica, acceso de interesados y reglas de evidencia antes de habilitarlas; no usar ocultar botones como autorización.

## Matriz de autoridad por acción

Separar tres niveles: permiso técnico existente, responsabilidad descrita por la historia y autorización operativa pendiente de la Liga. La siguiente matriz no concede permisos nuevos. Toda operación real exige sesión operativa, permiso vigente por acción y ámbito obtenido desde el expediente en servidor; denegar si cualquiera falta. Tener varios roles no permite omitir la separación de funciones.

| Acción | Actor y base comprobada | Límite y decisión pendiente |
| --- | --- | --- |
| Consultar/mantener catálogo | El servicio actual admite Comisión (`DISCIPLINARY_BOARD`, `discipline.READ/UPDATE`) y Superadmin (`SUPERADMIN`, `users.READ/UPDATE`), según concesiones y liga. | Describe comportamiento implementado, no aprobación de reglas por la Liga. Confirmar la autoridad de mantenimiento/aprobación y la discrepancia de Superadmin documentada en PDGLD-26/69. No trasladar `users.UPDATE` a decisiones disciplinarias. |
| Consultar bandeja y expediente real | La historia sitúa la revisión en la Comisión; el seed incluye `discipline.READ` para Comisión, Superadmin, Presidente ejecutivo, Secretaría, Responsable de árbitros y Programador. | El permiso del módulo no define qué campos puede leer cada rol. Confirmar matriz de lectura y alcance antes de conectar expedientes reales. La vista local `/discipline/cases` exige lectura de disciplina de Comisión o Superadmin solo para una demostración sintética; no autoriza expedientes reales. |
| Consultar como interesado | El seed contempla `discipline.READ` contextual para Delegado y Jugador; el Delegado también tiene `CREATE` genérico. | Confirmar vínculo con club/equipo/persona y campos visibles. No habilitar lectura completa, anexos ni creación de resoluciones por esos permisos generales. Ningún interesado obtiene acceso a otro club o liga. |
| Consultar/descargar evidencia | Solo un actor con autorización expresa para el expediente y para esa evidencia. | La matriz por rol está pendiente. Lectura del caso no concede descarga automáticamente; verificar relación archivo–evidencia–caso y ámbito en cada solicitud. |
| Revisar propuesta del motor | Comisión autorizada en el contexto del caso, según PDGLD-27. | Confirmar permiso concreto de revisión y catálogo aplicable. Sin regla confirmada, solo lectura de la incidencia y aviso de pendiente; ninguna propuesta oficial. |
| Validar, modificar justificadamente o rechazar | Comisión según PDGLD-27; el seed dispone de `CREATE/READ/UPDATE/APPROVE` en `discipline`. | Acordar qué permiso corresponde a cada operación, quién firma, si la decisión es individual/colegiada y posibles suplencias. Validar no equivale a ejecutar cualquier consecuencia. Motivo y actor trazables en las tres decisiones; no asignar un permiso por suposición. |
| Capturar incidencia o confirmar cédula | Flujo de cédula ya existente; abre expedientes en su transacción. | Capturista o árbitro no adquiere autoridad resolutiva por registrar el hecho. `assertSeparationOfDuties` rechaza resolver al mismo `person_id` del capturista, incluso con otra cuenta, y deniega si no puede determinar al autor. El servicio de resolución deberá invocarlo junto con autorización. |
| Aplicar excepción | Autoridad y procedimiento aún por confirmar. | Denegar el efecto excepcional hasta contar con regla formal, versión aplicable y autoridad comprobada. Un motivo libre o un rol administrativo no sustituye esa regla. |
| Multa, baja o recurso | La Comisión produce la referencia que corresponda al procedimiento autorizado; PDGLD-77/87/88 reciben los contratos. | No registrar pagos desde esta historia. La aprobación de Presidente ejecutivo en el seed se refiere a bajas, no a toda resolución. Autoridad de recursos, efectos suspensivos y ejecución de baja siguen sujetos al procedimiento confirmado. |
| Publicar resolución o sanción | Flujo separado de PDGLD-81. | Resolver no concede publicación. Confirmar campos publicables y actor autorizado; nunca publicar expediente/evidencia completos por defecto. |

Las concesiones del seed son referencia de diseño, no evidencia de los permisos de una cuenta o base desplegada. No existe bypass de Superadmin para resolver. Los demás roles y las solicitudes anónimas carecen de acceso privado salvo concesión explícita y contrato confirmado.

## Datos privados y salida pública

Política conservadora para el expediente: mientras no se valide el acceso, no entregar el dato. La vista local no consulta expedientes ni evidencias reales; su autorización detallada permanece pendiente. No se acreditan controles completos en producción.

| Información | Clasificación y acceso mínimo | Exclusiones |
| --- | --- | --- |
| Folio, estado, partido, temporada, cédula y descripción de incidencia | Privados del expediente; seleccionar solo el contexto necesario para el actor autorizado. | No inferir que el folio o el estado son públicos porque un partido lo sea. No exponer existencia ni conteos de casos ajenos. |
| Personas, equipos e identidad de involucrados | Privados; identidad mínima necesaria para revisar o ejercer el acceso de interesado que se confirme. | CURP, INE, domicilios, contactos y documentos personales no se incluyen en listados ni DTOs por defecto. |
| Evidencia, nombre de archivo y metadatos | Privados; también los metadatos pueden identificar personas. Acceso separado por archivo y expediente. | Sin URL pública permanente ni `storage_key` en respuestas. Sin archivos privados en portal, logs, caché compartida ni almacenamiento offline de esta vista. |
| Propuesta, cambios, motivos y notas de revisión | Privados para quienes reciban autorización específica. | No presentar deliberaciones o simulaciones como resolución ni enviarlas a interesados por defecto. |
| Resolución, autoridad, fechas, vigencia e historial | Privados en el expediente; conservar trazabilidad y versiones originales. | Una eventual publicación será una proyección mínima aprobada en PDGLD-81; no reutilizar el DTO privado. |
| Artículo, fuente y versión del catálogo | Lectura conforme al catálogo; su carácter oficial/publicable requiere confirmación. | Un texto documentado o `source.confirmed` no acredita por sí solo toda la aprobación y vigencia necesarias para resolver. Los `DEMO-*` nunca son oficiales. |
| Auditoría técnica | Acceso independiente según permisos de auditoría; registrar actor, acción, referencia, versión y motivo autorizado. | No copiar evidencias, tokens, enlaces firmados, secretos ni documentos personales en logs. Minimizar el contenido del motivo registrado. |

No se define ningún campo del expediente como público en esta entrega. Esto no modifica los datos ya públicos de otros módulos; la publicación disciplinaria queda pendiente de su contrato específico.

## Registro de decisiones pendientes y protección

Todas las entradas siguientes están **pendientes de confirmación**, sin valores reglamentarios por defecto. Sergio coordina el contrato de la historia y Víctor los cambios compartidos de permisos/schema; esto no les atribuye autoridad para aprobar reglas de la Liga. La persona u órgano que puede validarlas debe quedar identificado por la Liga.

| ID | Qué falta confirmar | Evidencia necesaria | Comportamiento hasta confirmar |
| --- | --- | --- | --- |
| D-01 Catálogo | Documento oficial, temporada/categoría, vigencia, versión y artículos aplicables; sujetos, tipos, unidades, valores y combinaciones admitidas. | Fuente y artículo identificables, versión, alcance, aprobación por autoridad identificada y fecha; resolver dependencias de PDGLD-69. | No generar propuesta automática ni consecuencia con regla ausente, ambigua, sintética o no confirmada. Mostrar «Propuesta pendiente de reglas». No usar cantidades de ejemplo como alternativa. |
| D-02 Autoridades | Quién consulta, mantiene/aprueba catálogo, revisa, valida, modifica, rechaza y firma; decisión individual/colegiada, suplencias y alcance por liga/temporada. | Matriz aprobada de acción, rol, ámbito y condiciones; mapeo técnico revisado con Víctor. | No habilitar operaciones reales sin correspondencia confirmada. Mantener separación capturista/resolutor; no conceder autoridad por nombre del rol o acceso al catálogo. |
| D-03 Cambios a propuesta | Si pueden cambiar artículo, destinatario, tipo, cantidad/monto, unidad, inicio/fin o combinación, y con qué límites y justificación. | Regla que enumere campos editables, límites, autoridad y necesidad de nueva revisión. | Bloquear modificaciones no expresamente admitidas. Conservar propuesta/artículo originales y versión; no permitir sustituirlos silenciosamente ni aceptar cualquier cambio solo por tener motivo. |
| D-04 Excepciones | Supuestos, precedencia, prueba exigida y autoridad; tratamiento de reincidencia, atenuantes, agravantes o acumulación, si la Liga los contempla. | Regla formal versionada y procedimiento verificable para cada excepción admitida. | No deducir excepciones de texto libre, antecedentes o prácticas supuestas; denegar el efecto afectado, sin inventar sanción sustitutiva. |
| D-05 Privacidad e interesados | Campos y documentos consultables por cada rol/interesado; vínculo de representación, alcance y contenido publicable. | Matriz de datos y acceso aprobada; contrato separado de PDGLD-81. | No conectar consultas/descargas sin definir su autorización; no publicar expediente ni evidencia. |
| D-06 Vigencia, recursos y efectos | Fecha efectiva, cómputo por partidos/jornadas/tiempo, plazos, recursos, suspensión de efectos, referencias de multa/baja y casos sin evento/autor de cédula. | Contratos acordados con PDGLD-28/88/77/87 y reglas aplicables; procedimiento autorizado para casos que no permiten verificar separación de funciones. | No inventar plazos ni cómputos, ejecutar bajas o marcar pagos. Si no se puede validar autoridad o aplicación atómica, no emitir la resolución que depende de ello. |

Para cerrar una decisión se registrarán ID, respuesta exacta, fuente/artículo y versión, autoridad que confirma, fecha, alcance y revisión técnica afectada. Una casilla marcada o un booleano enviado desde cliente no reemplaza esa evidencia. Si cambia la fuente o hay contradicciones, volver a bloquear las operaciones dependientes hasta aclararlas, preservando el historial.

La falta de una regla no impide consultar lo ya autorizado o preparar ejemplos sintéticos. Sí impide convertirlos en propuestas oficiales, emitir efectos ambiguos o considerar terminada la aceptación. Rechazar una propuesta requiere autoridad confirmada y trazabilidad; no implica absolución, archivo del caso ni cancelación de sanciones previas sin regla expresa.

## Verificación de este apartado

Revisión contra las descripciones de [PDGLD-27](https://victoranhernandez.atlassian.net/browse/PDGLD-27) y [PDGLD-159](https://victoranhernandez.atlassian.net/browse/PDGLD-159), el [contrato de catálogo](disciplinary-catalog.md), `prisma/permissions-data.ts`, `src/features/discipline/server/catalog.ts`, `src/features/discipline/contract.ts` y `src/server/auth/authorization-domain.ts`. Las vistas locales siguen siendo demostraciones; no se implementan descargas ni motor de resolución.

### Implementación local de permisos y bloqueos

- `server/case-access.ts` verifica sesión operativa y concesiones vigentes `discipline.READ` para Comisión o Superadmin. Excluye asignaciones de club y concesiones contextuales sin liga. No hereda `users.READ` del catálogo, no consulta casos ni expone concesiones/identidades en el DTO.
- La página consulta este servicio; `case-actions.ts` vuelve a comprobarlo al pulsar «Volver a comprobar permisos». Sin autorización devuelve `FORBIDDEN`; ante fallo devuelve `UNAVAILABLE`, sin detalles internos. La UI retira la demostración y su captura temporal cuando recibe denegación.
- `server/case-policy.ts` devuelve todas las operaciones oficiales bloqueadas y sus causas. No acepta confirmaciones desde cliente ni habilita excepciones de Superadmin. La guarda para futuros servicios deniega toda operación; todavía no hay una API para resolver o descargar. No confundir esa guarda con una integración completa de persistencia.
- La interfaz muestra privacidad, autoridades pendientes y motivos por acción. Descargar, validar, modificar y rechazar permanecen deshabilitados. El ensayo previo sigue siendo temporal y sintético: no envía el motivo ni aplica consecuencias.
- `npm run test:disciplinary-case-access` prueba servicio/acción reales con sesión y transporte de base simulados: concesiones insuficientes, revocación, fallos y política alterada por cliente. No acredita RBAC contra PostgreSQL real.
- `npm run test:disciplinary-case-ui` está preparado para verificar el componente en navegador con respuestas sintéticas, temas claro/oscuro y móvil/escritorio, y guardar capturas en `.artifacts/discipline/`. **No aprobado en esta entrega:** la ejecución restringida falló y quedó sin terminar; se interrumpió. El usuario no autorizó el reintento con Chrome fuera del entorno restringido. No se acredita revisión visual ni de teclado por este intento.
- Resultado local: cuatro pruebas de acceso aprobadas; TypeScript y ESLint de los archivos cambiados sin errores. Las pruebas del servicio usan transportes simulados, no PostgreSQL ni sesión HTTP real.

Estos cambios no aprueban las decisiones D-01 a D-06 ni completan PDGLD-159. La consulta de expedientes reales, autorización por recurso, descarga privada, resolución/vigencia y sus pruebas de base siguen pendientes.

Casos a verificar al integrar el servidor (no ejecutados por esta entrega documental):

- Permiso correcto con liga ajena: denegar caso, conteos y archivo incluso por identificador directo.
- Misma persona como capturista y resolutor, aun con cuentas distintas: denegar; autor ausente: no omitir el control.
- Delegado/jugador: entregar solo campos y recursos expresamente autorizados de su contexto; no resolver.
- Regla no confirmada, sintética, versión no aplicable o excepción sin norma: no producir propuesta oficial ni efectos.
- Cambio fuera del rango autorizado, sin motivo o con versión obsoleta: rechazar sin sobrescribir el original.
- Resolución permitida: conservar propuesta, artículo/versión, actor y motivo; persistir resolución/vigencia atómicamente y evitar duplicados.
- Lectura pública o logs: sin evidencia privada, datos personales innecesarios ni enlaces de descarga.

## Estados y respuestas

El esquema establece `OPEN` como valor inicial de `disciplinary_cases`; consultar restricciones y acordar transiciones antes de definir más valores persistidos. La pantalla debe distinguir, sin afirmar que son estados de base, expediente abierto, propuesta pendiente o disponible y decisión registrada. Carga, vacío, error y acceso denegado son estados de presentación separados.

El contrato futuro deberá distinguir resultado autorizado, ausencia de resultados, entrada inválida, falta de sesión o permiso, recurso inaccesible, versión obsoleta, regla pendiente y fallo temporal o resultado incierto. Los códigos HTTP, nombres de error y rutas se acuerdan con los servicios existentes; no se presentan aquí como implementados. Tras resultado incierto, consultar el acuse o reintentar con la misma clave y contenido, sin generar efectos duplicados.

## Integración y decisiones pendientes

- Confirmar autoridades, acceso de interesados, catálogo aplicable, rango de modificación y excepciones; mantener bloqueadas las propuestas o efectos que dependan de reglas no confirmadas.
- Acordar con responsables el contrato de resolución/vigencia para PDGLD-28/88 y las referencias para multa PDGLD-77 y baja PDGLD-87. No marcar pagos ni ejecutar bajas desde la Comisión sin el procedimiento correspondiente.
- Precisar versión y control de concurrencia de caso, idempotencia y preservación de artículo y propuesta originales; la resolución y vigencia deben persistirse juntas, con auditoría e historial.
- Coordinar schema, migraciones, RBAC y navegación compartida con Víctor. La evidencia privada no se comparte con la publicación de PDGLD-81 por defecto.
- El PR #75 ya figura integrado en la base revisada (`ad2fb23`); conservar el avance de liguilla y la apertura de expedientes en la confirmación transaccional al implementar los siguientes cambios.

## Ejemplo sintético de lectura

Un expediente `CEDULA-{eventId}` puede mostrar una incidencia grave, su partido, la descripción registrada y los involucrados disponibles. Si no hay regla confirmada, mostrar «Propuesta pendiente de reglas» y no ofrecer una sanción como resultado. Un expediente sin evidencia muestra una lista vacía; un actor sin permiso no recibe datos privados. Este ejemplo no demuestra persistencia ni aceptación.

La PDGLD-159 también requiere vistas navegables y su revisión de escritorio, móvil y teclado. Este documento por sí solo no completa esa subtarea ni cierra PDGLD-27.

## Acuerdo de acceso a evidencias · 29/11/2026

Decisión funcional confirmada por Sergio en la conversación de PDGLD-159. Este acuerdo concreta la descarga de D-05; no da por aprobadas las demás decisiones del contrato ni acredita implementación o permisos desplegados. Sustituye la indicación anterior de que los roles de descarga estaban pendientes.

- Presidencia, Secretaría y Comisión Disciplinaria pueden descargar evidencias de expedientes de su propia liga, con sesión y asignación vigentes.
- Los delegados pueden descargar evidencias únicamente de expedientes de su propio club y dentro de su ámbito de liga. El servidor debe comprobar la representación vigente y el vínculo del expediente con el club; no basta un identificador enviado por el cliente.
- Antes de entregar un archivo, comprobar la relación archivo–evidencia–expediente y la autorización del actor. No conceder acceso a expedientes de otro club por compartir partido. En expedientes con varios clubes, no habilitar descargas hasta poder determinar el alcance autorizado de cada evidencia.
- Registrar actor, expediente, evidencia, acción y fecha de la entrega autorizada, sin copiar el archivo ni enlaces privados a la bitácora. La entrega del acceso no demuestra que el usuario haya abierto el archivo.
- No conceder descarga a otros roles ni bypass por Superadmin. La publicación sigue siendo independiente.

Pendiente de implementación: consulta privada por recurso, comprobación de club y liga, entrega privada y auditoría. La guarda actual mantiene la descarga bloqueada hasta conectar estos controles; no se habilitará mediante un booleano global.

Criterios de verificación: permitir los tres perfiles administrativos en su liga y delegado en su club; denegar liga ajena, club ajeno, representación revocada, evidencia desvinculada y acceso directo sin sesión; registrar la entrega sin filtrar URLs privadas.

La revisión visual y el recorrido de aplicación quedan aplazados expresamente hasta que Sergio los solicite. No se consideran aprobados por este acuerdo.

### Conexión de descarga privada · 29/11/2026

Implementados `server/evidence-download.ts` y POST `/api/disciplinary-cases/[caseId]/evidence/[evidenceId]/download`. Obtiene actor de sesión, verifica origen, permiso READ vigente, liga explícita para administración y club para delegado; no concede bypass a Superadmin. Recomprueba permisos tras leer almacenamiento, verifica tamaño y SHA-256, registra entrega antes de devolver bytes con no-store. No devuelve claves de almacenamiento ni enlaces firmados.

El club se obtiene del equipo de la incidencia; casos sin ese vínculo no habilitan descarga de delegado. Pendiente ampliar el modelo para autorizar evidencias con varios clubes de manera explícita.

Almacenamiento requerido: bucket privado `disciplinary-evidence`, variable `SUPABASE_DISCIPLINARY_EVIDENCE_BUCKET=disciplinary-evidence` y configuración compartida de Supabase. El adaptador conserva el formato de claves privadas de siete segmentos (prefijo/v1/cinco UUID). No se creó el bucket remoto ni se migraron archivos existentes.

Validación: `node --test tests/integration/disciplinary-evidence.test.mjs`: 3 pruebas aprobadas con base, sesión de permisos y almacenamiento simulados. Cubren roles permitidos, ámbitos ajenos, Superadmin, revocación e integridad. No acreditan PostgreSQL, RLS ni almacenamiento real. Falta botón/listado autorizado en pantalla; no considerar completa la descarga desde la aplicación. Recorrido visual aplazado por solicitud del usuario.

### Descarga conectada a pantalla · 29/11/2026

El detalle incorpora listado autorizado y botones de descarga, progreso y mensajes de error. Presidencia, Secretaría y delegados con anexos autorizados reciben una vista limitada a evidencias cuando no pueden consultar el expediente completo; no se amplían los permisos de resolución ni se entregan deliberaciones. Acceso directo por la ruta del expediente; sigue pendiente comprobar la navegación completa de estos perfiles en el recorrido final.

La segunda autorización y el registro de entrega se ejecutan ahora en la misma transacción. El navegador recibe bytes privados, sin claves ni URL de almacenamiento.

Resultados ejecutados:
- `node --test tests/integration/disciplinary-evidence.test.mjs`: 3 aprobadas, transporte y base simulados.
- `node scripts/test-discipline-isolated.mjs`: 8 aprobadas con PostgreSQL 15 desechable; incluye descarga, permisos ajenos, vínculo expediente/evidencia, integridad y auditoría. Almacenamiento simulado; no acredita RLS remoto ni descargas reales de Supabase.
- `npx tsc --noEmit`: aprobado.
- Consulta real de configuración a Supabase: bucket `disciplinary-evidence` respondió 404. No se leyeron documentos ni se creó almacenamiento. La variable local del bucket también está ausente. Es necesario provisionar el bucket privado con tamaño y MIME del adaptador compartido, configurar la variable y registrar un archivo de prueba para verificar extremo a extremo.

No se realizó recorrido visual, commit ni push.

## Nota para Vic al revisar el PR: almacenamiento pendiente

Estado al 29/11/2026: el botón y el servicio están conectados, pero NO está acreditada la descarga completa con Supabase. La consulta del bucket devolvió 404. No se creó ni modificó almacenamiento remoto.

Preparación en el entorno donde se revise (comprobar el proyecto de Supabase de ese entorno):

1. Crear el bucket `disciplinary-evidence` con `public=false`, límite exacto de **10485760 bytes (10 MiB)** y únicamente estos MIME: `application/pdf`, `image/jpeg`, `image/png`. El adaptador rechaza una configuración distinta. No habilitar acceso público ni políticas anónimas para conseguir que funcione.
2. Configurar en el servidor `SUPABASE_DISCIPLINARY_EVIDENCE_BUCKET=disciplinary-evidence`, junto con `SUPABASE_URL` y `SUPABASE_STORAGE_SERVER_KEY` del mismo proyecto. La clave es privada: no usar variables NEXT_PUBLIC ni incluirla en el PR, documentación o capturas. Reiniciar/re desplegar la aplicación después de configurar el entorno.
3. Preparar un archivo sintético sin datos personales. La clave de objeto debe respetar `disciplinary-evidence/v1/<uuid>/<uuid>/<uuid>/<uuid>/<uuid>` (siete segmentos). Registrar su clave exacta, MIME, tamaño y SHA-256 en `files`, y vincularlo al expediente de prueba mediante `case_evidence`. Subir un objeto al bucket por sí solo no lo hace visible en la aplicación. Este cambio no incorpora un formulario de carga de evidencias.
4. Comprobar que la conexión limitada de la aplicación puede leer las relaciones necesarias y crear el acuse en `audit_logs`. Las pruebas actuales con PostgreSQL temporal no demuestran permisos/RLS del Preview remoto; no usar una conexión administrativa como sustituto de esa comprobación.
5. Con sesiones reales, descargar desde el botón como Presidencia, Secretaría y Comisión en su liga, y como delegado del club vinculado a la incidencia. Comprobar que otra liga, otro club, una asignación revocada y Superadmin sin uno de los roles autorizados no reciben el archivo. Verificar también expediente/evidencia desvinculados.
6. Verificar que el archivo recibido coincide, que se registra `DISCIPLINARY_EVIDENCE_DOWNLOAD` sin claves ni enlaces privados y que una falla de almacenamiento no anuncia éxito. Registrar entorno, versión y resultados sin secretos. El recorrido visual completo sigue aplazado hasta que Sergio lo indique.

Evidencia disponible: 8 pruebas aprobadas en PostgreSQL 15 desechable (almacenamiento simulado), 3 pruebas simuladas de descarga, TypeScript y ESLint. No presentar estas pruebas como validación del almacenamiento real. La descarga con Supabase permanece pendiente hasta completar la preparación y comprobación anteriores.

## Modificación justificada de cantidad · 29/11/2026

Acuerdo funcional de Sergio: solo se modifica la cantidad de partidos, jornadas o días dentro de los límites del reglamento. Se mantienen artículo, tipo y sujeto. Motivo, propuesta original, cambio, autoridad y fecha quedan conservados. Este acuerdo no autoriza cantidades concretas para una Liga.

Implementación local pendiente de pruebas:
- El parámetro versionado `disciplinaryResolution.modifications` admite `NOT_ALLOWED` (compatible con reglas anteriores) o `{ "mode": "QUANTITY_ONLY", "limits": [{ "articleId": "<UUID del artículo>", "min": <entero positivo>, "max": <entero positivo> }] }`. Los marcadores ilustran el contrato, no son configuración ejecutable. No se agregan límites por defecto; deben provenir de la autoridad del reglamento. No se cambia un reglamento ya aprobado en sitio.
- La pantalla ofrece modificación solo cuando el artículo tiene un rango autorizado; informa cantidad original, unidad y límites. La API exige motivo, cantidad distinta, entero y rango, además de las restricciones del tipo de consecuencia. No acepta cambios de artículo, destinatario, tipo, fechas o unidad.
- El servicio revalida reglamento, artículo, huella, permiso y separación de funciones. Conserva la propuesta original en el acuse y registra cantidad aplicada y límites. Crea resolución `PROPOSAL_MODIFIED`, sanción y auditoría en la misma transacción, con la misma protección de versión y reenvíos. No altera sanciones anteriores ni habilita excepciones.
- El historial presenta original y aplicada junto al motivo, autoridad, fecha y acuse. Ante respuesta incierta conserva el envío original para consultar/reintentar.

No se ejecutaron pruebas, TypeScript, ESLint ni recorrido por solicitud del usuario. Comprobar al final: límites inferior/superior, fuera de rango, cantidad igual, fracciones, campos ajenos, ausencia de autorización, regla modificada, reenvío concurrente, rollback e historial y los tres tipos de cantidad. Verificar también permisos del perfil limitado para consultar los acuses. No se cambió la base, no se hizo commit ni push.

### Preparación PDGLD-28/88 · 29/11/2026

Ver [contrato de resolución y efectos](disciplinary-effects-contract.md). Se prepara el acuse versionado de emisión y su consulta autorizada, conservando identificadores estables. No se implementaron descuentos, recálculo por recursos ni nuevos bloqueos. Unidades por partido/jornada reutilizarán `sanction_fulfillments`; las políticas ambiguas siguen pendientes. Cambio sin pruebas por instrucción de Sergio, sin commit ni push.

### Referencias de multa y baja · 29/11/2026

Ver [contrato PDGLD-77/87](disciplinary-referrals.md) y `referral-contract.ts`. Se preparan formatos privados con origen versionado, importe decimal y referencias estables. Pendiente acordar consumidor de tesorería con Víctor y procedimiento de baja deportiva. La emisión de multas/bajas sigue bloqueada; no se crean cargos, pagos ni bajas. Contrato preparado, todavía sin productor/consumidor conectados ni pruebas por solicitud del usuario.

### Actualización: productor PDGLD-77/87 conectado · 29/11/2026

Sustituye la limitación anterior de contrato sin productor: el servicio ahora persiste referencia de multa/baja junto con resolución, sanción y acuse, devuelve la misma en reintentos y la muestra en historial. Solo deriva sin bloqueo adicional de participación. No ejecuta cargos/pagos/bajas. Ver `disciplinary-referrals.md` para puntos de entrada y siguientes pasos del consumidor. Pendiente de pruebas por instrucción del usuario; sin commit ni push.

## Navegación y acceso por perfil · 29/11/2026

Implementación local, pendiente de todas las pruebas del cambio por instrucción de Sergio.

- Comisión con discipline.READ: conserva bandeja/detalle completos; APPROVE, ámbito y separación respecto al capturista se revalidan en servidor para decidir. Leer no concede resolver.
- Presidencia y Secretaría con discipline.READ y asignación de liga vigente: nueva entrada Evidencias autorizadas, sin deliberaciones/propuestas ni botones de decisión.
- Delegado con discipline.READ y club vigente: misma entrada limitada al club vinculado al equipo de la incidencia, dentro de su liga. No ve anexos del rival por compartir partido. No se conceden nuevos permisos ni se modifica el seed.
- Superadmin conserva únicamente el acceso de lectura completa ya existente cuando tiene discipline.READ. No se concede descarga por ese rol ni autorización para resolver.
- Otros perfiles no reciben la entrada. Las rutas y la descarga vuelven a comprobar permisos aunque alguien escriba la URL directamente; una cuenta con varios roles obtiene solo las capacidades válidas por ámbito de cada concesión.

`server/evidence-inbox.ts` lista exclusivamente folio y contexto liga/temporada de casos con anexos autorizados; filtra antes de paginar y no expone descripción, notas, nombres de archivos, claves ni conteos globales. La ruta `/discipline/evidence` incorpora búsqueda por folio, paginación, vacío, filtros inválidos, denegación, carga y error. `?view=evidence` en el detalle solo selecciona presentación reducida: no concede permisos ni devuelve propuesta/historial. Volver conduce a la bandeja de evidencias o al panel, sin enviar al delegado al catálogo de Comisión.

Pendiente para revisión final: matriz de perfiles con sesión real, varios roles/ligas, representación revocada, acceso directo, filtros/paginación sin fuga de datos, regreso, teclado y temas. No se ejecutaron pruebas, TypeScript ni ESLint. El bucket remoto continúa pendiente para Vic conforme a la nota previa. Sin commit ni push.
