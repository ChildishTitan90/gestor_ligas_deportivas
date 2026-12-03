import { z } from "zod";
import { chargeAmountSchema } from "./schemas";
export const submissionStatusLabels:Record<string,string>={PENDING:"Pendiente de Tesorería",APPROVED:"Aprobado: pago registrado",REJECTED:"Rechazado"};
export const submissionSchema = z.strictObject({
  operationId:z.uuid(), chargeId:z.uuid(), amount:chargeAmountSchema, paidOn:z.iso.date({error:"Indica una fecha válida."}),
  externalReference:z.string().trim().min(1,"Indica la referencia de transferencia.").max(200),
  reason:z.string().trim().min(1,"Indica el motivo del envío.").max(2000), receiptFileId:z.uuid(),
});
export const reviewSubmissionSchema = z.strictObject({operationId:z.uuid(),submissionId:z.uuid(),decision:z.enum(["APPROVED","REJECTED"]),reason:z.string().trim().min(1,"Indica el motivo de la decisión.").max(2000)});
export const bankAccountSchema = z.strictObject({leagueId:z.uuid(),revision:z.number().int().min(0),bank:z.string().trim().min(1).max(100),beneficiary:z.string().trim().min(1).max(180),clabe:z.string().regex(/^\d{18}$/, "La CLABE debe tener 18 dígitos."),reason:z.string().trim().min(1).max(2000)}).refine(value=>{
  const weights=[3,7,1]; const digits=[...value.clabe].map(Number);
  return digits.length===18 && (10-digits.slice(0,17).reduce((sum,n,i)=>sum+n*weights[i%3],0)%10)%10===digits[17];
},{path:["clabe"],message:"El dígito verificador de la CLABE no es válido."});
export type SubmissionCommand=z.output<typeof submissionSchema>;
export type ReviewSubmissionCommand=z.output<typeof reviewSubmissionSchema>;
export type SubmissionDto={id:string;chargeId:string;recipient:string;season:string;amount:string;paidOn:string;reference:string;reason:string;status:string;submittedAt:string;submitter:string;reviewer:string|null;reviewReason:string|null;paymentId:string|null;canReview:boolean};
export type SubmissionResult={status:"CONFIRMED";submissionId:string;submissionStatus:string;balance:string;paymentId?:string}|{status:"NOT_APPLIED"|"UNCERTAIN"}|{status:"REJECTED";code:string};
export type BankDto={leagueId:string;bank:string;beneficiary:string;clabe:string;revision:number;demo?:boolean};
