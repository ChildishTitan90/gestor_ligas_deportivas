import "server-only";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { getPrisma } from "@/server/db/prisma";
import type { FootballPublication } from "../components/football-portal";
import { publicationSourceMatches } from "./publication-versions";
import { uniformKitSchema } from "@/features/clubs/uniform-kits";

const event = z.strictObject({ id: z.uuid(), minute: z.number().int().nonnegative().nullable(), second: z.number().int().min(0).max(59).optional(), code: z.enum(["GOAL", "OWN_GOAL", "ASSIST", "CAUTION", "SENDING_OFF", "SUBSTITUTION", "INJURY"]).optional(), label: z.string().max(80), team: z.string().max(200), player: z.string().max(200).optional() });
const pitch = z.strictObject({ formation: z.string().max(40).nullable(), kit: uniformKitSchema.nullable().optional(), keeperKit: uniformKitSchema.nullable().optional(), slots: z.array(z.strictObject({ x: z.number().min(0).max(100), y: z.number().min(0).max(100), name: z.string().max(200), jersey: z.number().int().nullable(), goalkeeper: z.boolean().optional() })).max(11) });
const publicMatch = z.strictObject({ id: z.uuid(), category: z.string().max(200), round: z.string().max(120), home: z.string().max(200), away: z.string().max(200), date: z.string().datetime().nullable(), venue: z.string().max(200).nullable(), status: z.string().max(80), updatedAt: z.string().datetime().optional(), homeScore: z.number().int().nonnegative().nullable().optional(), awayScore: z.number().int().nonnegative().nullable().optional(), events: z.array(event).max(200).optional(), lineups: z.strictObject({ home: z.array(z.string().max(200)).max(25), away: z.array(z.string().max(200)).max(25) }).optional(), pitches: z.strictObject({ home: pitch, away: pitch }).optional() });
const snapshot = z.strictObject({ formatVersion: z.literal(1), source: z.strictObject({ reportId: z.uuid(), reportVersion: z.number().int(), resultVersion: z.number().int(), matchVersion: z.number().int() }), match: publicMatch });
const scheduleSnapshot = z.strictObject({ formatVersion: z.literal(1), source: z.strictObject({ matchVersion: z.number().int(), proposalId: z.uuid(), proposalVersion: z.number().int(), liveReportId: z.uuid().optional(), liveReportVersion: z.number().int().optional() }), policy: z.strictObject({ venue: z.boolean(), liveEvents: z.boolean().optional() }), match: publicMatch });
const standing = z.strictObject({ position:z.number().int().nullable(),team:z.string(),pj:z.number().int(),pg:z.number().int(),pe:z.number().int(),pp:z.number().int(),gf:z.number().int(),gc:z.number().int(),dg:z.number().int(),points:z.number() });
const standingSnapshot = z.strictObject({ formatVersion:z.literal(1),automatic:z.boolean().optional(),source:z.strictObject({standingVersionId:z.uuid()}),preliminary:z.boolean().optional(),context:z.strictObject({groupId:z.uuid(),category:z.string(),group:z.string(),matchday:z.number().int()}).optional(),standings:z.array(standing).max(100) });

/** Consulta anónima limitada a copias publicadas; jamás consulta la cédula privada. */
export async function listPublicFootballLeagues(): Promise<{ id: string; name: string }[]> {
  const rows = await getPrisma().publications.findMany({
    where: { type: { in: ["SCHEDULE", "RESULTS", "STANDINGS"] }, status: "PUBLISHED", seasons: { sports: { code: "SOCCER" } } },
    select: { league_id: true, leagues: { select: { name: true } } },
    distinct: ["league_id"],
    orderBy: { published_at: "desc" },
  });
  return rows.map(row => ({ id: row.league_id, name: row.leagues.name }))
    .sort((a, b) => a.name.localeCompare(b.name, "es"));
}

export async function readPublicFootball(leagueId?: string): Promise<{ kind: "empty" } | { kind: "published"; data: FootballPublication }> {
  return readPublicFootballFrom(getPrisma(), leagueId);
}

