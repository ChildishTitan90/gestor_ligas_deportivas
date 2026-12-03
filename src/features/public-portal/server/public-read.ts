import "server-only";
import { z } from "zod";
import { getPrisma } from "@/server/db/prisma";
import type { FootballPublication } from "../components/football-portal";

const event = z.strictObject({ id: z.uuid(), minute: z.number().int().nonnegative().nullable(), label: z.string().max(80), team: z.string().max(200), player: z.string().max(200).optional() });
const pitch = z.strictObject({ formation: z.string().max(40).nullable(), slots: z.array(z.strictObject({ x: z.number().min(0).max(100), y: z.number().min(0).max(100), name: z.string().max(200), jersey: z.number().int().nullable() })).max(11) });
const publicMatch = z.strictObject({ id: z.uuid(), category: z.string().max(200), round: z.string().max(120), home: z.string().max(200), away: z.string().max(200), date: z.string().datetime().nullable(), venue: z.string().max(200).nullable(), status: z.string().max(80), homeScore: z.number().int().nonnegative().nullable().optional(), awayScore: z.number().int().nonnegative().nullable().optional(), events: z.array(event).max(200).optional(), lineups: z.strictObject({ home: z.array(z.string().max(200)).max(25), away: z.array(z.string().max(200)).max(25) }).optional(), pitches: z.strictObject({ home: pitch, away: pitch }).optional() });
const snapshot = z.strictObject({ formatVersion: z.literal(1), source: z.strictObject({ reportId: z.uuid(), reportVersion: z.number().int(), resultVersion: z.number().int(), matchVersion: z.number().int() }), match: publicMatch });
const scheduleSnapshot = z.strictObject({ formatVersion: z.literal(1), source: z.strictObject({ matchVersion: z.number().int(), proposalId: z.uuid(), proposalVersion: z.number().int() }), policy: z.strictObject({ venue: z.boolean() }), match: publicMatch });
const standing = z.strictObject({ position:z.number().int(),team:z.string(),pj:z.number().int(),pg:z.number().int(),pe:z.number().int(),pp:z.number().int(),gf:z.number().int(),gc:z.number().int(),dg:z.number().int(),points:z.number() });
const standingSnapshot = z.strictObject({ formatVersion:z.literal(1),source:z.strictObject({standingVersionId:z.uuid()}),standings:z.array(standing).max(100) });

/** Consulta anónima limitada a copias publicadas; jamás consulta la cédula privada. */
export async function readPublicFootball(): Promise<{ kind: "empty" } | { kind: "published"; data: FootballPublication }> {
  const rows = await getPrisma().publications.findMany({ where: { type: { in: ["SCHEDULE", "RESULTS"] }, status: "PUBLISHED" }, orderBy: { published_at: "desc" }, take: 400,
    select: { id: true, type: true, league_id: true, season_id: true, published_at: true, public_data: true, leagues: { select: { name: true } }, seasons: { select: { name: true, sports: { select: { code: true } } } } } });
  const first = rows.find(row => row.seasons?.sports.code === "SOCCER" && (row.type === "RESULTS" ? snapshot : scheduleSnapshot).safeParse(row.public_data).success);
  if (!first) return { kind: "empty" };
  const selected = rows.filter(row => row.league_id === first.league_id && row.season_id === first.season_id);
  const unique = new Map<string, { match: z.infer<typeof publicMatch>; result: boolean }>();
  for (const row of selected) {
    const parsed = (row.type === "RESULTS" ? snapshot : scheduleSnapshot).safeParse(row.public_data);
    if (parsed.success && (!unique.has(parsed.data.match.id) || (row.type === "RESULTS" && !unique.get(parsed.data.match.id)?.result)))
      unique.set(parsed.data.match.id, { match: parsed.data.match, result: row.type === "RESULTS" });
  }
  const publishedTable = await getPrisma().publications.findFirst({ where: { league_id:first.league_id,season_id:first.season_id,type:"STANDINGS",status:"PUBLISHED",standing_versions:{status:"VALIDATED"} },orderBy:{published_at:"desc"},select:{public_data:true} });
  const parsedTable = publishedTable ? standingSnapshot.safeParse(publishedTable.public_data) : null;
  return { kind: "published", data: { competition: first.leagues.name, season: first.seasons!.name, version: first.id.slice(0, 8), updatedAt: first.published_at?.toISOString() ?? new Date(0).toISOString(), matches: [...unique.values()].map(item => item.match).sort((a,b) => (a.date ?? "").localeCompare(b.date ?? "")), standings: parsedTable?.success ? parsedTable.data.standings : [] } };
}
