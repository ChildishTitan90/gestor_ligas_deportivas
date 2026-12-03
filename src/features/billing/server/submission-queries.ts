import "server-only";
import { z } from "zod";
import { getPrisma } from "@/server/db/prisma";
import { requireOperationalUser } from "@/server/auth/session";
import { assertPermission,AuthorizationError,getActorPermissionGrants,lockAuthorization } from "@/server/auth/authorization";
import { authorizeSubmissionCharge } from "./submission-access";
import { readSubmissionFile } from "./payment-receipts";
import { bankAccountSchema,type BankDto,type SubmissionDto } from "../submission-schemas";
import { BillingError,billingCatalog } from "./access";
import type { Prisma } from "@prisma/client";

async function allowed(tx:Prisma.TransactionClient,actorId:string,chargeId:string,action:"READ"|"CREATE"|"APPROVE"){
  try{await authorizeSubmissionCharge(tx,actorId,chargeId,action);return true;}catch(error){if(error instanceof AuthorizationError)return false;throw error;}
}
export async function chargeSubmissions(tx:Prisma.TransactionClient,actorId:string,chargeId:string){
  const charge=await tx.charges.findUniqueOrThrow({where:{id:chargeId},select:{seasons:{select:{league_id:true}}}});
  const canSubmit=await allowed(tx,actorId,chargeId,"CREATE"),canRead=await allowed(tx,actorId,chargeId,"READ"),canReview=await allowed(tx,actorId,chargeId,"APPROVE");
  const bank=canRead?await tx.billing_bank_accounts.findUnique({where:{league_id:charge.seasons.league_id}}):null;
  const demoBank:BankDto|null=canRead&&process.env.BILLING_DEMO_ENABLED==="true"?{leagueId:charge.seasons.league_id,bank:"Banco de demostración",beneficiary:"Liga Municipal · Cuenta ficticia",clabe:"000000000000000000",revision:0,demo:true}:null;
  return {actorId,canSubmit,canReview,bank:bank?{leagueId:bank.league_id,bank:bank.bank,beneficiary:bank.beneficiary,clabe:bank.clabe,revision:bank.revision}:demoBank,
    submissions:canRead?await submissionRows(tx,{charge_id:chargeId},canReview,actorId):[]};
}
async function submissionRows(tx:Prisma.TransactionClient,where:Prisma.payment_submissionsWhereInput,canReview:boolean,actorId:string):Promise<SubmissionDto[]>{
  const rows=await tx.payment_submissions.findMany({where,orderBy:[{created_at:"desc"},{id:"asc"}],select:{id:true,charge_id:true,amount:true,paid_on:true,external_reference:true,reason:true,status:true,created_at:true,submitted_by:true,review_reason:true,payment_id:true,
    submitter:{select:{username:true}},reviewer:{select:{username:true}},charges:{select:{seasons:{select:{name:true}},clubs:{select:{name:true}},season_teams:{select:{teams:{select:{name:true}}}}}}}});
  return rows.map(row=>({id:row.id,chargeId:row.charge_id,recipient:row.charges.clubs?.name??row.charges.season_teams!.teams.name,season:row.charges.seasons.name,amount:row.amount.toFixed(2),paidOn:row.paid_on.toISOString().slice(0,10),reference:row.external_reference,reason:row.reason,status:row.status,submittedAt:row.created_at.toISOString(),submitter:"@"+row.submitter.username,reviewer:row.reviewer?"@"+row.reviewer.username:null,reviewReason:row.review_reason,paymentId:row.payment_id,canReview:canReview&&row.submitted_by!==actorId&&row.status==="PENDING"}));
}
export async function canReadPaymentInbox(){
  const actor=await requireOperationalUser();
  return getPrisma().$transaction(async tx=>(await inboxApprovalGrants(tx,actor.id)).length>0);
}
/** Una concesión contextual necesita liga o club también al anunciar la bandeja. */
async function inboxApprovalGrants(tx:Prisma.TransactionClient,actorId:string){
  return (await getActorPermissionGrants(tx,actorId)).filter(grant=>grant.module==="payment-submissions"&&grant.action==="APPROVE"&&(!grant.contextOnly||grant.leagueId||grant.clubId));
}
export async function paymentInbox(){
  const actor=await requireOperationalUser();
  return getPrisma().$transaction(async tx=>{
    await lockAuthorization(tx);
    const grants=await inboxApprovalGrants(tx,actor.id);
    if(!grants.length)throw new AuthorizationError();
    // No seleccionar expedientes ajenos para filtrarlos después en el navegador.
    const catalog=await billingCatalog(tx,actor.id,"READ");
    const scope:Prisma.payment_submissionsWhereInput={charges:{AND:[{OR:catalog.map(season=>({season_id:season.id,OR:[{club_id:{in:season.recipients.filter(r=>r.kind==="CLUB").map(r=>r.id)}},{season_team_id:{in:season.recipients.filter(r=>r.kind==="TEAM").map(r=>r.id)}}]}))},
      {OR:grants.map(grant=>({...grant.leagueId?{seasons:{league_id:grant.leagueId}}:{},...(grant.clubId?{OR:[{club_id:grant.clubId},{season_teams:{club_id:grant.clubId}}]}:{})}))}]}};
    return {actorId:actor.id,submissions:await submissionRows(tx,scope,true,actor.id)};
  });
}
export async function submissionReceipt(actorId:string,id:string){
  z.uuid().parse(id);
  const get=()=>getPrisma().$transaction(async tx=>{
    await lockAuthorization(tx);
    const row=await tx.payment_submissions.findUnique({where:{id},select:{charge_id:true,files:true}});
    if(!row)throw new BillingError("CONTEXT_CHANGED");
    await authorizeSubmissionCharge(tx,actorId,row.charge_id,"READ");
    return row.files;
  });
  const file=await get(),bytes=await readSubmissionFile(file);await get();
  return {bytes,mimeType:file.mime_type,name:file.original_name};
}
export async function bankWorkspace(){
  const actor=await requireOperationalUser();
  return getPrisma().$transaction(async tx=>{
    const grants=(await getActorPermissionGrants(tx,actor.id)).filter(g=>g.module==="billing"&&g.action==="CREATE"&&!g.contextOnly&&!g.clubId);
    if(!grants.length)throw new AuthorizationError();
    const leagues=await tx.leagues.findMany({where:{is_active:true,OR:grants.map(g=>g.leagueId?{id:g.leagueId}:{})},select:{id:true,name:true,billing_bank_account:true}});
    return leagues.map(league=>({id:league.id,name:league.name,account:league.billing_bank_account?{leagueId:league.id,bank:league.billing_bank_account.bank,beneficiary:league.billing_bank_account.beneficiary,clabe:league.billing_bank_account.clabe,revision:league.billing_bank_account.revision} as BankDto:null}));
  });
}
export async function saveBankAccount(actorId:string,input:unknown){
  const data=bankAccountSchema.parse(input);
  return getPrisma().$transaction(async tx=>{
    await lockAuthorization(tx);
    await assertPermission(tx,actorId,{module:"billing",action:"CREATE",context:{leagueId:data.leagueId}});
    await tx.$queryRaw`SELECT id FROM sports_management.leagues WHERE id=${data.leagueId}::uuid FOR UPDATE`;
    const current=await tx.billing_bank_accounts.findUnique({where:{league_id:data.leagueId}});
    if((current?.revision??0)!==data.revision)throw new BillingError("BANK_CHANGED");
    await tx.$queryRaw`SELECT set_config('app.user_id',${actorId},true),set_config('app.reason',${data.reason},true)`;
    const fields={bank:data.bank,beneficiary:data.beneficiary,clabe:data.clabe,updated_by:actorId,updated_at:new Date(),revision:data.revision+1};
    await tx.billing_bank_accounts.upsert({where:{league_id:data.leagueId},create:{league_id:data.leagueId,...fields},update:fields});
    return {status:"CONFIRMED" as const};
  });
}