/** Inyectar el cliente permite probar que la base aplica el ámbito antes de paginar. */
export async function readPublicFootballFrom(db: Pick<Prisma.TransactionClient, "publications">, leagueId?: string): Promise<{ kind: "empty" } | { kind: "published"; data: FootballPublication }> {
  const rows = await db.publications.findMany({ where: { type: { in: ["SCHEDULE", "RESULTS", "STANDINGS"] }, status: "PUBLISHED", seasons: { sports: { code: "SOCCER" } }, ...(leagueId ? { league_id: leagueId } : {}) }, orderBy: { published_at: "desc" }, take: 400,
    select: { id: true, type: true, league_id: true, season_id: true, match_id: true, source_ref: true, published_at: true, public_data: true, standing_version_id:true,standing_versions:{select:{status:true}},leagues: { select: { name: true } }, seasons: { select: { name: true, sports: { select: { code: true } } } } } });
  const validMatch = (row: typeof rows[number]) => {
    const parsed = (row.type === "RESULTS" ? snapshot : scheduleSnapshot).safeParse(row.public_data);
    return parsed.success && row.match_id === parsed.data.match.id &&
      publicationSourceMatches(row.source_ref, row.public_data, parsed.data) ? parsed.data.match : null;
  };
  const validTable=(row:typeof rows[number])=>{
    if(row.type!=="STANDINGS")return false;
    const parsed=standingSnapshot.safeParse(row.public_data);
    return parsed.success&&(row.standing_versions?.status==='VALIDATED'||row.standing_versions?.status==='CALCULATED'&&(parsed.data.preliminary===true||parsed.data.automatic===true))&&row.standing_version_id===parsed.data.source.standingVersionId&&publicationSourceMatches(row.source_ref,row.public_data,parsed.data);
  };
  const first = rows.find(row => validMatch(row)||validTable(row));
  if (!first) return { kind: "empty" };
  const selected = rows.filter(row => row.league_id === first.league_id && row.season_id === first.season_id);
  const unique = new Map<string, { match: z.infer<typeof publicMatch>; result: boolean }>();
  for (const row of selected) {
    const match = validMatch(row);
    if (match && (!unique.has(match.id) || (row.type === "RESULTS" && !unique.get(match.id)?.result)))
      unique.set(match.id, { match, result: row.type === "RESULTS" });
  }
  const publishedTable = await db.publications.findFirst({ where: { league_id:first.league_id,season_id:first.season_id,type:"STANDINGS",status:"PUBLISHED",OR:[{standing_versions:{status:"VALIDATED"}},{standing_versions:{status:"CALCULATED"},public_data:{path:['preliminary'],equals:true}},{standing_versions:{status:"CALCULATED"},public_data:{path:['automatic'],equals:true}}] },orderBy:{published_at:"desc"},select:{public_data:true,source_ref:true,standing_version_id:true} });
  const parsedTable = publishedTable ? standingSnapshot.safeParse(publishedTable.public_data) : null;
  const standings = parsedTable?.success && publishedTable?.standing_version_id === parsedTable.data.source.standingVersionId &&
    publicationSourceMatches(publishedTable.source_ref, publishedTable.public_data, parsedTable.data) ? parsedTable.data.standings : [];
  const tableContext=parsedTable?.success?parsedTable.data.context:undefined;
  return { kind: "published", data: { competition: first.leagues.name, season: first.seasons!.name, version: first.id.slice(0, 8), updatedAt: first.published_at?.toISOString() ?? new Date(0).toISOString(), matches: [...unique.values()].map(item => item.match).sort((a,b) => (a.date ?? "").localeCompare(b.date ?? "")), standings, standingsPreliminary:parsedTable?.success&&parsedTable.data.preliminary===true, ...(tableContext?{standingsLabel:`${tableContext.category} · ${tableContext.group} · Jornada ${tableContext.matchday}`}:{}) } };
}
