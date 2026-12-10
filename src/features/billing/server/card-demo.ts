import "server-only";
import { createHash } from "node:crypto";
import { Prisma } from "@prisma/client";
import { getPrisma } from "@/server/db/prisma";
import { lockAuthorization } from "@/server/auth/authorization";
import { authorizeSubmissionCharge } from "./submission-access";
import { BillingError } from "./access";
import { cardDemoSchema,cardDemoReceiptSchema,demoCards,type CardDemoResult,type CardDemoMovement } from "../card-demo-schemas";
import { paymentBalance } from "./payment-balance";
import type { ChargeSummary } from "../types";

/** Simulación explícita: producción requiere ambas banderas; nunca registra pagos bancarios. */
export function cardDemoEnabled(){
  if(process.env.BILLING_DEMO_ENABLED!=="true")return false;
  if(process.env.NODE_ENV==="production")return process.env.BILLING_DEMO_ALLOW_PRODUCTION==="true";
  try{const url=new URL(process.env.DATABASE_URL!);return ["localhost","127.0.0.1"].includes(url.hostname)&&(url.pathname==="/gestor_ligas_dev"||/^\/pdgld48_test_[a-f0-9]{16}$/.test(url.pathname));}catch{return false;}
}
/** El llamador ya autorizó READ del cargo. Son acuses de demo, nunca payments. */
export async function cardDemoMovements(tx:Prisma.TransactionClient,chargeId:string):Promise<CardDemoMovement[]>{
  if(!cardDemoEnabled())return [];
  const rows=await tx.audit_logs.findMany({where:{action:"CARD_DEMO_PAYMENT",table_name:"card_demo_operations",entity_id:chargeId},select:{id:true,new_data:true,occurred_at:true,users:{select:{username:true}}},orderBy:[{occurred_at:"desc"},{id:"asc"}]});
  return rows.flatMap(row=>{const data=row.new_data as {status?:string;receipt?:unknown}|null;if(data?.status!=="CONFIRMED")return [];const receipt=cardDemoReceiptSchema.safeParse(data.receipt);if(!receipt.success)return [];const card=demoCards.find(c=>c.id===receipt.data.cardId)!;return [{id:row.id,amount:receipt.data.amount,card:`${card.brand} ${card.kind} · •••• ${card.last4}`,actor:"@"+(row.users?.username??"cuenta de demostración"),at:row.occurred_at.toISOString()}];});
}
export async function withCardDemoBalance(tx:Prisma.TransactionClient,charge:ChargeSummary):Promise<ChargeSummary>{
  const entries=await cardDemoMovements(tx,charge.id);
  if(!entries.length||!charge.payment)return charge;
  const simulated=entries.reduce((sum,e)=>sum.plus(e.amount),new Prisma.Decimal(0));
  const paid=new Prisma.Decimal(charge.payment.paid).plus(simulated),balance=Prisma.Decimal.max(0,new Prisma.Decimal(charge.amount).minus(paid));
  return {...charge,demoPayment:{paid:paid.toFixed(2),balance:balance.toFixed(2)}};
}
/** Saldo disponible para otro registro; solo en demo descuenta sus acuses. */
export async function availablePaymentBalance(tx:Prisma.TransactionClient,chargeId:string,amount:Prisma.Decimal){
  const actual=await paymentBalance(tx,chargeId,amount);
  if(!cardDemoEnabled())return actual;
  const simulated=(await cardDemoMovements(tx,chargeId)).reduce((sum,e)=>sum.plus(e.amount),new Prisma.Decimal(0));
  return Prisma.Decimal.max(0,actual.minus(simulated));
}
/** Filtra la colección autorizada completa, antes de paginar; importes Decimal. */
export async function chargeIdsByPaymentStatus(tx:Prisma.TransactionClient,charges:{id:string;amount:Prisma.Decimal}[],status:"PAID"|"PENDING"){
  if(!charges.length)return [];
  const ids=charges.map(c=>c.id);
  const actual=await tx.payments.groupBy({by:["charge_id"],where:{charge_id:{in:ids},payment_voids:null},_sum:{amount:true}});
  const sums=new Map(actual.map(row=>[row.charge_id,row._sum.amount??new Prisma.Decimal(0)]));
  if(cardDemoEnabled()){
    const rows=await tx.audit_logs.findMany({where:{action:"CARD_DEMO_PAYMENT",table_name:"card_demo_operations",entity_id:{in:ids}},select:{entity_id:true,new_data:true}});
    for(const row of rows){const data=row.new_data as {status?:string;receipt?:unknown}|null;if(data?.status!=="CONFIRMED")continue;const parsed=cardDemoReceiptSchema.safeParse(data.receipt);if(parsed.success&&row.entity_id===parsed.data.chargeId)sums.set(row.entity_id,(sums.get(row.entity_id)??new Prisma.Decimal(0)).plus(parsed.data.amount));}
  }
  return charges.filter(charge=>(sums.get(charge.id)??new Prisma.Decimal(0)).greaterThanOrEqualTo(charge.amount)===(status==="PAID")).map(c=>c.id);
}
export async function payWithDemoCard(actorId:string,input:unknown,consult=false):Promise<CardDemoResult>{
  if(!cardDemoEnabled())throw new BillingError("DEMO_DISABLED");
  const command=cardDemoSchema.parse(input),hash=createHash("sha256").update(JSON.stringify(command)).digest("hex");
  return getPrisma().$transaction(async tx=>{
    await lockAuthorization(tx);
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${"billing:"+command.operationId},0))::text`;
    await tx.$queryRaw`SELECT id FROM sports_management.charges WHERE id=${command.chargeId}::uuid FOR UPDATE`;
    const charge=await authorizeSubmissionCharge(tx,actorId,command.chargeId,"CREATE");
    const prior=await tx.audit_logs.findUnique({where:{id:command.operationId},select:{action:true,user_id:true,new_data:true}});
    const balance=(await availablePaymentBalance(tx,charge.id,charge.amount)).toFixed(2);
    if(prior){
      const data=prior.new_data as {hash?:string;status?:string;code?:string;receipt?:unknown}|null;
      if(prior.action!=="CARD_DEMO_PAYMENT"||prior.user_id!==actorId||data?.hash!==hash)throw new BillingError("OPERATION_KEY_REUSED");
      if(data.status==="REJECTED")return {status:"REJECTED",code:data.code!};
      return {status:"CONFIRMED",receipt:cardDemoReceiptSchema.parse(data.receipt),currentBalance:balance};
    }
    if(consult)return {status:"NOT_APPLIED"};
    const pendingTransfer=await tx.payment_submissions.findFirst({where:{charge_id:charge.id,status:"PENDING"},select:{id:true}});
    const code=charge.voided_at?"CANCELLED_CHARGE":pendingTransfer?"TRANSFER_PENDING":new Prisma.Decimal(command.amount).greaterThan(balance)?"OVERPAYMENT":null;
    const receipt={...command,balance:new Prisma.Decimal(balance).minus(command.amount).toFixed(2)};
    // Acuse inmutable compartido para la presentación, sin crear deuda/pago bancario.
    await tx.audit_logs.create({data:{id:command.operationId,user_id:actorId,action:"CARD_DEMO_PAYMENT",table_name:"card_demo_operations",entity_id:charge.id,
      reason:"Tarjeta ficticia aprobada para demostración. No se realizó ningún cobro.",correlation_id:command.operationId,
      new_data:code?{hash,status:"REJECTED",code}:{hash,status:"CONFIRMED",receipt}}});
    return code?{status:"REJECTED",code}:{status:"CONFIRMED",receipt,currentBalance:receipt.balance};
  });
}
