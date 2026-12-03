import "server-only";
import type { Prisma } from "@prisma/client";
import { assertPermission } from "@/server/auth/authorization";
import { authorizePaymentCharge } from "./payment-access";
import { BillingError } from "./access";
/** El llamador autoriza el cargo. La misma intención conserva consulta/reintento. */
export async function assertTransferSlot(tx:Prisma.TransactionClient,actorId:string,chargeId:string,operationId:string){
  const pending=await tx.payment_submissions.findFirst({where:{charge_id:chargeId,status:"PENDING"},select:{id:true,submitted_by:true}});
  if(pending&&(pending.id!==operationId||pending.submitted_by!==actorId))throw new BillingError("TRANSFER_PENDING");
}
export async function authorizeSubmissionCharge(tx:Prisma.TransactionClient,actorId:string,chargeId:string,action:"CREATE"|"READ"|"APPROVE") {
  const charge=await authorizePaymentCharge(tx,actorId,chargeId,"READ");
  const team=charge.season_team_id?await tx.season_teams.findUniqueOrThrow({where:{id:charge.season_team_id},select:{team_id:true,club_id:true}}):null;
  await assertPermission(tx,actorId,{module:"payment-submissions",action,context:{seasonId:charge.season_id,clubId:charge.club_id??team!.club_id,...(team?{teamId:team.team_id}:{})}});
  return charge;
}
