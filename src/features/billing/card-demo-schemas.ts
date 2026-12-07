import { z } from "zod";
import { chargeAmountSchema } from "./schemas";
export const demoCards=[{id:"demo-visa-credit",brand:"Visa",kind:"Crédito",number:"4242424242424242",last4:"4242"},{id:"demo-mastercard-debit",brand:"Mastercard",kind:"Débito",number:"5555555555554444",last4:"4444"}] as const;
export const cardDemoSchema=z.strictObject({operationId:z.uuid(),chargeId:z.uuid(),amount:chargeAmountSchema,cardId:z.enum(["demo-visa-credit","demo-mastercard-debit"])});
export type CardDemoCommand=z.output<typeof cardDemoSchema>;
export const cardDemoReceiptSchema=z.object({operationId:z.uuid(),chargeId:z.uuid(),amount:chargeAmountSchema,cardId:z.enum(["demo-visa-credit","demo-mastercard-debit"]),balance:z.string()});
export type CardDemoResult={status:"CONFIRMED";receipt:z.output<typeof cardDemoReceiptSchema>;currentBalance:string}|{status:"REJECTED";code:string}|{status:"NOT_APPLIED"|"UNCERTAIN"};
export type CardDemoMovement={id:string;amount:string;card:string;actor:string;at:string};
