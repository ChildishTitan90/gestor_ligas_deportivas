# PDGLD-171 — Revisión personal de las vistas

Inicio de la evidencia: 29/11/2026; actualización y aprobación visual: 02/12/2026. Rama: `feat/PDGLD-171-importacion-vista-previa`. Base actual integrada: develop `541299a` (incluye #75, #76, #77 y pagos #78). La usuaria aprobó el diseño, incluido el botón único de descarga; se preparó el commit local d73a712 y posteriormente indicó completar la entrega. Se publica un PR en borrador para comprobar CI. No se solicitó revisión al equipo ni se cambió Jira.

## Abrir y recorrer

URL: **http://127.0.0.1:3171/dev/imports**. Next dev escucha únicamente en loopback. No requiere login ni contraseña: el shell usa una cuenta sintética identificada como tal; no hay sesión válida ni acceso a servicios reales. Es una vista de desarrollo; no una excepción de autenticación a gestión/API.

1. Mantener **Clubes**, **DEMO · Liga Horizonte** y **DEMO · Apertura 2026**. Descargar [CSV sintético](../../public/examples/imports/clubes-sinteticos.csv) o [XLSX sintético](../../public/examples/imports/clubes-sinteticos.xlsx) desde la propia pantalla, y seleccionarlo. «Usar ejemplo sintético» carga el mismo CSV sin descarga.
2. En Columnas, comprobar/editar `referencia → Folio de club` y `nombre → Nombre del club`. Preparar vista previa.
3. Revisar las siete filas: una lista para revisar (fila 3), tres duplicadas (filas 2, 4 y 5), dos con errores (6 y 8), una ambigua (7). Expandir los datos originales/normalizados y probar filtros. Ninguna coincidencia se resuelve contra datos reales.
4. Seleccionar la fila 3, revisar resumen y simular confirmación. Probar Escape/Cancelar y confirmar con reconocimiento. El resultado siempre indica cero aplicaciones. Volver a las filas conserva la selección; cambiarla invalida la confirmación anterior. Se puede descargar un resumen sin celdas privadas.
5. Probar tema claro/oscuro desde el menú de cuenta y ancho móvil. Abrir «Probar otros estados de la vista» para carga, vacío, error y acceso denegado simulados. Cambiar entidad presenta los campos propuestos de equipos/jugadores/canchas/artículos; categoría o reglamento son obligatorios cuando corresponde.

Al salir/recargar se pierde la captura en memoria; se advierte. Cambiar archivo pide descarte. Los ejemplos incluyen solo datos inventados. No cargar datos personales reales en esta revisión. Si hay que reiniciar: desde este worktree, `npm run dev -- --hostname 127.0.0.1 --port 3171`. No necesita variables de conexión ni base de datos.

## Alcance observado

| Criterio de PDGLD-171 | Evidencia y límite |
| --- | --- |
| Carga CSV/XLSX y mapeo | Lector real en navegador, encabezados/columnas obligatorias, contexto dependiente y cinco entidades. Formatos finales por entidad aún propuestos. |
| Vista por fila, original/normalizada, claves e incidencias | Duplicados internos y de catálogo sintético; referencias/ambigüedades sintéticas; filas bloqueadas no seleccionables. No acredita conciliación privada real. |
| Resumen y confirmación | Selección explícita, resumen recuperable dentro de la pestaña, operación/huella, descarga sin celdas; confirmación simulada con cero registros aplicados. |
| Carga/vacío/error/denegación, escritorio/móvil y teclado | Chrome real, 390/1280 px, claro/oscuro, sin desborde; selector, menú móvil, foco de etapa/error, diálogo, Escape y retorno de foco. Estados de negocio/sesión simulados. |
| Contrato y autoridad por acción | [Contrato](../architecture/import-preview.md) y schemas estrictos; servicios/BD existentes inventariados. Autoridad real, archivos privados persistidos y efectos quedan para PDGLD-172 y acuerdo con Víctor. |
| Decisiones no confirmadas protegidas | La ruta funciona solo en desarrollo; sin API de importación, escrituras ni consultas a proveedores. Sin excepción de ventana ni fusión de personas. |

Comandos ejecutados sobre el árbol de trabajo:

```sh
node --import tsx --test src/features/imports/preview.test.ts src/features/auth/components/session-activity.test.mjs
IMPORT_EVIDENCE_DIR="$PWD/docs/validation/pdgld171" node --test tests/e2e/import-preview.test.mjs
npx next typegen
npm run typecheck
npm run lint
```

Pruebas de reglas/contrato/monitor: 17 aprobadas, cero fallos. Prueba de recorrido Chrome: una suite con aserciones de UI y lector real, datos/conciliación simulados; resultados en [browser-results.json](pdgld171/browser-results.json) y [log](pdgld171/browser-results.txt). Typecheck y lint aprobados. No se probó servidor de importación, idempotencia transaccional, auditoría ni proveedores porque no están implementados en esta etapa. La guarda de producción y el aislamiento exacto del monitor se comprobaron con pruebas unitarias; no se presenta como una ejecución de producción.

Capturas por etapa/estado en la carpeta `pdgld171`: [archivo escritorio claro](pdgld171/archivo-1280-light.png), [archivo móvil oscuro](pdgld171/archivo-390-dark.png), [filas móvil](pdgld171/filas-390-light.png), [resumen escritorio](pdgld171/resumen-1280-dark.png), [confirmación móvil](pdgld171/confirmacion-390-light.png). Cada etapa incluye los dos tamaños/temas. El controlador oculta únicamente el portal de herramientas de Next en las capturas; no cambia controles ni resultados del producto.

Se corrigió una aserción del harness que consultaba el primer h2 global en lugar de identificar la etapa dentro del shell. Los resultados publicados corresponden a la repetición completa aprobada, no al intento incompleto.

## Pendientes antes de revisión del equipo

La aceptación visual de la usuaria quedó confirmada el 02/12/2026. Se prepara la revisión del commit local; la solicitud al equipo y la publicación esperan su indicación. Con Víctor quedan formatos/columnas/claves externas definitivas, atomicidad y parciales por conjunto dependiente, política de ventana inicial, retención privada y permisos/adaptadores de servidor. La implementación/aplicación definitiva es PDGLD-172; integración y aceptación integral son PDGLD-173. Estas vistas no cierran PDGLD-39 ni PDGLD-171 por sí solas.

## Ajuste solicitado el 02/12/2026

Un solo botón «Descargar archivo de prueba» abre un diálogo para seleccionar CSV o XLSX y descargar el ejemplo. El selector comienza sin formato; no descarga hasta elegir y confirmar. Escape devuelve el foco sin descargar. La regresión de Chrome comprueba ambos archivos descargados byte a byte contra los ejemplos sintéticos y registra la vista `descarga-formato` en los dos tamaños y temas. La descarga del resumen permanece en su etapa correspondiente.

Se actualizó el worktree por fast-forward a develop 0c6e7ca (#77), conservando los cambios locales sin commit. Las comprobaciones de este ajuste y su resultado corresponden al registro `download-browser-results.txt`, `download-typecheck.txt` y `download-lint.txt` de la carpeta de evidencia. La usuaria aprobó este ajuste y el diseño el 02/12/2026.

Resultado del ajuste: recorrido Chrome aprobado, cero fallos; CSV y XLSX descargados y cotejados byte a byte; typecheck aprobado. Lint termina sin errores y con 20 advertencias en archivos integrados de develop, ajenos al control de descarga. Se corrigió la espera del harness para que el descarte se accione después de recibir su foco inicial.

Comandos repetibles añadidos: `npm run test:import-preview` para contrato/parsing/aislamiento, y `npm run test:import-preview-browser` con el servidor local 3171 ya iniciado para el recorrido de Chrome. No se afirma que estas suites nuevas estén conectadas al CI remoto; no hubo publicación en esta etapa.

## Preparación para cerrar la etapa

La instrucción posterior de la usuaria autoriza preparar la publicación. Se añade ejecución al CI de `test:import-preview` y del nuevo `test:import-preview-isolated`: este último inicia y retira su propio servidor Next en loopback, sin BD ni credenciales habituales, y ejecuta Chrome sobre él. El contrato propuesto también rechaza mapeos incompletos, duplicados o de campos ajenos. La evidencia final corresponde a 18 pruebas unitarias y a la ejecución aislada; los 17 casos anteriores se conservan como registro histórico.

[Pasos concretos de cierre](pdgld171-closeout.md). La revisión independiente, aceptación técnica, merge y transiciones Jira siguen pendientes de las personas responsables. Los pendientes documentados/protegidos no se presentan como acuerdos confirmados ni como motivo para implementar PDGLD-172 dentro de esta subtarea.

## Corrección del primer CI e integración de pagos

El [primer CI](https://github.com/ChildishTitan90/gestor_ligas_deportivas/actions/runs/46991748750) detectó que el controlador de Chrome intentaba enfocar el selector de formato antes de abrirse el diálogo y recibir su foco inicial. Se añadió una espera observable del diálogo y de su foco seguro antes de interactuar con descarga, confirmación y descarte; no se cambia el producto ni se omite ninguna aserción.

También se integró develop 541299a (PR #78), conservando pagos, esquema/migraciones, navegación, permisos y CI. El único conflicto documental se resolvió conservando ambos registros de refinamiento. El árbol integrado pasó las 18 pruebas de importación/monitor, el recorrido aislado de Chrome, 104 controles del pipeline, typecheck y Prisma validate. Lint conserva las 20 advertencias de disciplina, sin errores. La comparación final con develop no modifica las migraciones compartidas. Los resultados remotos del SHA final están en el PR #79.
