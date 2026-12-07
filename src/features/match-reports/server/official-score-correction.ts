import "server-only";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { getPrisma } from "@/server/db/prisma";
import { assertPermission, AuthorizationError, lockAuthorization } from "@/server/auth/authorization";
import { recalculateAfterOfficialCorrectionInTransaction } from "@/features/standings/server/service";
import { syncPublishedMatchInTransaction } from "@/features/public-portal/server/match-publications";

const schema = z.strictObject({ matchId:z.uuid(), operationId:z.uuid(), expectedResultVersion:z.number().int().positive(), homeScore:z.number().int().min(0).max(99), awayScore:z.number().int().min(0).max(99), reason:z.string().trim().min(10).max(1000) });

/** Corrección administrativa de marcador; la cédula y sus incidencias quedan históricas. */
export async function correctOfficialScore(actorId:string, raw:unknown) {
  const input=schema.parse(raw);
  return getPrisma().$transaction(tx=>correctOfficialScoreInTransaction(tx,actorId,input),{isolationLevel:Prisma.TransactionIsolationLevel.Serializable,timeout:30000});
}

/** Permite verificar el efecto completo dentro de una transacción que el llamador puede revertir. */
export async function correctOfficialScoreInTransaction(tx:Prisma.TransactionClient, actorId:string, raw:unknown) {
    const input=schema.parse(raw);
    await lockAuthorization(tx);
    const match=await tx.matches.findUnique({where:{id:input.matchId},select:{id:true,season_id:true,group_id:true,matchday_id:true,stage_id:true,deleted_at:true,status_id:true}});
    if (!match) throw Error('CORRECTION_CONTEXT_INVALID');
    const season=await tx.seasons.findUniqueOrThrow({where:{id:match.season_id},select:{league_id:true,status:true}});
    const status=await tx.match_statuses.findUniqueOrThrow({where:{id:match.status_id},select:{code:true}});
    if (match.deleted_at || season.status==='CLOSED' || status.code!=='FINISHED' || match.stage_id) throw Error('CORRECTION_CONTEXT_INVALID');
    const grants=await assertPermission(tx,actorId,{module:'competitions',action:'READ',context:{leagueId:season.league_id,seasonId:match.season_id}});
    const secretary=await tx.roles.findFirst({where:{id:{in:grants.map(g=>g.roleId)},code:'SECRETARY'},select:{id:true}});
    if (!secretary) throw new AuthorizationError();
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${match.id}))::text`;
    const report=await tx.match_reports.findUnique({where:{match_id:match.id},select:{id:true,status:true,confirmed_at:true}});
    const result=await tx.match_results.findUnique({where:{match_id:match.id},select:{id:true,version:true,home_score:true,away_score:true,source:true}});
    if (!report || report.status!=='CONFIRMED' || !report.confirmed_at || !result || result.source!=='MATCH_REPORT') throw Error('CORRECTION_SOURCE_INVALID');
    const previous=await tx.match_report_corrections.findUnique({where:{id:input.operationId},select:{id:true,authorized_by:true,new_values:true}});
    if (previous) {
      const stored=previous.new_values as {homeScore?:number;awayScore?:number;reason?:string};
      if (previous.authorized_by!==actorId || stored.homeScore!==input.homeScore || stored.awayScore!==input.awayScore || stored.reason!==input.reason) throw Error('OPERATION_KEY_REUSED');
      return {correctionId:previous.id,replayed:true};
    }
    if (result.version!==input.expectedResultVersion) throw Error('STALE_RESULT');
    if (result.home_score===input.homeScore && result.away_score===input.awayScore) throw Error('SCORE_UNCHANGED');
    await tx.$queryRaw`SELECT set_config('app.user_id',${actorId},true),set_config('app.reason',${input.reason},true),set_config('app.correlation_id',${input.operationId},true)`;
    await tx.match_results.update({where:{id:result.id},data:{home_score:input.homeScore,away_score:input.awayScore,version:{increment:1},validated_by:actorId,reason:input.reason},select:{id:true}});
    await tx.match_report_corrections.create({data:{id:input.operationId,match_report_id:report.id,previous_version:result.version,previous_values:{homeScore:result.home_score,awayScore:result.away_score,resultVersion:result.version},new_values:{homeScore:input.homeScore,awayScore:input.awayScore,resultVersion:result.version+1,reason:input.reason},authorized_by:actorId,reason:input.reason}});
    await recalculateAfterOfficialCorrectionInTransaction(tx,actorId,match.group_id,match.matchday_id);
    await syncPublishedMatchInTransaction(tx,match.id,actorId);
    return {correctionId:input.operationId,replayed:false};
}
