"use client";
import { useEffect,useRef,useState,type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { CircleAlert } from "lucide-react";
import { FormDialog } from "@/components/ui/form-dialog";
import { SelectField } from "@/components/ui/select-field";
import { ProcessSteps } from "@/components/ui/process-steps";
import { focusFormControl } from "@/components/ui/focus-form-control";
import { useUnsavedChangesWarning } from "@/lib/use-unsaved-changes-warning";
import { submissionStatusLabels,submissionSchema,reviewSubmissionSchema,type SubmissionCommand,type ReviewSubmissionCommand,type SubmissionDto,type BankDto,type SubmissionResult } from "../submission-schemas";
import { paymentMessages } from "../payment-schemas";
import { formatChargeAmount,formatChargeDate,formatChargeTime } from "../presentation";
import type { ChargeDetail } from "../types";
import { TransferReceiptPreview, TransferReceiptDialog } from "./transfer-receipt-preview";
const input="mt-1 min-h-12 w-full rounded-xl border border-border bg-surface px-3 py-2 text-primary aria-invalid:border-danger";
const primary="primary-action min-h-12 rounded-xl px-5 py-3 text-sm font-semibold disabled:opacity-50";
const secondary="min-h-12 rounded-xl border border-border bg-surface px-4 py-2 text-sm font-semibold text-primary hover:bg-background disabled:opacity-50";
const transferReasonPlaceholders: Record<ChargeDetail["concept"], string> = {
  REGISTRATION: "Ej. Transferencia por la inscripción de mi club o equipo en esta temporada…",
  REFEREE_FEE: "Ej. Transferencia por el arbitraje de la jornada indicada en el cargo…",
  VENUE: "Ej. Transferencia por el uso de cancha del periodo indicado…",
  FINE: "Ej. Transferencia por la multa vinculada a la resolución del cargo…",
};

export function TransferSubmission({charge,bank,submissions,onActivityChange}:{charge:ChargeDetail;bank:BankDto|null;submissions?:SubmissionDto[];onActivityChange?:(active:boolean)=>void}){
  const router=useRouter(),form=useRef<HTMLFormElement>(null),busy=useRef(false),financialSent=useRef(false),heading=useRef<HTMLHeadingElement>(null);
  const [open,setOpen]=useState(false),[step,setStep]=useState(0),[phase,setPhase]=useState("capture"),[dirty,setDirty]=useState(false);
  const [fields,setFields]=useState({amount:"",paidOn:"",externalReference:"",reason:""}),[file,setFile]=useState<File|null>(null),[command,setCommand]=useState<SubmissionCommand|null>(null),[message,setMessage]=useState(""),[invalid,setInvalid]=useState("");
  const [result,setResult]=useState<Extract<SubmissionResult,{status:"CONFIRMED"}>|null>(null);
  const pending=phase==="sending"||phase==="checking",uncertain=phase==="uncertain"||phase==="retry";
  const settled=(charge.demoPayment?.balance??charge.payment!.balance)==="0.00";
  const officialSubmission=submissions?.find(row=>row.id===result?.submissionId);
  const pendingReview=!!submissions?.some(row=>row.status==="PENDING")||(result?.submissionStatus==="PENDING"&&!officialSubmission);
  const lastRejected=!pendingReview&&submissions?.[0]?.status==="REJECTED";
  const blocksCard=dirty||pending||uncertain||(result?.submissionStatus==="PENDING"&&(!officialSubmission||officialSubmission.status==="PENDING"));
  useEffect(()=>{onActivityChange?.(blocksCard);},[blocksCard,onActivityChange]);
  useUnsavedChangesWarning(dirty||uncertain||pending?"Hay un comprobante pendiente. Salir pierde la captura de esta pantalla; si ya se envió, consulta el historial antes de enviarlo otra vez.":null);
  const error=(name:string)=>({"aria-invalid":invalid===name||undefined,"aria-describedby":invalid===name?"transfer-error":undefined});
  function update(name:keyof typeof fields,value:string){setFields(current=>({...current,[name]:value}));setDirty(true);setMessage("");setInvalid("");}
  function next(event:FormEvent){
    event.preventDefault();if(pending||uncertain)return;
    if(settled){setMessage(paymentMessages.CHARGE_SETTLED);return;}
    if(pendingReview){setMessage(paymentMessages.TRANSFER_PENDING);return;}
    const operationId=crypto.randomUUID(),parsed=submissionSchema.safeParse({operationId,chargeId:charge.id,...fields,receiptFileId:operationId});
    const issue=!parsed.success?parsed.error.issues.find(i=>(step===0?["amount","paidOn","externalReference","reason"]:["receiptFileId"]).includes(String(i.path.at(-1)))):null;
    if(issue){const field=String(issue.path.at(-1));setInvalid(field);setMessage(issue.message);focusFormControl(form.current,field);return;}
    if(step===0){setStep(1);return;}
    if(!file||!['application/pdf','image/jpeg','image/png'].includes(file.type)||file.size===0||file.size>10485760){setInvalid("receipt");setMessage("Adjunta un PDF, JPG o PNG de hasta 10 MiB.");focusFormControl(form.current,"receipt");return;}
    if(!parsed.success)return;
    setCommand(parsed.data);setStep(2);requestAnimationFrame(()=>heading.current?.focus());
  }
  async function send(consult=false){
    if(!consult&&settled&&!financialSent.current){setMessage(paymentMessages.CHARGE_SETTLED);return;}
    if(!consult&&pendingReview&&!financialSent.current){setMessage(paymentMessages.TRANSFER_PENDING);return;}
    if(busy.current||!command)return;busy.current=true;setPhase(consult?"checking":"sending");setMessage("");
    try{
      if(!consult){
        if(!file)throw Error("Falta el comprobante original");
        const body=new FormData();body.set("action","SUBMIT");body.set("operationId",command.operationId);body.set("chargeId",charge.id);body.set("file",file);
        const uploaded=await (await fetch("/api/billing/payments/receipts",{method:"POST",body})).json();
        if(uploaded.fileId!==command.receiptFileId){setMessage(paymentMessages[uploaded.code]??"No se pudo confirmar la subida. Consulta antes de reintentar.");if(!financialSent.current&&uploaded.status==="REJECTED"&&uploaded.code==="TRANSFER_PENDING"){setPhase("capture");setStep(0);setCommand(null);router.refresh();}else if(!financialSent.current&&uploaded.status==="REJECTED"&&["INVALID_FILE","FILE_TOO_LARGE"].includes(uploaded.code)){setPhase("capture");setStep(1);setCommand(null);setInvalid("receipt");}else setPhase("uncertain");return;}
      }
      if(!consult)financialSent.current=true;
      const response:SubmissionResult=await(await fetch(`/api/billing/submissions${consult?"?consult=1":""}`,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(command)})).json();
      if(response.status==="CONFIRMED"){setResult(response);setDirty(false);setPhase("confirmed");router.refresh();}
      else{setPhase(response.status==="NOT_APPLIED"?"retry":"uncertain");if(response.status==="REJECTED"){setMessage(paymentMessages[response.code]??"Revisa el envío y consulta el estado oficial. La captura se conserva.");if(["CHARGE_SETTLED","OVERPAYMENT","FUTURE_PAYMENT","CANCELLED_CHARGE","INVALID_RECEIPT","TRANSFER_PENDING"].includes(response.code)){setCommand(null);setPhase("capture");setStep(0);financialSent.current=false;router.refresh();}}}
    }catch{setPhase("uncertain");}finally{busy.current=false;}
  }
  return <>{(!settled||dirty||uncertain||pending)&&<button type="button" className={primary} disabled={pendingReview&&!dirty&&!uncertain&&!pending&&phase!=="confirmed"} onClick={()=>{if(pendingReview&&!dirty&&!uncertain&&!pending&&phase!=="confirmed")return;if(phase==="confirmed"&&!pendingReview){setFields({amount:"",paidOn:"",externalReference:"",reason:""});setFile(null);setStep(0);setCommand(null);setPhase("capture");setResult(null);}setOpen(true);}}>{uncertain||dirty?"Retomar comprobante":phase==="confirmed"&&pendingReview?"Ver envío":lastRejected?"Enviar otro comprobante":"Informar transferencia"}</button>}
    <FormDialog open={open} title="Informar transferencia" description="Envía el comprobante de una transferencia ya realizada. Tesorería debe revisarlo antes de que reduzca tu deuda."
      dirty={dirty} pending={pending} uncertain={uncertain} dismissLabel={phase==="confirmed"?"Cerrar":"Cancelar"} onClose={reason=>{setOpen(false);if(reason==="discard"){setDirty(false);setFields({amount:"",paidOn:"",externalReference:"",reason:""});setFile(null);setCommand(null);setStep(0);setPhase("capture");setMessage("");}}}
      footer={phase==="confirmed"?undefined:uncertain?<button type="button" className={primary} onClick={()=>void send(phase!=="retry")}>{phase==="retry"?"Reenviar el mismo comprobante":"Consultar envío"}</button>:<>{step>0&&<button type="button" disabled={pending} className={secondary} onClick={()=>setStep(step-1)}>Volver</button>}{step<2?<button type="submit" form="transfer-form" className={primary}>Continuar</button>:<button type="button" className={primary} disabled={pending} onClick={()=>void send()}>Enviar a Tesorería</button>}</>}>
      <div className="space-y-4"><ProcessSteps steps={["Datos","Comprobante","Revisión del envío"]} current={step} completedSteps={[step>0,step>1,phase==="confirmed"]}/>
        <p className="wrap-anywhere text-sm font-semibold text-primary">{charge.recipient.name} · {charge.season.name}</p>
        <p className="text-sm text-primary">Saldo oficial: {formatChargeAmount(charge.payment!.balance,"MXN")}. Un envío pendiente todavía no lo reduce.</p>
        {message&&<p id="transfer-error" role="alert" className="text-sm text-danger">{message}</p>}
        {pending&&<p role="status" className="text-sm text-primary">{phase==="checking"?"Consultando envío…":"Verificando comprobante y enviando a Tesorería…"}</p>}
        {uncertain&&<p role="status" className="text-sm text-primary">{phase==="retry"?"Aún no hay un envío confirmado. Puedes reenviar los mismos datos.":"No se recibió un acuse. Consulta antes de reenviar y conserva esta pantalla."}</p>}
        {phase==="confirmed"&&result?<div role="status" className="space-y-2 text-primary"><h3 className="font-semibold">{submissionStatusLabels[result.submissionStatus]}</h3><p className="text-sm">{result.submissionStatus==="PENDING"?"Tesorería recibió tu comprobante para revisión. Tu deuda todavía no cambia.":"Consulta la decisión y su motivo en el historial de transferencias."}</p><p className="wrap-anywhere text-xs">Folio de envío: {result.submissionId}</p></div>:
        <form id="transfer-form" ref={form} onSubmit={next} noValidate autoComplete="off"><fieldset disabled={pending||uncertain} className="space-y-4 disabled:opacity-60">
          {step===0?<>
            {bank?<div className="space-y-1 rounded-xl border border-border bg-soft p-3 text-sm text-primary"><h3 className="font-semibold">{bank.demo?"Cuenta ficticia para la demostración":"Cuenta receptora publicada por Tesorería"}</h3><p>Banco: {bank.bank}</p><p>Beneficiario: {bank.beneficiary}</p><p className="wrap-anywhere tabular-nums">{bank.demo?"CLABE de ejemplo":"CLABE"}: {bank.clabe}</p>{bank.demo&&<p className="pt-2 font-semibold">Solo para pruebas. No realices transferencias reales a estos datos.</p>}</div>:<p className="rounded-xl border border-border bg-soft p-3 text-sm text-primary">La Liga aún no publica una cuenta receptora. Consulta a Tesorería antes de transferir. Si ya realizaste la transferencia, puedes informar su comprobante para revisión.</p>}
            <label className="block text-sm text-primary">Importe transferido (MXN)<input name="amount" className={input} inputMode="decimal" required value={fields.amount} onChange={e=>update("amount",e.target.value)} {...error("amount")}/></label>
            <label className="block text-sm text-primary">Fecha de la transferencia<input name="paidOn" className={input} type="date" required value={fields.paidOn} onChange={e=>update("paidOn",e.target.value)} {...error("paidOn")}/></label>
            <label className="block text-sm text-primary">Referencia de la transferencia<input name="externalReference" className={input} required maxLength={200} placeholder="Ej. 1234567 o clave de rastreo…" value={fields.externalReference} onChange={e=>update("externalReference",e.target.value)} {...error("externalReference")}/></label>
            <label className="block text-sm text-primary">Motivo o aclaración<textarea name="reason" className={input} rows={2} required maxLength={2000} placeholder={transferReasonPlaceholders[charge.concept]} value={fields.reason} onChange={e=>update("reason",e.target.value)} {...error("reason")}/></label>
          </>:step===1?<><label className="block text-sm text-primary">Comprobante privado<input name="receipt" className={input} type="file" accept="application/pdf,image/jpeg,image/png" onChange={e=>{setFile(e.target.files?.[0]??null);setDirty(true);setMessage("");setInvalid("");}} {...error("receipt")}/></label><p className="text-xs text-muted">PDF sin cifrado (hasta 50 páginas), JPG o PNG (hasta 10 megapíxeles), máximo 10 MiB. Solo tu club y Tesorería autorizada pueden consultar el envío.</p>{file&&<p className="wrap-anywhere text-sm text-primary">Seleccionado: {file.name}</p>}</>:
          <div className="space-y-3 text-sm text-primary"><h3 ref={heading} tabIndex={-1} className="font-semibold">Revisa tu transferencia</h3><p>Importe: {command&&formatChargeAmount(command.amount,"MXN")}</p><p>Fecha: {command&&formatChargeDate(command.paidOn)}</p><p className="wrap-anywhere">Referencia: {command?.externalReference}</p><p className="wrap-anywhere">Comprobante: {file?.name}</p><p className="wrap-anywhere">Motivo: {command?.reason}</p><p>El siguiente responsable será Tesorería. Subir el archivo y enviar esta solicitud no acredita un pago aprobado.</p></div>}
        </fieldset></form>}
      </div>
    </FormDialog></>;
}

