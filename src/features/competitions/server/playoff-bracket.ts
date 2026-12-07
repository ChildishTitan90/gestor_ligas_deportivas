import "server-only";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import { createHash, randomInt, randomUUID } from "node:crypto";
import { getPrisma } from "@/server/db/prisma";
import { requireOperationalUser } from "@/server/auth/session";
import { assertPermission, lockAuthorization } from "@/server/auth/authorization";
import { proposePlayoffBracket } from "../playoff-qualification";
import { previewPlayoffQualifiersForActor, previewPlayoffQualifiersInTransaction } from "./playoff-qualifiers";
import { calculateStandingsInTransaction } from "@/features/standings/server/service";

const commandSchema = z.strictObject({ seasonId: z.uuid(), categoryId: z.uuid(), fingerprint: z.string().regex(/^[a-f0-9]{64}$/), groupOrder: z.array(z.uuid()).max(8), operationId: z.uuid(), reason: z.string().trim().min(8).max(500) });

export async function readConfirmedPlayoffBracket(seasonId: string, categoryId: string) {
  const actor = await requireOperationalUser();
  return readConfirmedPlayoffBracketForActor(actor.id, seasonId, categoryId);
}

export async function readConfirmedPlayoffBracketForActor(actorId: string, seasonId: string, categoryId: string) {
  z.uuid().parse(seasonId); z.uuid().parse(categoryId);
  return getPrisma().$transaction(async tx => {
    await assertPermission(tx, actorId, { module: "competitions", action: "READ", context: { seasonId } });
    const stages = await tx.competition_stages.findMany({ where: { season_id: seasonId, season_category_id: categoryId }, select: { id: true, format: true } });
    const stage = stages.find(item => item.format && typeof item.format === "object" && !Array.isArray(item.format) && item.format.kind === "PLAYOFF_8");
    if (!stage) return { confirmed: false as const };
    const all = await tx.brackets.findMany({ where: { stage_id: stage.id }, select: { id: true, number: true, team_a_id: true, team_b_id: true, winner_id:true, bracket_matches: { select: { id: true } } }, orderBy: { number: "asc" } });
    const entries = all.filter(entry=>entry.number<=4);
    if (entries.length !== 4 || entries.some((entry, i) => entry.number !== i + 1 || !entry.team_a_id || !entry.team_b_id)) throw Error("INVALID_SAVED_BRACKET");
    const ids = [...new Set(all.flatMap(entry => [entry.team_a_id, entry.team_b_id]).filter((id):id is string=>id!==null))];
    const teams = ids.length ? await tx.$queryRaw<{ id: string; name: string }[]>`
      SELECT st.id, t.name FROM sports_management.season_teams st
      JOIN sports_management.teams t ON t.id=st.team_id
      WHERE st.season_id=${seasonId}::uuid AND st.id IN (${Prisma.join(ids.map(id => Prisma.sql`${id}::uuid`))})` : [];
    const names = new Map(teams.map(team => [team.id, team.name]));
    if (ids.some(id => !names.has(id))) throw Error("PLAYOFF_NAMES_UNAVAILABLE");
    const penaltyCandidates=all.filter(entry=>entry.team_a_id && entry.team_b_id && !entry.winner_id && entry.bracket_matches.length>0).map(entry=>({bracketId:entry.id,number:entry.number,teams:[names.get(entry.team_a_id!)!,names.get(entry.team_b_id!)!]}));
    const laterRounds=all.filter(entry=>entry.number>=5 && entry.number<=8).map(entry=>({ bracketId:entry.id,number:entry.number,teamIds:[entry.team_a_id,entry.team_b_id],teams:[entry.team_a_id?names.get(entry.team_a_id)!:"Por definir",entry.team_b_id?names.get(entry.team_b_id)!:"Por definir"],created:entry.bracket_matches.length>0 }));
    const final=all.find(entry=>entry.number===7);
    const champion=final?.winner_id;
    if (champion && (!final?.team_a_id || !final.team_b_id || ![final.team_a_id,final.team_b_id].includes(champion))) throw Error("INVALID_SAVED_BRACKET");
    const runnerUp=champion ? (final!.team_a_id===champion ? final!.team_b_id : final!.team_a_id) : null;
    if((champion && !names.has(champion)) || (runnerUp && !names.has(runnerUp))) throw Error("PLAYOFF_NAMES_UNAVAILABLE");
    const third=all.find(entry=>entry.number===8);
    if (third?.winner_id && (!third.team_a_id || !third.team_b_id || ![third.team_a_id,third.team_b_id].includes(third.winner_id))) throw Error("INVALID_SAVED_BRACKET");
    return { confirmed: true as const, champion: champion ? names.get(champion)! : null, runnerUp: runnerUp ? names.get(runnerUp)! : null, thirdPlace: third?.winner_id ? names.get(third.winner_id) ?? null : null, created: entries.every(entry => entry.bracket_matches.length > 0), penaltyCandidates, laterRounds, rounds: entries.map(entry => ({ bracketId: entry.id, number: entry.number, teamIds: [entry.team_a_id!,entry.team_b_id!], teams: [names.get(entry.team_a_id!)!, names.get(entry.team_b_id!)!] })) };
  }, { isolationLevel: "RepeatableRead" });
}

