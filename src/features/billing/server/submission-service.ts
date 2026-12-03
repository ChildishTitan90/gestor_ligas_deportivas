import "server-only";
import { createHash } from "node:crypto";
import { Prisma } from "@prisma/client";
import { getPrisma } from "@/server/db/prisma";
import { lockAuthorization } from "@/server/auth/authorization";
import { BillingError } from "./access";
import { authorizeSubmissionCharge,assertTransferSlot } from "./submission-access";
import { isSubmissionFile,readSubmissionFile } from "./payment-receipts";
import { paymentBalance } from "./payment-service";
import { availablePaymentBalance } from "./card-demo";
import { writeVerifiedPayment } from "./payment-writer";
import { submissionSchema,reviewSubmissionSchema,type SubmissionResult } from "../submission-schemas";
const hash=(value:unknown)=>createHash("sha256").update(JSON.stringify(value)).digest("hex");
async function lock(tx:Prisma.TransactionClient,operationId:string,chargeId:string){
  await lockAuthorization(tx);
  await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${"billing:"+operationId},0))::text`;
  await tx.$queryRaw`SELECT id FROM sports_management.charges WHERE id=${chargeId}::uuid FOR UPDATE`;
}
async function auditContext(tx:Prisma.TransactionClient,actorId:string,reason:string,operationId:string){
  await tx.$queryRaw`SELECT set_config('app.user_id',${actorId},true),set_config('app.reason',${reason},true),set_config('app.correlation_id',${operationId},true)`;
}
export async function submitTransfer(actorId:string,input:unknown,consult=false):Promise<SubmissionResult>{
  const data=submissionSchema.parse(input);
  try{return await executeSubmission(actorId,data,consult);}catch(error){
    if(!(error instanceof BillingError)||["OPERATION_KEY_REUSED","CONTEXT_CHANGED"].includes(error.message))throw error;
    return rejectIntent(actorId,data,"TRANSFER_SUBMISSION",error.message);
  }
}
async function executeSubmission(actorId:string,input:unknown,consult=false):Promise<SubmissionResult>{
  const data=submissionSchema.parse(input),fingerprint=hash(data);
  const check=async(tx:Prisma.TransactionClient)=>{
    await lock(tx,data.operationId,data.chargeId);
    const charge=await authorizeSubmissionCharge(tx,actorId,data.chargeId,"CREATE");
    const prior=await tx.payment_submissions.findUnique({where:{id:data.operationId}});
    if(prior&&(prior.input_hash!==fingerprint||prior.submitted_by!==actorId))throw new BillingError("OPERATION_KEY_REUSED");
    const receipt=await tx.audit_logs.findUnique({where:{id:data.operationId}});
    if(receipt&&(receipt.action!=="TRANSFER_SUBMISSION"||receipt.user_id!==actorId||(receipt.new_data as {hash?:string})?.hash!==fingerprint))throw new BillingError("OPERATION_KEY_REUSED");
    const rejected=(receipt?.new_data as {status?:string;code?:string}|null)?.status==="REJECTED"?(receipt!.new_data as {code:string}).code:null;
    if(!prior&&!rejected&&!consult)await assertTransferSlot(tx,actorId,charge.id,data.operationId);
    return {charge,prior,rejected,balance:(await availablePaymentBalance(tx,charge.id,charge.amount)).toFixed(2)};
  };
  const preflight=await getPrisma().$transaction(check);
  if(preflight.rejected)return {status:"REJECTED",code:preflight.rejected};
  if(preflight.prior)return {status:"CONFIRMED",submissionId:preflight.prior.id,submissionStatus:preflight.prior.status,balance:preflight.balance};
  if(consult)return {status:"NOT_APPLIED"};
  if(new Prisma.Decimal(preflight.balance).lessThanOrEqualTo(0))throw new BillingError("CHARGE_SETTLED");
  const file=await getPrisma().files.findUnique({where:{id:data.receiptFileId}});
  if(!file||!isSubmissionFile(file,{leagueId:preflight.charge.seasons.league_id,seasonId:preflight.charge.season_id,chargeId:data.chargeId,actorId,operationId:data.operationId}))throw new BillingError("INVALID_RECEIPT");
  await readSubmissionFile(file);
  return getPrisma().$transaction(async tx=>{
    const {charge,prior,rejected}=await check(tx);
    if(rejected)return {status:"REJECTED",code:rejected};
    const balance=(await availablePaymentBalance(tx,charge.id,charge.amount)).toFixed(2);
    if(prior)return {status:"CONFIRMED",submissionId:prior.id,submissionStatus:prior.status,balance};
    if(charge.voided_at)throw new BillingError("CANCELLED_CHARGE");
    if(new Prisma.Decimal(balance).lessThanOrEqualTo(0))throw new BillingError("CHARGE_SETTLED");
    const [clock]=await tx.$queryRaw<{today:string}[]>`SELECT (clock_timestamp() AT TIME ZONE 'America/Mexico_City')::date::text AS today`;
    if(data.paidOn>clock.today)throw new BillingError("FUTURE_PAYMENT");
    if(new Prisma.Decimal(data.amount).greaterThan(balance))throw new BillingError("OVERPAYMENT");
    await auditContext(tx,actorId,data.reason,data.operationId);
    await tx.payment_submissions.create({data:{id:data.operationId,charge_id:charge.id,submitted_by:actorId,input_hash:fingerprint,amount:new Prisma.Decimal(data.amount),paid_on:new Date(data.paidOn+"T00:00:00Z"),external_reference:data.externalReference,receipt_file_id:file.id,reason:data.reason}});
    await tx.audit_logs.create({data:{id:data.operationId,user_id:actorId,action:"TRANSFER_SUBMISSION",table_name:"payment_operations",entity_id:data.operationId,reason:data.reason,new_data:{hash:fingerprint}}});
    return {status:"CONFIRMED",submissionId:data.operationId,submissionStatus:"PENDING",balance};
  });
}
export async function reviewTransfer(actorId:string,input:unknown,consult=false):Promise<SubmissionResult>{
  const data=reviewSubmissionSchema.parse(input);
  try{return await executeReview(actorId,data,consult);}catch(error){
    if(!(error instanceof BillingError)||["OPERATION_KEY_REUSED","CONTEXT_CHANGED","SUBMISSION_REVIEWED","SELF_REVIEW"].includes(error.message))throw error;
    return rejectIntent(actorId,data,"TRANSFER_REVIEW",error.message);
  }
}
async function executeReview(actorId:string,input:unknown,consult=false):Promise<SubmissionResult>{
  const data=reviewSubmissionSchema.parse(input),fingerprint=hash(data);
  const check=async(tx:Prisma.TransactionClient)=>{
    const target=await tx.payment_submissions.findUnique({where:{id:data.submissionId},select:{charge_id:true}});
    if(!target)throw new BillingError("CONTEXT_CHANGED");
    await lock(tx,data.operationId,target.charge_id);
    const charge=await authorizeSubmissionCharge(tx,actorId,target.charge_id,"APPROVE");
    await tx.$queryRaw`SELECT id FROM sports_management.payment_submissions WHERE id=${data.submissionId}::uuid FOR UPDATE`;
    const row=await tx.payment_submissions.findUniqueOrThrow({where:{id:data.submissionId},include:{files:true}});
    if(row.submitted_by===actorId)throw new BillingError("SELF_REVIEW");
    const prior=await tx.audit_logs.findUnique({where:{id:data.operationId}});
    if(prior&&(prior.action!=="TRANSFER_REVIEW"||prior.user_id!==actorId||(prior.new_data as {hash?:string})?.hash!==fingerprint))throw new BillingError("OPERATION_KEY_REUSED");
    if(row.status!=="PENDING" && (row.review_key!==data.operationId||row.review_hash!==fingerprint||row.reviewed_by!==actorId))throw new BillingError("SUBMISSION_REVIEWED");
    const rejected=(prior?.new_data as {status?:string;code?:string}|null)?.status==="REJECTED"?(prior!.new_data as {code:string}).code:null;
    return {row,charge,rejected};
  };
  const before=await getPrisma().$transaction(check);
  if(before.rejected)return {status:"REJECTED",code:before.rejected};
  if(before.row.status==="PENDING"&&!consult&&data.decision==="APPROVED")await readSubmissionFile(before.row.files);
  return getPrisma().$transaction(async tx=>{
    const {row,charge,rejected}=await check(tx),balance=await paymentBalance(tx,charge.id,charge.amount);
    if(rejected)return {status:"REJECTED",code:rejected};
    if(row.status!=="PENDING")return {status:"CONFIRMED",submissionId:row.id,submissionStatus:row.status,balance:balance.toFixed(2),...(row.payment_id?{paymentId:row.payment_id}:{})};
    if(consult)return {status:"NOT_APPLIED"};
    const available=await availablePaymentBalance(tx,charge.id,charge.amount);
    if(data.decision==="APPROVED"&&available.lessThanOrEqualTo(0))throw new BillingError("CHARGE_SETTLED");
    if(data.decision==="APPROVED"&&(charge.voided_at||row.amount.greaterThan(available)))throw new BillingError(charge.voided_at?"CANCELLED_CHARGE":"OVERPAYMENT");
    await auditContext(tx,actorId,data.reason,data.operationId);
    let paymentId:string|undefined;
    if(data.decision==="APPROVED"){
      if(!isSubmissionFile(row.files,{leagueId:charge.seasons.league_id,seasonId:charge.season_id,chargeId:charge.id,actorId:row.submitted_by,operationId:row.id}))throw new BillingError("INVALID_RECEIPT");
      paymentId=(await writeVerifiedPayment(tx,actorId,{id:data.operationId,chargeId:charge.id,amount:row.amount.toFixed(2),paidOn:row.paid_on.toISOString().slice(0,10),method:"TRANSFER",externalReference:row.external_reference,receiptFileId:row.receipt_file_id})).id;
    }
    await tx.payment_submissions.update({where:{id:row.id},data:{status:data.decision,reviewed_by:actorId,reviewed_at:new Date(),review_reason:data.reason,review_key:data.operationId,review_hash:fingerprint,payment_id:paymentId}});
    await tx.audit_logs.create({data:{id:data.operationId,user_id:actorId,action:"TRANSFER_REVIEW",table_name:"payment_operations",entity_id:row.id,reason:data.reason,new_data:{hash:fingerprint}}});
    return {status:"CONFIRMED",submissionId:row.id,submissionStatus:data.decision,balance:(await paymentBalance(tx,charge.id,charge.amount)).toFixed(2),...(paymentId?{paymentId}:{})};
  });
}

// Un rechazo explícito cerca los envíos concurrentes todavía verificando Storage.
// No registra un pago ni una decisión oficial sobre el comprobante.
async function rejectIntent(actorId:string,data:ReturnType<typeof submissionSchema.parse>|ReturnType<typeof reviewSubmissionSchema.parse>,action:"TRANSFER_SUBMISSION"|"TRANSFER_REVIEW",code:string):Promise<SubmissionResult>{
  return getPrisma().$transaction(async tx=>{
    const target="chargeId" in data?data.chargeId:(await tx.payment_submissions.findUniqueOrThrow({where:{id:data.submissionId},select:{charge_id:true}})).charge_id;
    await lock(tx,data.operationId,target);
    const charge=await authorizeSubmissionCharge(tx,actorId,target,action==="TRANSFER_SUBMISSION"?"CREATE":"APPROVE");
    const prior=await tx.audit_logs.findUnique({where:{id:data.operationId}}),fingerprint=hash(data);
    if(prior){
      if(prior.action!==action||prior.user_id!==actorId||(prior.new_data as {hash?:string})?.hash!==fingerprint)throw new BillingError("OPERATION_KEY_REUSED");
      if((prior.new_data as {status?:string})?.status==="REJECTED")return {status:"REJECTED",code:(prior.new_data as {code:string}).code};
      const row=await tx.payment_submissions.findUniqueOrThrow({where:{id:"submissionId" in data?data.submissionId:data.operationId}});
      return {status:"CONFIRMED",submissionId:row.id,submissionStatus:row.status,balance:(await paymentBalance(tx,charge.id,charge.amount)).toFixed(2),...(row.payment_id?{paymentId:row.payment_id}:{})};
    }
    await tx.audit_logs.create({data:{id:data.operationId,user_id:actorId,action,table_name:"payment_operations",entity_id:target,reason:data.reason,new_data:{hash:fingerprint,status:"REJECTED",code}}});
    return {status:"REJECTED",code};
  });
}
