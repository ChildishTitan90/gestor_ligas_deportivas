import {z} from 'zod';
import {entities,limits} from './contract';
import {validateMapping} from './preview';

/** Propuesta para el adaptador de PDGLD-172; no son endpoints activos. */
const context=z.strictObject({leagueId:z.uuid(),seasonId:z.uuid(),categoryId:z.uuid().optional(),ruleId:z.uuid().optional()});
export const importPreviewInput=z.strictObject({
  operationId:z.uuid(),entity:z.enum(['clubs','teams','players','venues','articles']),context,
  file:z.strictObject({privateFileId:z.uuid(),sha256:z.string().regex(/^[a-f0-9]{64}$/),format:z.enum(['csv','xlsx']),bytes:z.number().int().min(1).max(limits.bytes)}),
  mapping:z.record(z.string().min(1).max(80),z.string().min(1).max(120)),
}).superRefine((value,ctx)=>{
  const mappingError=validateMapping(value.entity,value.mapping);
  if(mappingError)ctx.addIssue({code:'custom',path:['mapping'],message:mappingError});
  const fields:readonly string[]=entities[value.entity].fields.map(field=>field.key);
  if(Object.keys(value.mapping).some(key=>!fields.includes(key)))ctx.addIssue({code:'custom',path:['mapping'],message:'El mapeo contiene campos ajenos a la entidad.'});
  if(['teams','players'].includes(value.entity)&&!value.context.categoryId)ctx.addIssue({code:'custom',path:['context','categoryId'],message:'Selecciona una categoría.'});
  if(value.entity==='articles'&&!value.context.ruleId)ctx.addIssue({code:'custom',path:['context','ruleId'],message:'Selecciona un reglamento.'});
});
export const importConfirmationInput=z.strictObject({operationId:z.uuid(),expectedRevision:z.number().int().min(0),fingerprint:z.string().regex(/^[a-f0-9]{64}$/),selectedRows:z.array(z.number().int().min(2).max(limits.rows+1)).min(1).max(limits.rows)}).refine(v=>new Set(v.selectedRows).size===v.selectedRows.length,{message:'No repitas filas en la selección.',path:['selectedRows']});
export type ImportPreviewInput=z.infer<typeof importPreviewInput>;
export type ImportConfirmationInput=z.infer<typeof importConfirmationInput>;
export type ImportServiceError='UNAUTHENTICATED'|'FORBIDDEN'|'INVALID_FILE'|'INVALID_MAPPING'|'CONTEXT_MISMATCH'|'PREVIEW_STALE'|'WINDOW_CLOSED'|'DECISION_REQUIRED'|'OPERATION_CONFLICT'|'UNCONFIRMED';
/** Solo un acuse real de PDGLD-172 podrá emitir APPLIED; jamás la vista de diseño. */
export type ImportOperationResult={operationId:string;revision:number;state:'PREVIEW'|'REVIEW_REQUIRED'|'APPLYING'|'APPLIED'|'PARTIAL'|'REJECTED'|'UNCONFIRMED';appliedRows:number[];rejectedRows:{number:number;code:ImportServiceError}[]};
