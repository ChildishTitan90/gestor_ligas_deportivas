import "server-only";
import type { Prisma } from "@prisma/client";
import { z } from "zod";
import { playoffRulesSchema, playoffTieMode } from "../playoff-qualification";

/** Solo el partido único o la vuelta pueden iniciar prórroga, y solo ante empate global. */
export async function playoffExtraTimeRequirement(tx: Prisma.TransactionClient, matchId: string, score: { home: number | null; away: number | null }) {
  const link = await tx.bracket_matches.findUnique({ where: { match_id: matchId }, select: {
    leg_number: true, brackets: { select: { number: true, team_a_id: true, team_b_id: true,
      competition_stages: { select: { format: true, competition_rule_id: true } },
      bracket_matches: { select: { leg_number: true, matches: { select: { home_team_id: true, away_team_id: true, match_results: { select: { home_score: true, away_score: true } } } } } },
    } },
  } });
  if (!link || !link.brackets.team_a_id || !link.brackets.team_b_id) return false;
  const stage = z.object({ kind: z.literal("PLAYOFF_8"), thirdPlace: z.literal(true) }).safeParse(link.brackets.competition_stages.format);
  if (!stage.success) return false;
  const rule = await tx.competition_rule_parameters.findFirst({ where: { competition_rule_id: link.brackets.competition_stages.competition_rule_id, parameter_key: "calendar", requires_validation: false, validated_by: { not: null } }, select: { parameter_value: true } });
  const parsed = z.object({ playoff: playoffRulesSchema.extend({ regularDeadline: z.iso.date(), dates: z.array(z.iso.date()) }) }).safeParse(rule?.parameter_value);
  if (!parsed.success) throw Error("PLAYOFF_RULE_REQUIRED");
  const round = link.brackets.number <= 4 ? "QUARTERFINAL" : link.brackets.number <= 6 ? "SEMIFINAL" : "FINAL";
  if (playoffTieMode(round, parsed.data.playoff.preliminaryTiebreaker, true) !== "EXTRA_TIME_PENALTIES") return false;
  const format = link.brackets.number === 8 ? "SINGLE" : round === "QUARTERFINAL" ? parsed.data.playoff.format.quarterfinals : round === "SEMIFINAL" ? parsed.data.playoff.format.semifinals : parsed.data.playoff.format.final;
  if (link.leg_number !== (format === "SINGLE" ? 1 : 2) || score.home === null || score.away === null) return false;
  const current = link.brackets.bracket_matches.find(item => item.leg_number === link.leg_number)?.matches;
  if (!current) return false;
  let first = current.home_team_id === link.brackets.team_a_id ? score.home : score.away;
  let second = current.home_team_id === link.brackets.team_b_id ? score.home : score.away;
  if (format === "HOME_AND_AWAY") {
    const previous = link.brackets.bracket_matches.find(item => item.leg_number === 1)?.matches;
    if (!previous?.match_results) return false;
    first += previous.home_team_id === link.brackets.team_a_id ? previous.match_results.home_score : previous.match_results.away_score;
    second += previous.home_team_id === link.brackets.team_b_id ? previous.match_results.home_score : previous.match_results.away_score;
  }
  return first === second;
}
