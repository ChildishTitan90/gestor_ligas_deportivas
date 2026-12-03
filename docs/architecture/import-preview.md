# PDGLD-171 — Contrato y vistas de importación

Revisión local de diseño del 29/11/2026, rama `feat/PDGLD-171-importacion-vista-previa`, base `origin/develop` 13e05a4. Fuentes: [PDGLD-171](https://victoranhernandez.atlassian.net/browse/PDGLD-171) y [PDGLD-39](https://victoranhernandez.atlassian.net/browse/PDGLD-39), sin comentarios al consultarlos. La usuaria aprobó el diseño el 02/12/2026, incluido el botón único de descarga. Tras la aprobación visual y la instrucción posterior de completar la entrega, se prepara la publicación en un PR en borrador con CI. La solicitud de revisión al equipo y el merge siguen pendientes. La aprobación visual no sustituye los acuerdos de servidor con Víctor.

## Acuerdos comprobados y decisiones pendientes

Jira acuerda CSV/Excel para clubes, equipos, jugadores y canchas, además de carga de artículos; solo SECRETARY/SUPERADMIN importan dentro de su ámbito. Exige vista previa, duplicados, ambigüedades, errores por fila, aplicación sin inválidos e idempotencia/atomicidad/auditoría. Una ambigüedad no autoriza fusionar. La importación no elude reglas del alta manual ni habilita excepciones a ventanas. No se encontró un contrato de importación previo en src ni docs.

El esquema existente ofrece claves únicas; su existencia **no acredita** que Víctor/Liga haya aprobado usarlas como claves externas de conciliación. Se propone:

| Entidad | Identidad ya restringida en PostgreSQL | Campos de la vista propuestos | Reutilización que debe resolver PDGLD-172 |
| --- | --- | --- | --- |
| Clubes | `clubs.reference_number` único | referencia, nombre | `submitAffiliation` en `clubs/server/affiliation-service.ts` conserva validación/expediente; `maintainClubOrTeam` es mantenimiento, no otro alta. Acordar incorporación inicial sin eludir afiliación. |
| Equipos | `teams.reference_number` único; equipo pertenece a club; inscripción por temporada | referencia, nombre, folio de club; categoría en contexto | `enrollTeam` en `clubs/server/team-enrollment-service.ts`, contrato `teamEnrollmentSchema`, ventana, ámbito, operación y cargos existentes. No escribir directamente en teams/season_teams. |
| Jugadores/personas | `people.curp` único; inscripción y persona son distintas | CURP, nombres, primer apellido, nacimiento ISO, folio de equipo; temporada/categoría en contexto | `registerPlayerForActor` en `players/server/service.ts`, `playerIdentitySchema`, políticas, documentos e identidad. No usar nombres para unir personas. `registration-intake.ts` puede consultar CURP: NO invocarlo en esta preview ni en pruebas automáticas con proveedor real. |
| Canchas | `(league_id, code)` único | código, nombre, dirección | `saveVenueForActor` en `venues/server/service.ts`, `venueSchema` y permiso/ámbito de cancha. Faltan campos operativos obligatorios en el mapeo final. |
| Artículos | `(competition_rule_id, number)` único | número, descripción, código de sanción; reglamento en contexto | `mutateCatalogForActor` en `discipline/server/catalog.ts`, `catalogMutation`, revisión/estado de reglamento y parámetros. Acordar diccionario de sanciones y parámetros. |

El baseline ya contiene `imports` (temporada, archivo privado, entidad, SHA, actor, estado) e `import_rows` (fila, clave natural, datos privados, errores, aplicada), con unicidad `(season_id, entity, sha256)` y `(import_id,row_number)`. No se crean tablas ni migraciones en PDGLD-171. La unicidad del archivo por sí sola no define idempotencia de un cambio de mapeo/intención ni la unidad transaccional.

Pendientes explícitos con Víctor:

1. Aprobar columnas, formatos de fechas, claves externas y referencias por entidad, junto con campos adicionales de los contratos reales. El mapeo actual es una propuesta visual; una fila «lista para revisar» no es un alta válida.
2. Definir fila/conjunto dependiente como unidad atómica, política de parciales y tratamiento de relaciones entre archivos. Hasta acordarlo no se habilita aplicación.
3. Resolver si existe una excepción autorizada para incorporación inicial fuera de ventana. Mientras no exista regla registrada, denegar ese efecto.
4. Definir retención/borrado de originales privados, reportes, filas y lotes, cuotas del servidor y permiso IMPORT por módulo/entidad. No se guarda contenido privado en público, logs o auditoría.
5. Acordar adaptadores/entradas reales de importación y su navegación con el responsable. La ruta local no se añade a navegación de producción; no se presentan APIs propuestas como implementadas.

## Contrato de datos y autoridad

`src/features/imports/contract.ts` define entidades, límites de la preview, mapeo, filas originales/normalizadas, referencia, incidencias, operación, huella, contexto y estados. `schemas.ts` propone entradas estrictas para el adaptador futuro: archivo privado identificado por UUID + SHA-256 + formato/tamaño, contexto por UUID, mapeo; confirmación con operación, revisión esperada, huella y filas únicas seleccionadas. No permite al cliente afirmar que se aplicaron filas.

| Acción | Autoridad requerida en servidor al integrar | Salida/errores |
| --- | --- | --- |
| Consultar contexto | Sesión operativa, SECRETARY/SUPERADMIN vigentes y permiso/ámbito por liga; verificar temporada/categoría/reglamento contra esa liga | Catálogos mínimos; UNAUTHENTICATED/FORBIDDEN/CONTEXT_MISMATCH. No filtrar datos de otra liga al cliente. |
| Cargar/leer/descargar original o vista privada | La misma autorización en **cada** entrada, propietario del lote y ámbito vigente; tamaño y contenido validados por servidor | Referencia privada, no URL pública; INVALID_FILE/INVALID_MAPPING. No confiar en extensión ni rol/contexto del navegador. |
| Conciliar/previsualizar | Revalidar autoridad y datos en servicio; lectura sin efectos de negocio | Filas listas para revisar, error, duplicada, ambigua. Ambigua/rechazada queda bloqueada; DECISION_REQUIRED si falta política. |
| Confirmar/aplicar (PDGLD-172) | Reautorizar operación y cada alta, ventana, documentos y referencias; reconciliar revisión/huella/intención; usar servicios de dominio | PREVIEW_STALE/OPERATION_CONFLICT/WINDOW_CLOSED; filas aplicadas solo tras transacción y acuse. No aplicar inválidas. |
| Recuperar resultado | Autorizar actor/ámbito de la operación; consulta antes de reenviar | Estado oficial APPLYING/APPLIED/PARTIAL/REJECTED; respuesta incierta se presenta UNCONFIRMED y no provoca duplicación. |

`PermissionAction` ya admite IMPORT en `server/auth/authorization.ts`; no se crea una concesión por suposición. Las autorizaciones existentes de alta no se sustituyen por una nueva matriz cliente. Auditoría futura: actor, entidad, operación, contexto y contadores/códigos, nunca contenido de celdas, CURP, archivos, credenciales ni secretos.

## Comportamiento implementado para revisión personal

Única ruta activa nueva: `/dev/imports`, 404 fuera de NODE_ENV=development. Reutiliza `ManagementShell`, encabezado, `ProcessSteps`, `SelectField`, `FormDialog`, tokens y menú/temas. Cuenta y navegación **sintéticas**, sin sesión ni credenciales; no se exime ninguna API ni página real de autenticación. El monitor global omite exclusivamente esta ruta exacta en desarrollo; la regresión comprueba que otras rutas y producción mantienen el monitor.

Lectura real de CSV UTF-8 con coma/punto y coma, comillas/escapes/saltos; XLSX ZIP con una hoja, cadenas compartidas/inline y valores. Rechaza cifrado, macros, vínculos externos, fórmulas XLSX, XML con declaraciones y estructura/tamaño inválidos; valores CSV con prefijo de fórmula se marcan como errores. Fechas XLSX: texto ISO, no conversión implícita de seriales ni evaluación de fórmulas. Límites técnicos **propuestos para la vista**: 2 MiB, 10 MiB expandidos, 500 filas, 50 columnas, 4000 caracteres/celda, 100 partes ZIP. Víctor debe acordar límites de backend.

La conciliación es simulada: `EXISTENTE-001` representa una clave ya existente; `Deportivo Central` sin referencia representa dos coincidencias por nombre; `CLUB-DEMO`/`EQUIPO-DEMO` son las únicas referencias del fixture. Duplicados internos bloquean todas sus apariciones. No hay consulta de BD, coincidencia privada real, aplicación, consumo de proveedores, auditoría real ni acuse persistido.

Archivo y filas viven solo en memoria de esta pestaña. Cambiar archivo requiere descarte; recargar/salir advierte pérdida. Mapeo, filtro y selección se conservan al retroceder; ajustar el mapeo genera otra operación y descarta selección anterior. La selección requiere acción explícita y excluye errores/duplicados/ambigüedades. Resumen recuperable dentro de la pestaña; JSON descargable con contadores, filas seleccionadas, huella/operación, `simulated:true` y `applied:0`, sin celdas originales ni normalizadas. La confirmación dice siempre simulación y no sustituye un acuse de PDGLD-172.

Ejemplos públicos contienen únicamente datos inventados. Archivos de usuarios nunca se escriben en public/. La vista pide solo datos sintéticos; no es el canal de importación de documentos reales. El permiso real de servidor y la persistencia privada de archivos/lotes permanecen pendientes de PDGLD-172, no acreditados mediante el escenario visual de acceso denegado.
