import "server-only";
import { Prisma } from "@prisma/client";
/** Saldo contable: exclusivamente movimientos válidos, sin acuses de demostración. */
export async function paymentBalance(tx:Prisma.TransactionClient,chargeId:string,amount:Prisma.Decimal){
  const paid=await tx.payments.aggregate({where:{charge_id:chargeId,payment_voids:null},_sum:{amount:true}});
  return amount.minus(paid._sum.amount??0);
}