export function TransferHistory({submissions,actorId}:{submissions:SubmissionDto[];actorId:string}){
  if(!submissions.length)return null;
  return <section className="rounded-2xl border border-border bg-surface p-5 sm:p-6" aria-labelledby="transfer-history"><h2 id="transfer-history" className="text-lg font-semibold text-primary">Transferencias informadas</h2>
    <ol role="list" className="mt-3 divide-y divide-border">{submissions.map(row=><li key={row.id} className="space-y-2 py-4"><div className="flex flex-wrap items-start justify-between gap-2"><h3 className="flex flex-wrap items-center gap-2 font-semibold text-primary"><span>{formatChargeAmount(row.amount,"MXN")}</span>{row.status==="REJECTED"?<span className="inline-flex items-center gap-1.5 rounded-full border border-danger/50 bg-danger-surface px-2.5 py-1 text-sm text-danger"><CircleAlert size={16} className="shrink-0" aria-hidden="true"/>Comprobante rechazado</span>:<span>· {submissionStatusLabels[row.status]}</span>}</h3><span className="text-sm text-muted">{formatChargeTime(row.submittedAt)}</span></div><p className="text-sm text-primary">{row.submitter} · Transferencia del {formatChargeDate(row.paidOn)}</p><p className="wrap-anywhere text-sm text-primary">Referencia: {row.reference}</p><p className="wrap-anywhere text-sm text-primary">Motivo del envío: {row.reason}</p>{row.reviewReason&&(row.status==="REJECTED"?<div className="space-y-1 rounded-xl border border-danger/50 bg-danger-surface px-3 py-3 text-sm"><p className="font-semibold text-danger">Motivo del rechazo</p><p className="wrap-anywhere whitespace-pre-wrap text-primary">{row.reviewReason}</p><p className="text-xs text-primary">Revisado por {row.reviewer}</p></div>:<p className="wrap-anywhere text-sm text-primary">Decisión de {row.reviewer}: {row.reviewReason}</p>)}{!row.canReview&&<TransferReceiptDialog submissionId={row.id} actorId={actorId}/>}{row.canReview&&<ReviewTransfer submission={row} actorId={actorId}/>}</li>)}</ol>
  </section>;
}
export function ReviewTransfer({submission,actorId}:{submission:SubmissionDto;actorId:string}){
  const router=useRouter(),busy=useRef(false),form=useRef<HTMLFormElement>(null),[open,setOpen]=useState(false),[decision,setDecision]=useState<"APPROVED"|"REJECTED">("APPROVED"),[reason,setReason]=useState(""),[phase,setPhase]=useState("capture"),[message,setMessage]=useState(""),[command,setCommand]=useState<ReviewSubmissionCommand|null>(null),[result,setResult]=useState<Extract<SubmissionResult,{status:"CONFIRMED"}>|null>(null);
  const pending=phase==="sending",uncertain=phase==="uncertain"||phase==="retry";
  useUnsavedChangesWarning(pending||uncertain?"Hay una revisión pendiente de confirmar. Consulta su resultado antes de salir.":null);
  function review(event:FormEvent){event.preventDefault();const parsed=reviewSubmissionSchema.safeParse({operationId:crypto.randomUUID(),submissionId:submission.id,decision,reason});if(!parsed.success){setMessage("Indica el motivo de la decisión.");focusFormControl(form.current,"reason");return;}setCommand(parsed.data);setPhase("review");}
  async function send(consult=false){
    if(busy.current||!command)return;busy.current=true;setPhase("sending");setMessage("");
    try{
      const response:SubmissionResult=await(await fetch(`/api/billing/submissions/review${consult?"?consult=1":""}`,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(command)})).json();
      if(response.status==="CONFIRMED"){setResult(response);setPhase("confirmed");}
      else{
        setPhase(response.status==="NOT_APPLIED"?"retry":"uncertain");
        if(response.status==="REJECTED"){
          setMessage(paymentMessages[response.code]??"No se confirmó la decisión. Consulta el resultado oficial.");
          if(["CHARGE_SETTLED","OVERPAYMENT","CANCELLED_CHARGE","FUTURE_PAYMENT","INVALID_RECEIPT"].includes(response.code)){setPhase("capture");setCommand(null);}
          if(response.code==="SUBMISSION_REVIEWED")router.refresh();
        }
      }
    }catch{setPhase("uncertain");}finally{busy.current=false;}
  }
  return <><button type="button" className={`${secondary} ml-0 sm:ml-3`} onClick={()=>setOpen(true)}>Revisar comprobante</button><FormDialog open={open} title="Revisar transferencia" description="Comprueba el archivo y la referencia contra el movimiento bancario antes de decidir. Aprobar registrará el pago y reducirá la deuda."
    dirty={!!reason&&phase!=="confirmed"} pending={pending} uncertain={uncertain} dismissLabel={phase==="confirmed"?"Cerrar":"Cancelar"} onClose={why=>{setOpen(false);if(phase==="confirmed")router.refresh();if(why==="discard"){setReason("");setCommand(null);setPhase("capture");setMessage("");}}}
    footer={phase==="confirmed"?undefined:uncertain?<button type="button" className={primary} onClick={()=>void send(phase!=="retry")}>{phase==="retry"?"Reintentar la misma decisión":"Consultar decisión"}</button>:phase==="review"||pending?<><button type="button" className={secondary} disabled={pending} onClick={()=>setPhase("capture")}>Volver</button><button type="button" className={primary} disabled={pending} onClick={()=>void send()}>{decision==="APPROVED"?"Aprobar y registrar pago":"Rechazar comprobante"}</button></>:<button type="submit" form={`review-${submission.id}`} className={primary}>Revisar decisión</button>}>
      <div className="space-y-4"><ProcessSteps steps={["Comprobación","Decisión","Acuse"]} current={phase==="capture"?0:phase==="confirmed"?2:1}/><p className="font-semibold text-primary">{submission.recipient} · {formatChargeAmount(submission.amount,"MXN")}</p><p className="text-sm text-primary">{submission.season} · Referencia: {submission.reference}</p>{open&&phase!=="confirmed"&&<TransferReceiptPreview submissionId={submission.id} actorId={actorId}/>}
      {message&&<p role="alert" id={`review-error-${submission.id}`} className="text-sm text-danger">{message}</p>}{pending&&<p role="status" className="text-sm text-primary">Esperando acuse de la decisión…</p>}{uncertain&&<p role="status" className="text-sm text-primary">Conservamos tu decisión. Consulta el resultado antes de reenviar; cerrar no cancela una revisión enviada.</p>}
      {phase==="confirmed"&&result?<div role="status" className="space-y-2 text-primary"><h3 className="font-semibold">{submissionStatusLabels[result.submissionStatus]}</h3><p>Saldo oficial: {formatChargeAmount(result.balance,"MXN")}</p><p className="text-sm">La decisión y su responsable quedaron registrados.</p></div>:phase==="capture"?<form id={`review-${submission.id}`} ref={form} onSubmit={review} noValidate className="space-y-4"><div><label htmlFor={`decision-${submission.id}`} className="mb-1 block text-sm text-primary">Decisión</label><SelectField id={`decision-${submission.id}`} name="decision" value={decision} onValueChange={value=>setDecision(value as typeof decision)} searchable={false} options={[{value:"APPROVED",label:"Aprobar y registrar pago"},{value:"REJECTED",label:"Rechazar comprobante"}]}/></div><label className="block text-sm text-primary">Motivo de la decisión<textarea name="reason" required maxLength={2000} rows={3} placeholder={decision==="APPROVED"?"Ej. Importe y referencia cotejados con el movimiento bancario de la Liga…":"Ej. La referencia o el importe no coincide con el movimiento bancario…"} value={reason} onChange={e=>{setReason(e.target.value);setMessage("");}} className={input} aria-invalid={!!message||undefined} aria-describedby={message?`review-error-${submission.id}`:undefined}/></label></form>:<div className="space-y-2 text-sm text-primary"><p className="font-semibold">{decision==="APPROVED"?"Se registrará un pago por el importe presentado, sujeto al saldo vigente.":"Se conservará el comprobante rechazado y la deuda no cambiará."}</p><p className="wrap-anywhere">Motivo: {reason}</p></div>}</div>
    </FormDialog></>;
}
