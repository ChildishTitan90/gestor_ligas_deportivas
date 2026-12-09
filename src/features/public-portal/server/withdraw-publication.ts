import "server-only";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { getPrisma } from "@/server/db/prisma";
import { isTransactionConflict } from "@/server/db/transaction-conflict";
import { assertPortalAuthority, portalGrants } from "./portal-access";
import { groupStandingPublications, lockGroupStandings } from "@/features/standings/server/public-table";

export class PublicationWithdrawalError extends Error {
  constructor(readonly code: string) { super(code); }
}

const request = z.object({
  publicationId: z.uuid(),
  reason: z.string().trim().min(10).max(1000),
});

export async function withdrawPublication(actorId: string, input: { publicationId: string; reason: string }) {
  const parsed = request.safeParse(input);
  if (!parsed.success) throw new PublicationWithdrawalError("INVALID_WITHDRAWAL");
  // Una actualización automática simultánea puede provocar conflicto serializable:
  // el reintento repite la misma retirada y es idempotente.
  for (let attempt = 0; ; attempt++) {
    try { return await withdrawOnce(actorId, parsed.data); }
    catch (error) { if (attempt >= 3 || !isTransactionConflict(error)) throw error; }
  }
}

function withdrawOnce(actorId: string, data: z.infer<typeof request>) {
  const parsed = { data };
  return getPrisma().$transaction(async tx => {
    const row = await tx.publications.findUnique({ where: { id: parsed.data.publicationId }, select: {
      id: true, league_id: true, season_id: true, match_id: true, type: true, status: true, public_data: true, standing_versions: {select:{group_id:true}},
    } });
    if (!row || !["SCHEDULE", "RESULTS", "STANDINGS"].includes(row.type)) throw new PublicationWithdrawalError("PUBLICATION_NOT_FOUND");
    await assertPortalAuthority(tx, actorId, "PUBLISH", {
      leagueId: row.league_id, ...(row.season_id ? { seasonId: row.season_id } : {}),
      ...(row.match_id ? { matchId: row.match_id } : {}),
    });
    // El mismo candado que usan las sincronizaciones evita retirar y republicar a la vez.
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${row.match_id ?? row.id}))::text`;
    // Las tablas iniciales no tienen versión calculada: su grupo está en el contexto público.
    const context = (row.public_data as { context?: { groupId?: unknown } } | null)?.context;
    const groupId = row.type === "STANDINGS" ? row.standing_versions?.group_id ?? (typeof context?.groupId === "string" ? context.groupId : null) : null;
    if (groupId) {
      await lockGroupStandings(tx, groupId);
      // La tabla es una sola por grupo: retirar cualquier versión, aunque una
      // actualización automática ya la haya sustituido, oculta la vigente.
      await tx.$queryRaw`SELECT set_config('app.user_id', ${actorId}, true), set_config('app.reason', ${parsed.data.reason}, true)`;
      const changed = await tx.publications.updateMany({ where: { ...groupStandingPublications(groupId), league_id: row.league_id, status: "PUBLISHED" },
        data: { status: "WITHDRAWN", withdrawn_by: actorId, withdrawn_at: new Date(), withdrawal_reason: parsed.data.reason } });
      const current = await tx.publications.findUniqueOrThrow({ where: { id: row.id }, select: { status: true } });
      if (changed.count === 0 && current.status !== "WITHDRAWN") throw new PublicationWithdrawalError("PUBLICATION_STATE_CHANGED");
      return row.id;
    }
    const current = await tx.publications.findUniqueOrThrow({ where: { id: row.id }, select: { status: true } });
    if (current.status === "WITHDRAWN") return row.id;
    if (current.status !== "PUBLISHED") throw new PublicationWithdrawalError("PUBLICATION_STATE_CHANGED");
    await tx.$queryRaw`SELECT set_config('app.user_id', ${actorId}, true), set_config('app.reason', ${parsed.data.reason}, true)`;
    const changed = await tx.publications.updateMany({ where: { id: row.id, status: "PUBLISHED" }, data: {
      status: "WITHDRAWN", withdrawn_by: actorId, withdrawn_at: new Date(), withdrawal_reason: parsed.data.reason,
    } });
    if (changed.count !== 1) throw new PublicationWithdrawalError("PUBLICATION_STATE_CHANGED");
    return row.id;
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
}

export async function listWithdrawablePublicationsForActor(actorId: string) {
  const grants = await getPrisma().$transaction(tx => portalGrants(tx, actorId, ["PUBLISH"]));
  if (!grants.length) return [];
  const global = grants.some(grant => !grant.leagueId && !grant.contextOnly);
  const leagueIds = [...new Set(grants.flatMap(grant => grant.leagueId ? [grant.leagueId] : []))];
  const rows = await getPrisma().publications.findMany({ where: {
    status: "PUBLISHED", type: { in: ["SCHEDULE", "RESULTS", "STANDINGS"] },
    ...(global ? {} : { league_id: { in: leagueIds } }),
  }, orderBy: { published_at: "desc" }, take: 100, select: {
    id: true, type: true, public_data: true, published_at: true,
    leagues: { select: { name: true } }, seasons: { select: { name: true } },
  } });
  return rows.map(row => {
    const data = row.public_data as { match?: { home?: string; away?: string }; context?: { category?: string; group?: string } };
    return { id: row.id, type: row.type, league: row.leagues.name, season: row.seasons?.name ?? "Temporada",
      label: data.match?.home && data.match?.away ? `${data.match.home} vs. ${data.match.away}` : data.context?.category && data.context.group ? `Tabla de posiciones · ${data.context.category} · ${data.context.group}` : "Tabla de posiciones",
      publishedAt: row.published_at?.toISOString() ?? "",
    };
  });
}

export async function listPublicationHistoryForActor(actorId: string) {
  const grants = await getPrisma().$transaction(tx => portalGrants(tx, actorId));
  if (!grants.length) return [];
  const global = grants.some(grant => !grant.leagueId && !grant.contextOnly);
  const leagueIds = [...new Set(grants.flatMap(grant => grant.leagueId ? [grant.leagueId] : []))];
  const rows = await getPrisma().publications.findMany({ where: {
    type: { in: ["SCHEDULE", "RESULTS", "STANDINGS"] },
    ...(global ? {} : { league_id: { in: leagueIds } }),
  }, orderBy: { created_at: "desc" }, take: 60, select: {
    id: true, type: true, status: true, public_data: true, source_ref: true,
    previous_publication_id: true, created_at: true, withdrawn_at: true, withdrawal_reason: true,
    leagues: { select: { name: true } },
    users_publications_withdrawn_byTousers: { select: { username: true } },
  } });
  return rows.map(row => {
    const data = row.public_data as { match?: { home?: string; away?: string }; source?: Record<string, unknown>; context?: { category?: string; group?: string } };
    const source = (row.source_ref ?? data.source) as Record<string, unknown> | null;
    const version = source?.resultVersion ?? source?.proposalVersion ?? source?.standingVersionId ?? (source?.registrationClosedAt ? "cierre de inscripciones" : null);
    return { id: row.id, type: row.type, status: row.status, league: row.leagues.name,
      label: data.match?.home && data.match?.away ? `${data.match.home} vs. ${data.match.away}` : data.context?.category && data.context.group ? `Tabla de posiciones · ${data.context.category} · ${data.context.group}` : "Tabla de posiciones",
      source: version === null ? "Sin referencia de origen" : `Fuente oficial: ${String(version)}`,
      previousId: row.previous_publication_id, createdAt: row.created_at.toISOString(),
      withdrawnAt: row.withdrawn_at?.toISOString() ?? null, withdrawalReason: row.withdrawal_reason,
      withdrawnBy: row.users_publications_withdrawn_byTousers?.username ?? null,
    };
  });
}