export async function previewPlayoffBracket(seasonId: string, categoryId: string) {
  const actor = await requireOperationalUser();
  const qualifiers = await previewPlayoffQualifiersForActor(actor.id, seasonId, categoryId);
  const ids = [...new Set(qualifiers.qualified.map(item => item.groupId))];
  const groups = ids.map(id => ({ id, teams: qualifiers.qualified.filter(item => item.groupId === id).map(item => ({ teamId: item.teamId, rank: item.rank, unresolved: null })) }));
  const order = [...ids];
  if (order.length > 2) for (let i = order.length - 1; i > 0; i--) { const j = randomInt(i + 1); [order[i], order[j]] = [order[j], order[i]]; }
  const bracket = proposePlayoffBracket(groups, order);
  if (!bracket.ok) throw Error(bracket.code);
  const names = await getPrisma().$transaction(async tx => {
    await assertPermission(tx, actor.id, { module: "competitions", action: "READ", context: { seasonId } });
    return tx.season_teams.findMany({ where: { season_id: seasonId, id: { in: qualifiers.qualified.map(item => item.teamId) } }, select: { id: true, teams: { select: { name: true } } } });
  });
  if (names.length !== 8) throw Error("PLAYOFF_NAMES_UNAVAILABLE");
  const byId = Object.fromEntries(names.map(item => [item.id, item.teams.name]));
  return { fingerprint: qualifiers.fingerprint, standingsValidated: qualifiers.standingsValidated, groupOrder: order, operationId: randomUUID(), rounds: bracket.rounds.quarterfinals.map(match => ({ number: match.number, teams: match.teams.map(id => byId[id]) })) };
}

export async function validatePlayoffStandings(input: unknown) {
  const actor=await requireOperationalUser();
  return validatePlayoffStandingsForActor(actor.id,input);
}
export async function validatePlayoffStandingsForActor(actorId:string,input: unknown) {
  const command=z.strictObject({seasonId:z.uuid(),categoryId:z.uuid(),fingerprint:z.string().regex(/^[a-f0-9]{64}$/),reason:z.string().trim().min(8).max(500)}).parse(input);
  return getPrisma().$transaction(async tx=>{
    await lockAuthorization(tx);
    await assertPermission(tx,actorId,{module:'competitions',action:'APPROVE',context:{seasonId:command.seasonId}});
    await tx.$queryRaw`SELECT id FROM sports_management.seasons WHERE id=${command.seasonId}::uuid FOR UPDATE`;
    const season=await tx.seasons.findUniqueOrThrow({where:{id:command.seasonId},select:{status:true}});
    if(season.status==='CLOSED') throw Error('SEASON_CLOSED');
    const current=await previewPlayoffQualifiersInTransaction(tx,actorId,command.seasonId,command.categoryId);
    if(current.fingerprint!==command.fingerprint) throw Error('PLAYOFF_STANDINGS_CHANGED');
    const validated=[];
    for(const standing of current.standingVersions) {
      const result=await calculateStandingsInTransaction(tx,actorId,{groupId:standing.groupId,matchdayId:standing.matchdayId});
      if(result.data.rows.some(row=>row.rank===null)) throw Error('UNRESOLVED_STANDINGS');
      const previous=await tx.standing_versions.findUniqueOrThrow({where:{id:result.id},select:{status:true}});
      if(previous.status!=='VALIDATED') {
        await tx.standing_versions.update({where:{id:result.id},data:{status:'VALIDATED',validated_by:actorId},select:{id:true}});
        await tx.audit_logs.create({data:{user_id:actorId,action:'STANDINGS_VALIDATED',table_name:'standing_versions',entity_id:result.id,reason:command.reason,new_data:{seasonId:command.seasonId,categoryId:command.categoryId,groupId:standing.groupId,version:result.version,fingerprint:current.fingerprint}}});
      }
      validated.push({groupId:standing.groupId,id:result.id,version:result.version});
    }
    return {validated};
  },{isolationLevel:'Serializable',timeout:30000});
}

/** No se confía en equipos ni cruces enviados por el navegador. */
export async function confirmPlayoffBracket(input: unknown) {
  const actor = await requireOperationalUser();
  return confirmPlayoffBracketForActor(actor.id, input);
}

