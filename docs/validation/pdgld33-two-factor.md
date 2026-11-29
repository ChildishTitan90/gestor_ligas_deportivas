# PDGLD-33 · Evidencia y matriz de aceptación

28/11/2026. Código funcional probado: `5031d6837a5bfe9bb37064e014b5d7d1ad54d157`. `develop` integrado: `c3d1fae` (incluido PR #74 de Víctor). [PR #76](https://github.com/ChildishTitan90/gestor_ligas_deportivas/pull/76). La publicación posterior de esta evidencia solo agrega documentación/capturas; el CI del SHA final del PR vuelve a comprobar la entrega completa.

## Entorno, fuentes y conservación

[Metadatos del entorno](pdgld33/environment.json). Node 24.22.0, Prisma 7.10.1, NextAuth 4.24.15, Chrome 158.0.8127.88 y PostgreSQL 15.19/17.12 en contenedores exclusivos de PDGLD-33. Cada ejecución crea y elimina bases aleatorias. La aplicación utiliza `gestor_ligas_preview`, sin superusuario ni BYPASSRLS y con RLS activo; la conexión propietaria se usa exclusivamente para migraciones y fixtures sintéticos. No se usaron bases habituales, Supabase ni proveedores reales.

El árbol original de `/Users/nickserrato/Documents/Proyectos/gestor_ligas_deportivas` se conserva. Se trabajó en `/private/tmp/pdgld33-review-20261128` desde la rama publicada `de459e5`. `skills-lock.json` no forma parte del diff ni del PR. La integración preserva las migraciones de ambas entregas, esquema, navegación, permisos Preview, correlación de auditoría y CI de tesorería.

Se consultaron PDGLD-33 y PDGLD-168/169/170, sin comentarios al revisarlos. El [ERS disponible](https://docs.google.com/document/d/1iJRdP4IOxhM__ft8X_y5gWOeOOflszzZcCvfqr4ckPU/edit), versión 0.1, acredita RNF02 y contiene RF01–RF05; no permite cotejar RF18. Las búsquedas adicionales en Drive y Confluence no localizaron una versión con RF18. Elegibilidad y criterios proceden de Jira; TOTP y recuperación fueron confirmados por Nickte. La prioridad/aceptación de Liga no se deduce de esta implementación. [Contrato](../architecture/two-factor-authentication.md).

## Resultados observados

| Criterio | Evidencia ejecutada | Resultado |
| --- | --- | --- |
| Roles y propiedad | HTTP/SQL: SUPERADMIN, EXECUTIVE_PRESIDENT, DISCIPLINARY_BOARD; rol ajeno, ausente o vencido; operación de otra sesión y userId manipulado; Origin ajeno | Pasa |
| Alta incompleta y confirmada | Iniciar no activa ni bloquea el flujo sin MFA; código incorrecto no activa; caducidad del pendiente; confirmaciones concurrentes con un ganador; diez códigos nuevos y revocación | Pasa |
| Solo contraseña | Sesión PENDING; `/api/access`, páginas directas y cambio de contraseña denegados; update manipulado no promueve ni renueva el plazo | Pasa |
| TOTP | HTTP inválido, vencido y valor exacto reutilizado; vectores RFC 6238, ±1 intervalo y límites exactos con reloj sintético en pruebas puras | Pasa |
| Cinco fallos y bloqueo | Quinto fallo devuelve 429; otro desafío conserva el mismo plazo; quince minutos y no extensión comprobados en regla pura | Pasa |
| Cambio/desactivación | Contraseña y factor actual/respaldo; confirmación errónea o vencida conserva factor anterior; cambio y desactivación revocan otras cookies; login sin MFA tras desactivar | Pasa |
| Recuperación con último código | Dos sesiones consumen concurrentemente el último respaldo: un ganador, acceso únicamente RECOVERY; confirma TOTP nuevo, recibe diez códigos y vuelve a entrar con contraseña y TOTP nuevo | Pasa |
| Abandono/caducidad | Cancelación en Chrome/HTTP y caducidad persistida de recuperación: sesión denegada, secreto anterior conservado y respaldo consumido; reutilización rechazada; autenticador anterior permite un nuevo acceso | Pasa |
| Auditoría y atomicidad | Eventos MFA mínimos, inmutabilidad, denegación de roles API, ausencia de secretos/códigos; fallo sintético de auditoría revierte factor, códigos y revocación | Pasa |
| Actividad y cierre concurrentes | Una renovación durante un bloqueo de fila no invalida la sesión; activación y cierre de otra sesión simultáneos, con orden cuenta → sesiones → evento y resultados consistentes | Pasa |
| Acuse descartado | HTTP: se descarta la entrega tras commit; no se repite emisión ni activación, la consulta oficial conserva el factor y diez hashes | Pasa; pérdida de entrega simulada, commit PostgreSQL real |
| Migración | Segunda base desechable con usuarios/sesiones existentes y marcadores sintéticos coherentes: conserva datos, instala RLS, aplica restricciones y detiene secretos heredados ambiguos | Pasa |
| Chrome y accesibilidad | Pantallas reales 390/1280, claro/oscuro: alta/confirmación, error/foco, entrega única, reingreso por formulario real, selector con teclado, aviso anterior al consumo, recuperación/cancelación, diálogo, Escape/retorno de foco y desactivación | Pasa; capturas saneadas |
| Sin MFA | HTTP: cuentas sin factor conservan acceso; alta sin confirmar no cambia su login; desactivación permite nuevo login sin desafío | Pasa; regresión completa adicional en CI |

La recuperación de contraseña (PDGLD-32) y la recuperación MFA siguen separadas. No hay bypass administrativo ni recuperación MFA por correo. La pérdida de autenticador y de todos los códigos se explica antes de activar, pero su procedimiento humano continúa pendiente.

## Comandos y artefactos

```sh
# Contenedores desechables propios ya iniciados; nunca usar las bases habituales.
DIRECT_URL=<conexion-desechable-loopback:55415> AUTH_TEST_POSTGRES_PORT=55415 node scripts/test-auth.mjs --two-factor
DIRECT_URL=<conexion-desechable-loopback:55417> AUTH_TEST_POSTGRES_PORT=55417 node scripts/test-auth.mjs --two-factor
# MFA_EVIDENCE_DIR permite guardar capturas; se ocultan secretos antes de capturarlas.
npx --no-install next typegen
npm run typecheck
npm run lint
npx --no-install prisma validate
npm run ci:guard-migrations
npm run test:ci
```

- [PostgreSQL 15: 11 pruebas, cero fallos](pdgld33/pg15/run.txt); [PostgreSQL 17: 11 pruebas, cero fallos](pdgld33/pg17/run.txt).
- [51 pruebas unitarias y de regresión pertinentes, cero fallos](pdgld33/unit-results.txt): TOTP/cifrado/respaldo, sesiones, login, mantenimiento de cuentas, credencial administrativa y recuperación de contraseña.
- [Monitor de sesión: nueve pruebas, cero fallos](pdgld33/session-activity-results.txt), incluida la conservación de la entrega única sin conceder acceso operativo.
- [Seed e integridad](pdgld33/seed-results.txt): comprobación exacta de 114 tablas, transacciones, idempotencia y perfil demo; cero fallos.
- `test:ci`: 100 pruebas, cero fallos, incluidos permisos mínimos, planes de producción y adaptación del runner aislado. La referencia de migraciones existentes permanece intacta.
- [Resultados de Chrome PG15](pdgld33/pg15/browser-results.json) y [PG17](pdgld33/pg17/browser-results.json). Capturas: [configuración móvil clara](pdgld33/pg17/configuracion-390-light.png), [aviso móvil oscuro](pdgld33/pg17/recuperacion-aviso-390-dark.png), [desactivación móvil oscura](pdgld33/pg17/desactivacion-confirmacion-390-dark.png). Cada recorrido también dispone de 1280 px y del otro tema.
- El workflow ejecuta la suite MFA en PostgreSQL 15 y 17 dentro de los jobs de base de datos requeridos. El [CI del código funcional 5031d68](https://github.com/ChildishTitan90/gestor_ligas_deportivas/actions/runs/46196483903) terminó aprobado, incluidos MFA, autenticación, seed y ambos PostgreSQL. Consultar [CI asociado al SHA final](https://github.com/ChildishTitan90/gestor_ligas_deportivas/pull/76/checks), incluido `CI listo para integrar`.

Se corrigieron los fallos observados durante la preparación: contexto de auditoría del fixture, coherencia de marcadores del entorno sintético, preservación de límites del runner, foco del diálogo, orden de bloqueos y carreras del harness de cookies/intervalo, vigencia evaluada antes de un bloqueo e importación de navegación desde lecturas puras. El monitor global conserva el acuse MFA en memoria tras revocar la sesión, sin relajar controles del servidor. Los fixtures esperan margen antes de generar un TOTP del intervalo anterior; el verificador conserva sus treinta segundos, ±1 y rechazo de reutilización. No se atribuye validez a una ejecución fallida anterior. El runner agregado de autorización conserva su restricción a 5432/5433; los puertos alternativos están acotados a MFA, y CI ejecuta las regresiones generales en 5432.

## Integración posterior de liguilla (#75)

El 28 de noviembre se integró `origin/develop` en `ad2fb237b55457390b9950942645628cb9c71195` (PR #75 de Sergio), partiendo del último SHA publicado de #76, `b48e50d0b2658e54adfbe6b879c74e852250870f`. El conflicto de `scripts/preview/runtime-plan.mjs` se resolvió conservando las altas/actualizaciones MFA y las de fases y llaves. Se conserva `stage_id` solo al crear partidos y su prohibición de actualización. La regresión de permisos verifica ambos recorridos sin habilitar borrado de sus registros.

Resultados locales sobre el árbol integrado: `npm run test:ci` (101/101); reglas de liguilla, cierre, fechas, canchas, PDF y criptografía MFA (27/27); `node scripts/test-scheduling-preview.mjs` (1/1, rol Preview con RLS); `node scripts/test-standings-isolated.mjs` (25/25, incluida liguilla con rol Preview); `node scripts/test-auth.mjs --two-factor` (11/11, PostgreSQL 15 desechable y Chrome real, 390/1280 claro/oscuro). Typecheck, lint, Prisma validate y control de migraciones aprobados. Los contenedores creados por estas ejecuciones fueron retirados; no se usaron las bases habituales ni Supabase.

Hubo ejecuciones locales MFA incompletas por cortes de CDP y una sesión rechazada durante una ejecución prolongada. La ejecución completa posterior pasó sin cambiar los límites de TOTP, caducidad o autorización. Los resultados anteriores permanecen como evidencia histórica de sus SHA; el [CI del nuevo commit de integración](https://github.com/ChildishTitan90/gestor_ligas_deportivas/pull/76/checks) revalida MFA en PostgreSQL 15 y 17 y las regresiones generales. El PR registra el SHA y el resultado de esa ejecución.

## Revisión, aceptación y recomendación Jira

| Ticket | Recomendación | Evidencia y pendiente / responsable |
| --- | --- | --- |
| PDGLD-168 | Lista para revisión; no cerrar todavía | Contrato y vistas verificadas en Chrome. Falta revisión independiente de UI/teclado por otra persona del equipo. |
| PDGLD-169 | Lista para revisión; no cerrar todavía | Persistencia, autorización, concurrencia, auditoría, revocación y migración acreditadas. Falta revisión técnica independiente. |
| PDGLD-170 | Mantener abierta hasta aceptación e integración | Matriz ejecutada, CI enlazado. Falta revisión, merge a develop y aceptación funcional por Nickte/equipo. |
| PDGLD-33 | Mantener abierta | No se acredita cierre solo por código o CI. Requiere las etapas anteriores y aceptación de los criterios por el equipo/Liga. |

El revisor debe comprobar contrato, migración y límites de autoridad, repetir alta/recuperación/desactivación con datos sintéticos y revisar ambos temas y teclado. Nickte conserva el merge final y las transiciones Jira. Liga/equipo debe cotejar RF18/prioridad y acordar el procedimiento humano de pérdida total. El responsable del ambiente debe configurar una `MFA_ENCRYPTION_KEY` exclusiva y estable antes de habilitar MFA allí; no se desplegó ni configuró producción en esta tarea.
