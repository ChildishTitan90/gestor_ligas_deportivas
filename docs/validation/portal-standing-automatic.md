# Tabla pública acumulada — 9 de diciembre de 2026

## Decisión vigente (sustituye la autorización inicial)

La tabla de posiciones ya no se prepara en Programación ni se aprueba en Presidencia. Se publica automáticamente al cerrar las inscripciones de equipos de la temporada y se actualiza con los resultados oficiales. No hay aprobación por jornada.

- **Disparo:** `advanceSeason(seasonId, "close-registrations")` (`src/features/competitions/server/season-start.ts`) llama a `publishSeasonStandingsInTransaction` dentro de la misma transacción del cierre. Si la publicación falla, el cierre se revierte. No se confunde con iniciar la competencia ni con cerrar la temporada.
- **Ámbito:** una tabla vigente por temporada, categoría y grupo. Las jornadas de Clasificación son cortes de consulta e historial; no crean publicaciones.
- **Tabla inicial:** equipos con inscripción `REGISTERED`/`ACTIVE`, equipo y club activos y grupo asignado. Se excluyen las inscripciones `WITHDRAWN` y los equipos o clubes inactivos. Estadísticas y puntos en cero, sin posiciones ni desempates. No requiere jornadas ni reglamento aprobado.
- **Grupos asignados después del cierre:** `assignCompetitionGroup` y `distributeCompetitionGroups` actualizan la tabla inicial del grupo que recibe equipos.
- **Actualización:** la confirmación de cédula, la incomparecencia y la corrección oficial llaman a `refreshPublishedStandingsInTransaction`. El corte vigente es la última jornada con un resultado oficial de la fase regular del grupo. Los partidos de liguilla no la modifican. El recálculo manual no la invoca.
- **Retirada:** una retirada expresa (con `withdrawn_by`) oculta la tabla del grupo y detiene sus actualizaciones; ni un reintento del cierre ni un resultado posterior la vuelven a publicar. Retirar cualquier versión del grupo, aunque ya haya sido sustituida, oculta la vigente. Las versiones sustituidas quedan `WITHDRAWN` sin responsable y el historial las muestra como «Sustituida por una versión más reciente».
- **Idempotencia:** el candado de grupo (`hashtextextended(groupId,29)`) serializa cierre, asignación, resultados, corrección y retirada. Si la tabla no cambia, no se crea otra versión.
- **Validación deportiva:** publicar no valida la clasificación para la liguilla ni otros procesos; `standing_versions.status` conserva su significado.

## Migración

`20261209010000_pdgld81_automatic_standings_publication` sustituye la restricción del baseline que exigía revisor y publicador distinto para toda publicación `PUBLISHED`. La excepción es solo para `type='STANDINGS'` con `public_data.automatic = true`, sin revisor y publicada por quien originó la acción. Las demás publicaciones conservan la separación de funciones. La migración solo altera una restricción: no crea tablas ni desactiva RLS.

## Permisos de Preview

El plan `scripts/preview/runtime-plan.mjs` ya concede lo necesario (lectura de `season_teams`, `teams`, `clubs`, `groups`, `seasons.team_registration_closed_at`, y alta/actualización de `publications` sin `reviewed_by`). No se cambió el plan.

## Temporadas existentes

`scripts/backfill-public-standings.mts` revisa (por defecto, sin escribir) las temporadas no cerradas con inscripciones cerradas y, con `--apply --actor=<usuario>`, publica o actualiza su tabla mediante el mismo servicio. Es idempotente y respeta retiradas expresas. Para una base no local exige `--remote-host=<host>`. Debe ejecutarse después de aplicar la migración.

## Estado de verificación

Ejecutado localmente el 9 de diciembre de 2026 (Windows, Node 24), con PostgreSQL desechable en Docker y datos sintéticos, sin Supabase ni proveedores externos:

| Comprobación del CI | Resultado |
| --- | --- |
| `ci:guard-migrations`, `test:standings`, `public-read.test.ts`, `npm run lint` (0 errores), `npm run build`, `tsc --noEmit` | Aprobadas |
| Job de migraciones en PostgreSQL 15 y 17: `migrate deploy`, `migrate diff --exit-code`, `verify-database.mjs`, `publication-preview-acl.test.mjs`, `verify-production-security.mjs` | Aprobadas |
| `test:standings-integration` (15 y 17), `test:standings-confirmation`, `test:standings-workspace` (Chrome, rol Preview con RLS) | Aprobadas |
| `test:preview-competitions` (15 y 17), `test:competitions` (cierre real de inscripciones por HTTP), `test:auth` (incluye portal anónimo), `test:match-transitions-preview`, `test:competition-ui`, `test:seed`, `test:pdgld149` | Aprobadas |

Ajuste de las pruebas: la corrección oficial y la retirada usan su propio grupo («Grupo corrección») para que el recorrido de Chrome conserve intacto el Grupo A.

Limitaciones: `test:ci` reporta 5 fallos por creación de symlinks en Windows (`EPERM`) en controles que este cambio no toca; en el runner Linux del CI no aplica. `test:seed -- --existing` se sustituyó por `test:seed` con su propio contenedor, porque en este equipo `127.0.0.1:5433` es la base local de desarrollo. No se ejecutó el resto de suites del CI ajenas al flujo (tesorería, arbitraje, firmas, elegibilidad, offline). No se aplicó la migración ni el script de adecuación en ninguna base remota ni se modificó Supabase.