/** Actor interno validado por sesión; la escritura se hace en una sola transacción. */
export async function confirmPlayoffBracketForActor(actorId: string, input: unknown) {
  const command = commandSchema.parse(input);
  const requestHash = createHash("sha256").update(JSON.stringify({ actorId, ...command })).digest("hex");
  return getPrisma().$transaction(async tx => {
    await lockAuthorization(tx);
    await assertPermission(tx, actorId, { module: "competitions", action: "APPROVE", context: { seasonId: command.seasonId } });
    await tx.$queryRaw`SELECT id FROM sports_management.seasons WHERE id=${command.seasonId}::uuid FOR UPDATE`;
    const season = await tx.seasons.findUniqueOrThrow({ where: { id: command.seasonId }, select: { status: true } });
    if (season.status === "CLOSED") throw Error("SEASON_CLOSED");
    await tx.$queryRaw`SELECT id FROM sports_management.season_categories WHERE id=${command.categoryId}::uuid AND season_id=${command.seasonId}::uuid FOR UPDATE`;
    const qualifiers = await previewPlayoffQualifiersInTransaction(tx, actorId, command.seasonId, command.categoryId);
    if (qualifiers.fingerprint !== command.fingerprint) throw Error("PLAYOFF_STANDINGS_CHANGED");
    if (!qualifiers.standingsValidated) throw Error("PLAYOFF_STANDINGS_NOT_VALIDATED");
    const groupIds = [...new Set(qualifiers.qualified.map(item => item.groupId))];
    const groups = groupIds.map(id => ({ id, teams: qualifiers.qualified.filter(item => item.groupId === id).map(item => ({ teamId: item.teamId, rank: item.rank, unresolved: null })) }));
    const proposal = proposePlayoffBracket(groups, command.groupOrder);
    if (!proposal.ok) throw Error(proposal.code);
    const category = await tx.season_categories.findFirstOrThrow({ where: { id: command.categoryId, season_id: command.seasonId }, select: { competition_rule_id: true } });
    const previous = await tx.competition_stages.findMany({ where: { season_category_id: command.categoryId }, select: { id: true, sort_order: true, format: true } });
    const existing = previous.find(stage => typeof stage.format === "object" && stage.format !== null && !Array.isArray(stage.format) && stage.format.kind === "PLAYOFF_8");
    if (existing) {
      const saved = existing.format as { operationId?: string; requestHash?: string };
      if (saved.operationId === command.operationId && saved.requestHash === requestHash) return { id: existing.id, reused: true };
      throw Error("PLAYOFF_ALREADY_CONFIRMED");
    }
    await tx.$executeRaw`SELECT set_config('app.user_id',${actorId},true),set_config('app.reason',${command.reason},true)`;
    const stage = await tx.competition_stages.create({ data: { season_id: command.seasonId, season_category_id: command.categoryId, competition_rule_id: category.competition_rule_id, name: "Liguilla", sort_order: Math.max(0, ...previous.map(s => s.sort_order)) + 1, format: { kind: "PLAYOFF_8", thirdPlace: true, operationId: command.operationId, requestHash, fingerprint: command.fingerprint, standingVersions: qualifiers.standingVersions, groupOrder: command.groupOrder, confirmedBy: actorId, qualifiers: qualifiers.qualified } }, select: { id: true } });
    const final = await tx.brackets.create({ data: { stage_id: stage.id, season_id: command.seasonId, number: 7 }, select: { id: true } });
    await tx.brackets.create({ data: { stage_id: stage.id, season_id: command.seasonId, number: 8 } });
    const semis = [];
    for (let i = 0; i < 2; i++) semis.push(await tx.brackets.create({ data: { stage_id: stage.id, season_id: command.seasonId, number: 5 + i, next_bracket_id: final.id, next_slot: i + 1 }, select: { id: true } }));
    for (const match of proposal.rounds.quarterfinals) await tx.brackets.create({ data: { stage_id: stage.id, season_id: command.seasonId, number: match.number, team_a_id: match.teams[0], team_b_id: match.teams[1], next_bracket_id: semis[match.winnerTo - 1].id, next_slot: (match.number - 1) % 2 + 1 } });
    await tx.audit_logs.create({ data: { id: command.operationId, user_id: actorId, action: "PLAYOFF_BRACKET_CONFIRMED", table_name: "competition_stages", entity_id: stage.id, reason: command.reason,
      new_data: { seasonId: command.seasonId, categoryId: command.categoryId, fingerprint: command.fingerprint, standingVersions: qualifiers.standingVersions, groupOrder: command.groupOrder, requestHash } } });
    return { id: stage.id, reused: false };
  }, { isolationLevel: "Serializable", timeout: 30000 });
}
