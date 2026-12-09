import 'server-only';
import { createHash } from 'node:crypto';
import type { Prisma } from '@prisma/client';
import type { PublicStandingStatus } from '../types';

type Tx = Prisma.TransactionClient;

/** Resultado de sincronizar la tabla pública vigente de un grupo. */
export type PublicTableOutcome = 'PUBLISHED' | 'UPDATED' | 'UNCHANGED' | 'WITHDRAWN' | 'REGISTRATION_OPEN' | 'NO_TEAMS' | 'SEASON_CLOSED';

export type StandingSnapshotRow = { position: number | null; team: string; pj: number; pg: number; pe: number; pp: number; gf: number; gc: number; dg: number; points: number };
export type StandingSnapshot = {
  formatVersion: 1; automatic: true; preliminary: boolean;
  source: { standingVersionId: string } | { seasonId: string; groupId: string; registrationClosedAt: string; roster: string };
  context: { groupId: string; category: string; group: string; matchday: number | null };
  standings: StandingSnapshotRow[];
};

/** Las tablas iniciales no tienen versión calculada; su grupo vive en el contexto público. */
export function groupStandingPublications(groupId: string): Prisma.publicationsWhereInput {
  return { type: 'STANDINGS', OR: [
    { standing_versions: { group_id: groupId } },
    { standing_version_id: null, public_data: { path: ['context', 'groupId'], equals: groupId } },
  ] };
}

/** Mismo candado que la materialización, las correcciones oficiales y la retirada. */
export async function lockGroupStandings(tx: Tx, groupId: string) {
  await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${groupId},29))::text`;
}

const publicationSelect = { id: true, status: true, withdrawn_by: true, standing_version_id: true, public_data: true, source_ref: true, published_at: true } as const;

/** Una retirada expresa (con responsable) detiene las actualizaciones del grupo.
 * Una versión sustituida por una actualización queda WITHDRAWN sin responsable. */
export async function groupPublicTable(tx: Tx, groupId: string) {
  const where = groupStandingPublications(groupId);
  const latest = await tx.publications.findFirst({ where: { ...where, status: { in: ['PUBLISHED', 'WITHDRAWN'] } },
    orderBy: [{ created_at: 'desc' }, { id: 'desc' }], select: publicationSelect });
  const active = await tx.publications.findFirst({ where: { ...where, status: 'PUBLISHED' },
    orderBy: [{ published_at: 'desc' }, { id: 'desc' }], select: publicationSelect });
  return { active, withdrawn: !active && latest?.status === 'WITHDRAWN' && latest.withdrawn_by !== null };
}

/** Inscripción válida: REGISTERED/ACTIVE (nunca WITHDRAWN), con equipo y club activos y grupo asignado. */
export function validGroupTeams(tx: Tx, seasonId: string, groupId: string) {
  return tx.season_teams.findMany({
    where: { season_id: seasonId, group_id: groupId, status: { in: ['REGISTERED', 'ACTIVE'] }, teams: { status: 'ACTIVE', clubs: { status: 'ACTIVE' } } },
    select: { id: true, teams: { select: { name: true } } }, orderBy: [{ teams: { name: 'asc' } }, { id: 'asc' }],
  });
}

/** Tabla inicial: equipos inscritos con estadísticas en cero y sin posiciones ni desempates inventados. */
export function registrationSnapshot(input: { seasonId: string; groupId: string; registrationClosedAt: Date; category: string; group: string; teams: { id: string; name: string }[] }): StandingSnapshot {
  // Solo una huella del conjunto de inscripciones; los IDs internos no se publican.
  const roster = createHash('sha256').update(input.teams.map(team => team.id).sort().join(',')).digest('hex');
  return { formatVersion: 1, automatic: true, preliminary: false,
    source: { seasonId: input.seasonId, groupId: input.groupId, registrationClosedAt: input.registrationClosedAt.toISOString(), roster },
    context: { groupId: input.groupId, category: input.category, group: input.group, matchday: null },
    standings: input.teams.map(team => ({ position: null, team: team.name, pj: 0, pg: 0, pe: 0, pp: 0, gf: 0, gc: 0, dg: 0, points: 0 })) };
}

/** Sustituye la copia vigente (si existe) por una nueva, conservando la cadena de versiones.
 * La publicación automática no tiene revisor: la autoriza la acción oficial que la origina. */
export async function replacePublicTable(tx: Tx, input: { actorId: string; leagueId: string; seasonId: string; standingVersionId: string | null; previousId: string | null; snapshot: StandingSnapshot; reason: string }) {
  await tx.$queryRaw`SELECT set_config('app.user_id',${input.actorId},true),set_config('app.reason',${input.reason},true)`;
  if (input.previousId) await tx.publications.update({ where: { id: input.previousId }, data: { status: 'WITHDRAWN' }, select: { id: true } });
  const json = input.snapshot as unknown as Prisma.InputJsonObject;
  return tx.publications.create({ data: { league_id: input.leagueId, season_id: input.seasonId, type: 'STANDINGS', status: 'PUBLISHED',
    standing_version_id: input.standingVersionId, public_data: json, source_ref: json.source as Prisma.InputJsonObject,
    previous_publication_id: input.previousId, created_by: input.actorId, published_by: input.actorId, published_at: new Date() }, select: { id: true } });
}

/** Estado de la tabla pública de un grupo para la pantalla de Clasificación. Sin datos privados. */
export async function publicStandingStatus(tx: Tx, scope: { seasonId: string; groupId: string }): Promise<PublicStandingStatus> {
  const season = await tx.seasons.findUniqueOrThrow({ where: { id: scope.seasonId }, select: { league_id: true, team_registration_closed_at: true } });
  const { active, withdrawn } = await groupPublicTable(tx, scope.groupId);
  const base = { leagueId: season.league_id, registrationClosed: !!season.team_registration_closed_at, publishedAt: active?.published_at?.toISOString() ?? null, matchday: null as number | null };
  if (active) {
    const context = (active.public_data as { context?: { matchday?: unknown } } | null)?.context;
    return { ...base, state: 'PUBLISHED', matchday: typeof context?.matchday === 'number' ? context.matchday : null };
  }
  if (withdrawn) return { ...base, state: 'WITHDRAWN' };
  if (!season.team_registration_closed_at) return { ...base, state: 'REGISTRATION_OPEN' };
  const teams = await validGroupTeams(tx, scope.seasonId, scope.groupId);
  return { ...base, state: teams.length ? 'PENDING' : 'NO_TEAMS' };
}
