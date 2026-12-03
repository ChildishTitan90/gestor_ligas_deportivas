"use client";
import { useRef,useState,type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { CreditCard,RotateCw } from "lucide-react";
import { FormDialog } from "@/components/ui/form-dialog";
import { ProcessSteps } from "@/components/ui/process-steps";
import { SelectField } from "@/components/ui/select-field";
import { useUnsavedChangesWarning } from "@/lib/use-unsaved-changes-warning";
import { chargeAmountSchema } from "../schemas";
import { formatChargeAmount } from "../presentation";
import type { ChargeDetail } from "../types";
import { demoCards as presets,type CardDemoCommand,type CardDemoResult } from "../card-demo-schemas";
import { paymentMessages } from "../payment-schemas";

const primary="primary-action min-h-12 rounded-xl px-5 py-3 text-sm font-semibold disabled:opacity-50";
const secondary="min-h-12 rounded-xl border border-border bg-surface px-4 py-2 text-sm font-semibold text-primary hover:bg-background disabled:opacity-50";
const input="mt-1 min-h-12 w-full rounded-xl border border-border bg-surface px-3 py-2 text-primary aria-invalid:border-danger";
const cents=(v:string)=>{const [w,d]=v.split('.');return BigInt(w)*BigInt(100)+BigInt(d);};

export function CardPaymentDemo({charge,actorId,blockedReason}:{charge:ChargeDetail;actorId:string;blockedReason?:string}){
  const router=useRouter();
  const [open,setOpen]=useState(false),[step,setStep]=useState(0),[saved,setSaved]=useState<string[]>([]),[cardId,setCardId]=useState(""),[adding,setAdding]=useState(false),[number,setNumber]=useState(""),[expiry,setExpiry]=useState(""),[cvv,setCvv]=useState(""),[back,setBack]=useState(false),[saveCard,setSaveCard]=useState(true);
  const [amount,setAmount]=useState(""),[result,setResult]=useState<Extract<CardDemoResult,{status:"CONFIRMED"}>|null>(null),[message,setMessage]=useState(""),[busy,setBusy]=useState(false),[intent,setIntent]=useState<CardDemoCommand|null>(null),[recovery,setRecovery]=useState<""|"uncertain"|"retry">("");
  const locked=useRef(false),amountInput=useRef<HTMLInputElement>(null),status=useRef<HTMLDivElement>(null);
  const cardKey=`billing-demo-cards:${actorId}`;
  const selected=presets.find(card=>card.id===cardId),typed=presets.find(card=>card.number===number.replace(/\s/g,""));
  const balance=charge.demoPayment?.balance??charge.payment!.balance;
  useUnsavedChangesWarning(recovery||open&&(adding||step===1||busy)?"Hay un pago simulado pendiente. Consulta su resultado antes de salir; el acuse compartido puede haberse guardado.":null);
  function load(){
    if(recovery||busy){setOpen(true);return;}
    if(blockedReason)return;
    setMessage("");setStep(0);setResult(null);setIntent(null);setAdding(false);setNumber("");setExpiry("");setCvv("");setBack(false);
    try{
      const cards:unknown=JSON.parse(localStorage.getItem(cardKey)??"[]");const safe=Array.isArray(cards)?cards.filter(id=>presets.some(p=>p.id===id)):[];setSaved(safe);setCardId(safe[0]??"");
    }catch{setSaved([]);setCardId("");setMessage("El navegador no pudo recuperar las tarjetas de ejemplo. Puedes continuar sin guardarlas.");}
    setAmount(balance);setOpen(true);
  }
  function useCard(event:FormEvent){
    event.preventDefault();
    if(!typed||expiry!=="12/30"||cvv!=="123"){setMessage("Usa exclusivamente los datos ficticios indicados: una tarjeta de ejemplo, vencimiento 12/30 y CVV 123.");return;}
    setCardId(typed.id);
    if(saveCard){const next=[...new Set([...saved,typed.id])];try{localStorage.setItem(cardKey,JSON.stringify(next));setSaved(next);}catch{setMessage("La tarjeta de ejemplo se usará una vez; el navegador no permitió guardarla.");}}
    setAdding(false);setNumber("");setExpiry("");setCvv("");setBack(false);
  }
  function review(event:FormEvent){event.preventDefault();if(locked.current||recovery)return;if(blockedReason){setMessage(blockedReason);return;}const parsed=chargeAmountSchema.safeParse(amount);if(!selected||!parsed.success||cents(parsed.success?parsed.data:"0.00")>cents(balance)){setMessage("Elige una tarjeta ficticia y un importe positivo hasta el saldo de demostración.");amountInput.current?.focus();return;}setAmount(parsed.data);setIntent({operationId:crypto.randomUUID(),chargeId:charge.id,amount:parsed.data,cardId:selected.id});setMessage("");setStep(1);}
  async function simulate(consult=false){
    if(!consult&&blockedReason&&!recovery){setMessage(blockedReason);return;}
    if(locked.current||!intent)return;locked.current=true;setBusy(true);setMessage("");
    try{
      const response:CardDemoResult=await(await fetch(`/api/billing/card-demo${consult?"?consult=1":""}`,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(intent)})).json();
      if(response.status==="CONFIRMED"){setResult(response);setRecovery("");setStep(2);router.refresh();requestAnimationFrame(()=>status.current?.focus());}
      else if(response.status==="REJECTED"&&["OVERPAYMENT","CANCELLED_CHARGE","TRANSFER_PENDING"].includes(response.code)){setRecovery("");setStep(0);setIntent(null);setMessage(paymentMessages[response.code]);router.refresh();}
      else{setRecovery(response.status==="NOT_APPLIED"?"retry":"uncertain");if(response.status==="REJECTED")setMessage(paymentMessages[response.code]??"No se confirmó el resultado de demostración.");}
    }catch{setRecovery("uncertain");}finally{setBusy(false);locked.current=false;}
  }
  return <>{(balance!=="0.00"||recovery||busy||open)&&<button type="button" className={secondary} disabled={(balance==="0.00"||!!blockedReason)&&!recovery&&!busy} onClick={load}>{recovery?"Consultar pago pendiente":"Pagar con tarjeta"}</button>}
    <FormDialog open={open} title="Pago con tarjeta" description="Selecciona una tarjeta, revisa el importe y confirma el pago."
      dirty={adding||step===1} pending={busy} uncertain={!!recovery} dismissLabel={step===2?"Cerrar":"Cancelar"} onClose={()=>{setOpen(false);setNumber("");setExpiry("");setCvv("");setBack(false);}}
      footer={recovery?<button type="button" disabled={busy} className={primary} onClick={()=>void simulate(recovery!=="retry")}>{recovery==="retry"?"Reintentar el mismo pago":"Consultar resultado"}</button>:adding?<button type="submit" form="demo-card-form" className={primary}>Usar tarjeta</button>:step===0?<button type="submit" form="demo-checkout-form" className={primary}>Revisar pago</button>:step===1?<><button type="button" disabled={busy} className={secondary} onClick={()=>setStep(0)}>Volver</button><button type="button" disabled={busy} className={primary} onClick={()=>void simulate()}>{busy?"Confirmando pago…":"Pagar"}</button></>:undefined}>
      <div className="space-y-5"><div className="flex flex-wrap items-center gap-2 text-xs text-muted"><span className="rounded-full border border-border bg-soft px-2 py-1 font-medium">Modo de pruebas</span><span>No se realizarán cobros reales.</span></div><ProcessSteps steps={["Método","Revisión","Resultado"]} current={step}/><p className="wrap-anywhere text-sm font-semibold text-primary">{charge.recipient.name} · {charge.season.name}</p>
        <p className="text-sm text-primary">Saldo pendiente: <strong className="tabular-nums">{formatChargeAmount(balance,"MXN")}</strong></p>
        {message&&<p role="alert" id="demo-card-error" className="text-sm text-danger">{message}</p>}
        {recovery&&<p role="status" className="text-sm text-primary">{recovery==="retry"?"Aún no se confirmó este pago simulado. Puedes reenviar la misma intención.":"El resultado puede haberse guardado. Consulta antes de reenviar; no inicies otro pago para sustituirlo."}</p>}
        {step===0&&<>
          {!adding?<form id="demo-checkout-form" onSubmit={review} noValidate autoComplete="off" className="space-y-4"><div><label htmlFor="demo-saved-card" className="mb-1 block text-sm text-primary">Tarjeta</label><SelectField id="demo-saved-card" name="card" value={cardId} onValueChange={setCardId} placeholder="Selecciona una tarjeta" options={[...new Set([...saved,cardId].filter(Boolean))].map(id=>presets.find(card=>card.id===id)!).filter(Boolean).map(card=>({value:card.id,label:`${card.brand} ${card.kind} · •••• ${card.last4}`}))}/></div>
            <button type="button" className={secondary} onClick={()=>{setAdding(true);setMessage("");}}>Agregar tarjeta</button>
            <label className="block text-sm text-primary">Importe a pagar (MXN)<input ref={amountInput} className={input} name="amount" value={amount} onChange={e=>{setAmount(e.target.value);setMessage("");}} inputMode="decimal" required aria-invalid={!!message||undefined} aria-describedby={message?"demo-card-error":undefined}/></label>
          </form>:<>
            <div className="payment-demo-card-scene" aria-hidden="true"><div className="ine-guide-card payment-demo-card" data-back={back}>
              <div className="ine-guide-face payment-demo-card-front"><div className="flex items-center justify-between gap-3"><CreditCard size={29}/><span className="text-sm font-semibold">{typed?.brand??"Tarjeta de ejemplo"}</span></div><p className="font-mono text-base tracking-wide tabular-nums sm:text-xl">{number?number.replace(/\s/g,"").replace(/(.{4})/g,"$1 ").trim():"•••• •••• •••• ••••"}</p><div className="flex justify-between text-xs"><span>DEMOSTRACIÓN</span><span>Vence {expiry||"MM/AA"}</span></div></div>
              <div className="ine-guide-face ine-guide-back payment-demo-card-reverse"><div className="ine-guide-stripe"/><div className="flex items-center justify-end gap-3 text-sm"><span>CVV</span><span className="rounded-md border border-border bg-background px-4 py-2 font-mono">{cvv?"•".repeat(cvv.length):"•••"}</span></div><p className="text-xs">Datos ficticios. El CVV no se guarda.</p></div>
            </div></div>
            <p className="flex items-center gap-2 text-xs text-muted"><RotateCw size={15} aria-hidden="true"/>La tarjeta gira al enfocar el CVV.</p>
            <details className="text-xs text-muted"><summary className="cursor-pointer py-2">Datos de prueba</summary><p>Usa <strong>4242 4242 4242 4242</strong> (crédito) o <strong>5555 5555 5555 4444</strong> (débito), fecha <strong>12/30</strong> y CVV <strong>123</strong>. No introduzcas datos reales.</p></details>
            <form id="demo-card-form" onSubmit={useCard} autoComplete="off" noValidate className="space-y-4">
              <label className="block text-sm text-primary">Número de tarjeta<input name="demo-number" className={input} inputMode="numeric" autoComplete="off" maxLength={19} value={number} onFocus={()=>setBack(false)} onChange={e=>{setNumber(e.target.value.replace(/\D/g,"").slice(0,16).replace(/(.{4})/g,"$1 ").trim());setMessage("");}} aria-describedby="demo-card-privacy"/></label>
              <div className="grid grid-cols-2 gap-4"><label className="text-sm text-primary">Vencimiento<input name="demo-expiry" className={input} inputMode="numeric" placeholder="MM/AA…" maxLength={5} value={expiry} onFocus={()=>setBack(false)} onChange={e=>{const v=e.target.value.replace(/\D/g,"").slice(0,4);setExpiry(v.length>2?v.slice(0,2)+"/"+v.slice(2):v);}}/></label><label className="text-sm text-primary">Código de seguridad (CVV)<input name="demo-cvv" className={input} type="password" inputMode="numeric" autoComplete="off" maxLength={3} value={cvv} onFocus={()=>setBack(true)} onBlur={()=>setBack(false)} onChange={e=>setCvv(e.target.value.replace(/\D/g,"").slice(0,3))}/></label></div>
              <label className="flex min-h-12 items-center gap-3 text-sm text-primary"><input type="checkbox" checked={saveCard} onChange={e=>setSaveCard(e.target.checked)}/>Guardar tarjeta para próximos pagos</label><p id="demo-card-privacy" className="text-xs text-muted">En este entorno solo se guarda una referencia de prueba en este navegador y cuenta. El número y el CVV no se envían ni se almacenan.</p>
              <button type="button" className={secondary} onClick={()=>{setAdding(false);setNumber("");setExpiry("");setCvv("");setBack(false);}}>Volver a métodos</button>
            </form>
          </>}
          {saved.length>0&&<button type="button" className="min-h-11 text-sm text-primary underline" onClick={()=>{try{localStorage.removeItem(cardKey);setSaved([]);setCardId("");}catch{setMessage("El navegador no permitió quitar las tarjetas de ejemplo.");}}}>Quitar tarjetas guardadas</button>}
        </>}
        {step===1&&intent&&<div className="space-y-3 text-sm text-primary"><h3 className="font-semibold">Revisa tu pago</h3><p>Tarjeta: {selected?.brand} {selected?.kind} · •••• {selected?.last4}</p><p>Importe: {formatChargeAmount(intent.amount,"MXN")}</p><p>Confirma para registrar la operación y actualizar el saldo.</p></div>}
        {step===2&&result&&<div ref={status} tabIndex={-1} role="status" className="space-y-3 text-primary"><h3 className="text-lg font-semibold">Pago aprobado</h3><p className="text-sm">Tesorería ya puede consultar el pago de tu club.</p><p className="text-sm">Saldo pendiente: {formatChargeAmount(result.currentBalance,"MXN")}</p><p className="wrap-anywhere text-xs">Folio: {result.receipt.operationId}</p></div>}
      </div>
    </FormDialog></>;
}
