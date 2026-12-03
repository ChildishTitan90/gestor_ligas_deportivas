"use client";

import { useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { FormDialog } from "@/components/ui/form-dialog";
import { SelectField } from "@/components/ui/select-field";
import { ProcessSteps } from "@/components/ui/process-steps";
import { focusFormControl } from "@/components/ui/focus-form-control";
import { useUnsavedChangesWarning } from "@/lib/use-unsaved-changes-warning";
import { paymentCommandSchema, paymentMessages, paymentMethodLabels, type PaymentCommand, type PaymentMovement, type PaymentResult, type PaymentWorkspaceData } from "../payment-schemas";
import { chargeConceptLabels } from "../schemas";
import { formatChargeAmount, formatChargeDate, formatChargePeriod, formatChargeTime } from "../presentation";
import type { ChargeDetail } from "../types";

const inputClass = "mt-1 min-h-12 w-full rounded-xl border border-border bg-surface px-3 py-2 text-primary aria-invalid:border-danger";
const secondary = "min-h-12 rounded-xl border border-border bg-surface px-4 py-2 text-sm font-semibold text-primary hover:bg-background disabled:opacity-50";
const primary = "primary-action min-h-12 rounded-xl px-5 py-3 text-sm font-semibold disabled:opacity-50";
const zero = BigInt(0), hundred = BigInt(100);
const cents = (value: string) => { const [whole, fraction] = value.replace(/^-/, "").split("."); return (value.startsWith("-") ? -BigInt(1) : BigInt(1)) * (BigInt(whole) * hundred + BigInt(fraction)); };
const decimal = (value: bigint) => `${value < zero ? "-" : ""}${(value < zero ? -value : value) / hundred}.${((value < zero ? -value : value) % hundred).toString().padStart(2, "0")}`;
const titles = { REGISTER: "Registrar pago", REVERSE: "Revertir pago", REPLACE: "Reemplazar pago" };
const initialFields = () => ({ amount: "", paidOn: "", method: "CASH" as "CASH" | "TRANSFER", externalReference: "", reason: "" });

export function PaymentWorkspace({ charge, workspace }: { charge: ChargeDetail; workspace: PaymentWorkspaceData }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [action, setAction] = useState<PaymentCommand["action"]>("REGISTER");
  const [original, setOriginal] = useState<PaymentMovement | null>(null);
  const [fields, setFields] = useState(initialFields);
  const [file, setFile] = useState<File | null>(null);
  const [intent, setIntent] = useState<PaymentCommand | null>(null);
  const [phase, setPhase] = useState<"capture" | "review" | "uploading" | "sending" | "checking" | "uncertain" | "retry" | "confirmed">("capture");
  const [result, setResult] = useState<Extract<PaymentResult, { status: "CONFIRMED" }> | null>(null);
  const [message, setMessage] = useState("");
  const [invalid, setInvalid] = useState("");
  const [dirty, setDirty] = useState(false);
  const busy = useRef(false);
  const financialSent = useRef(false);
  const form = useRef<HTMLFormElement>(null);
  const status = useRef<HTMLDivElement>(null);
  const reviewTitle = useRef<HTMLHeadingElement>(null);
  const pending = ["uploading", "sending", "checking"].includes(phase);
  const uncertain = phase === "uncertain" || phase === "retry";
  const balance = charge.demoPayment?.balance ?? charge.payment?.balance ?? "0.00";
  const confirmedMovement = result && workspace.movements.find(payment => payment.id === result.receipt.paymentId);
  // El acuse puede llegar antes que router.refresh(). No iniciar otra captura
  // con el saldo anterior mientras el detalle incorpora ese movimiento.
  const refreshing = !!result && (!confirmedMovement || (result.receipt.action === "REVERSE" && !confirmedMovement.reversal));
  const fieldError = (name: string) => ({ "aria-invalid": invalid === name || undefined, "aria-describedby": invalid === name ? "payment-error" : undefined });
  const money = (amount: string) => formatChargeAmount(amount, charge.currency);
  useUnsavedChangesWarning(dirty || pending || uncertain ? "Hay una captura de pago pendiente. Salir pierde los datos de esta pantalla; una solicitud enviada puede haberse aplicado. Consulta su resultado antes de salir." : null);

  function start(next: PaymentCommand["action"], payment: PaymentMovement | null = null) {
    if (refreshing) return;
    if (dirty || uncertain || pending) { setOpen(true); return; }
    setAction(next); setOriginal(payment); setFields(initialFields()); setFile(null); setIntent(null);
    financialSent.current = false;
    setResult(null); setPhase("capture"); setMessage(""); setInvalid(""); setOpen(true);
  }
  function update(name: keyof typeof fields, value: string) {
    setFields(current => ({ ...current, [name]: value })); setDirty(true); setMessage(""); setInvalid(""); setIntent(null);
  }
  function focusStatus() { requestAnimationFrame(() => status.current?.focus()); }
  function accept(response: PaymentResult) {
    if (response.status === "CONFIRMED") {
      setResult(response); setPhase("confirmed"); setDirty(false); router.refresh();
    } else if (response.status === "REJECTED") {
      setMessage(paymentMessages[response.code] ?? "No se autorizó el movimiento. Conserva tu captura y consulta el cargo.");
      // Los rechazos de negocio están cercados en el servidor. La pérdida de
      // sesión/permiso o una clave en conflicto no acredita el estado del envío.
      if (["FORBIDDEN", "UNAUTHENTICATED", "MFA_REQUIRED", "PASSWORD_CHANGE_REQUIRED", "OPERATION_KEY_REUSED", "CONTEXT_CHANGED"].includes(response.code)) { setPhase("uncertain"); focusStatus(); }
      else {
        setPhase("capture"); setIntent(null); financialSent.current = false;
        const field = ({ OVERPAYMENT: "amount", FUTURE_PAYMENT: "paidOn", INVALID_RECEIPT: "receipt", INVALID_FILE: "receipt", FILE_TOO_LARGE: "receipt" } as Record<string, string>)[response.code];
        if (field) { setInvalid(field); requestAnimationFrame(() => focusFormControl(form.current, field)); }
        else focusStatus();
        if (["BALANCE_CHANGED","CHARGE_SETTLED","SEASON_CLOSED"].includes(response.code)) router.refresh();
      }
    } else setPhase(response.status === "NOT_APPLIED" ? "retry" : "uncertain");
    if (response.status !== "REJECTED") focusStatus();
  }
  async function send(command: PaymentCommand, consult = false) {
    if (busy.current) return;
    busy.current = true; setMessage(""); setPhase(consult ? "checking" : command.action === "REVERSE" ? "sending" : "uploading");
    try {
      if (!consult && command.action !== "REVERSE") {
        if (!file) { setPhase("uncertain"); setMessage("Conserva esta solicitud y consulta su resultado. Para reenviarla se necesita el comprobante original."); return; }
        const data = new FormData();
        data.set("operationId", command.operationId); data.set("chargeId", command.chargeId); data.set("action", command.action); data.set("file", file);
        const upload = await fetch("/api/billing/payments/receipts", { method: "POST", body: data });
        const proof = await upload.json();
        if (!upload.ok || proof.fileId !== command.operationId) {
          // Un rechazo del upload no concilia un envío financiero anterior.
          accept(financialSent.current ? { status: "UNCERTAIN" } : proof.status ? proof : { status: "UNCERTAIN" }); return;
        }
        setPhase("sending");
      }
      if (!consult) financialSent.current = true;
      const response = await fetch(`/api/billing/payments${consult ? "/operation" : ""}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(command) });
      accept(await response.json());
    } catch { setPhase("uncertain"); focusStatus(); }
    finally { busy.current = false; }
  }
  function review(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending || uncertain) return;
    const operationId = crypto.randomUUID();
    const parsed = paymentCommandSchema.safeParse({ action, operationId, chargeId: charge.id, expectedBalance: balance,
      reason: fields.reason, ...(action === "REGISTER" ? {} : { paymentId: original?.id }),
      ...(action === "REVERSE" ? {} : { payment: { amount: fields.amount, paidOn: fields.paidOn, method: fields.method,
        externalReference: fields.externalReference, receiptFileId: operationId } }),
    });
    const firstIssue = !parsed.success ? ["amount", "paidOn", "method", "externalReference", "receiptFileId", "reason"]
      .map(name => parsed.error.issues.find(issue => issue.path.at(-1) === name)).find(Boolean) ?? parsed.error.issues[0] : null;
    let issue = firstIssue ? { text: firstIssue.message, field: String(firstIssue.path.at(-1)) } : null;
    if (!issue && action !== "REVERSE" && (!file || !["application/pdf", "image/jpeg", "image/png"].includes(file.type) || file.size > 10 * 1024 * 1024 || file.size === 0)) issue = { text: "Adjunta un comprobante PDF, JPG o PNG de hasta 10 MiB.", field: "receipt" };
    if (!issue && parsed.success && parsed.data.action !== "REVERSE") {
      const available = cents(balance) + (original ? cents(original.amount) : zero);
      if (cents(parsed.data.payment.amount) > available) issue = { text: paymentMessages.OVERPAYMENT, field: "amount" };
    }
    if (issue || !parsed.success) {
      setMessage(issue?.text ?? paymentMessages.INVALID_INPUT); setInvalid(issue?.field ?? "");
      focusFormControl(form.current, issue?.field ?? "amount"); return;
    }
    setIntent(parsed.data); setPhase("review"); setMessage(""); setInvalid("");
    requestAnimationFrame(() => reviewTitle.current?.focus());
  }
  const preview = intent ? decimal(cents(intent.expectedBalance) + (original ? cents(original.amount) : zero) - (intent.action !== "REVERSE" ? cents(intent.payment.amount) : zero)) : null;
  const resume = pending || uncertain || dirty;
  if (!open && !resume && !workspace.canRegister && (!workspace.canInspect || !workspace.movements.length)) return null;
  return <section aria-labelledby="payment-movements" className="rounded-2xl border border-border bg-surface p-5 sm:p-6">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0"><h2 id="payment-movements" className="text-lg font-semibold text-primary">{workspace.movements.length ? "Movimientos de pago" : "Registrar un pago"}</h2></div>
      {resume ? <button className={primary} type="button" onClick={() => setOpen(true)}>Retomar solicitud de pago</button>
        : workspace.canRegister && cents(balance) > zero && <button className={primary} disabled={refreshing} type="button" onClick={() => start("REGISTER")}>Registrar pago</button>}
    </div>
    {refreshing && <p role="status" className="mt-3 text-sm text-muted">Actualizando los movimientos y el saldo del detalle… <button type="button" className="min-h-11 font-semibold text-primary underline" onClick={() => router.refresh()}>Actualizar detalle</button></p>}
    {workspace.correctionBlockedReason && <p className="mt-3 text-sm text-muted">{workspace.correctionBlockedReason}</p>}
    {!workspace.canInspect ? null
      : !workspace.movements.length ? <p className="mt-4 text-sm text-muted">{charge.demoPayment?"Consulta la operación en el historial de tarjeta.":"Todavía no hay pagos registrados. Crear el cargo no acredita un pago."}</p>
      : <ol role="list" className="mt-4 divide-y divide-border">{workspace.movements.map(payment => <li id={`payment-${payment.id}`} key={payment.id} className="space-y-3 py-4 first:pt-0 last:pb-0">
        <div className="flex flex-wrap justify-between gap-2"><h3 className="font-semibold text-primary tabular-nums">{money(payment.amount)} · {payment.reversal ? "Revertido" : "Vigente"}</h3>
          <span className="text-sm text-muted">Fecha efectiva: {formatChargeDate(payment.paidOn)}</span></div>
        <p className="text-sm text-primary">{paymentMethodLabels[payment.method as keyof typeof paymentMethodLabels] ?? "Otro (histórico)"}{payment.externalReference ? ` · Referencia: ${payment.externalReference}` : ""}</p>
        <p className="wrap-anywhere text-sm text-muted">Folio: {payment.referenceNumber}</p>
        <p className="text-sm text-muted">Registrado por {payment.actor} · {formatChargeTime(payment.recordedAt)}</p>
        <p className="wrap-anywhere text-sm text-primary">Motivo: {payment.reason}</p>
        {payment.replacesPaymentId && <a href={`#payment-${payment.replacesPaymentId}`} className="inline-flex min-h-11 items-center text-sm font-semibold text-primary underline">Consultar pago original reemplazado</a>}
        {payment.reversal && <div className="rounded-xl border border-border bg-soft px-3 py-2 text-sm text-primary"><p>Revertido por {payment.reversal.actor} · {formatChargeTime(payment.reversal.at)}</p><p className="mt-1 wrap-anywhere">Motivo: {payment.reversal.reason}</p></div>}
        <div className="flex flex-wrap gap-3">
          {payment.hasReceipt ? <a className={`${secondary} inline-flex items-center`} href={`/api/billing/payments/${payment.id}/receipt`} target="_blank" rel="noopener noreferrer">Descargar comprobante privado<span className="sr-only"> (nueva pestaña)</span></a> : <p className="text-sm text-muted">Movimiento histórico sin comprobante.</p>}
          {workspace.canCorrect && !payment.reversal && <><button type="button" disabled={resume || refreshing} className={secondary} onClick={() => start("REVERSE", payment)}>Revertir pago</button><button type="button" disabled={resume || refreshing} className={secondary} onClick={() => start("REPLACE", payment)}>Reemplazar pago</button></>}
        </div>
      </li>)}</ol>}
    <FormDialog open={open} title={titles[action]} description="Revisa el cargo y el saldo antes de confirmar. La captura se conserva en esta pantalla hasta cerrar o salir."
      dirty={dirty && phase !== "confirmed"} pending={pending} uncertain={uncertain} dismissLabel={phase === "confirmed" ? "Cerrar" : "Cancelar"}
      onClose={reason => { setOpen(false); if (reason === "discard") { setDirty(false); setFile(null); setIntent(null); setFields(initialFields()); setPhase("capture"); setMessage(""); } }}
      footer={phase === "confirmed" ? undefined : uncertain ? <button type="button" className={primary} onClick={() => intent && void send(intent, phase !== "retry")}>{phase === "retry" ? "Reenviar la misma solicitud" : "Consultar resultado"}</button>
        : phase === "review" || pending ? <><button type="button" disabled={pending} className={secondary} onClick={() => { setPhase("capture"); requestAnimationFrame(() => focusFormControl(form.current, "reason")); }}>Volver a captura</button><button type="button" disabled={pending} className={primary} onClick={() => intent && void send(intent)}>{titles[action]}</button></>
          : <button type="submit" form="payment-form" className={primary}>Revisar {action === "REVERSE" ? "reversión" : "pago"}</button>}>
      <div className="space-y-4">
        <ProcessSteps steps={["Captura", "Revisión", "Acuse"]} current={phase === "capture" ? 0 : phase === "confirmed" ? 2 : 1} />
        <div className="space-y-1 text-sm text-primary"><p className="wrap-anywhere font-semibold">{charge.recipient.name} · {chargeConceptLabels[charge.concept]}</p><p>{charge.season.league} · {charge.season.name}</p><p>Periodo: {formatChargePeriod(charge.periodStart, charge.periodEnd)}</p><p>Cargo: {money(charge.amount)} · Pagos vigentes: {money(charge.payment?.paid ?? "0.00")}</p><p>Saldo al consultar: <strong className="tabular-nums">{money(balance)}</strong></p></div>
        {original && <p className="wrap-anywhere rounded-xl border border-border bg-soft px-3 py-2 text-sm text-primary">Pago original: {money(original.amount)} · {original.referenceNumber}. Se conservarán su autor y comprobante. La reversión no realiza una devolución bancaria.</p>}
        <div ref={status} tabIndex={-1} className="space-y-2 rounded-lg focus-visible:outline-2 focus-visible:outline-accent" role={message ? "alert" : "status"}>
          {message && <p id="payment-error" className="text-sm text-danger">{message}</p>}
          {pending && <p className="text-sm text-primary">{phase === "uploading" ? "Verificando comprobante privado… Todavía no hay acuse del pago." : phase === "checking" ? "Consultando el resultado oficial…" : "Registrando el movimiento… Espera el acuse del servidor."}</p>}
          {uncertain && <><p className="font-semibold text-primary">{phase === "retry" ? "La solicitud aún no se aplicó" : "Resultado pendiente de confirmar"}</p><p className="text-sm text-primary">{phase === "retry" ? "Puedes reenviar estos mismos datos. El servidor conserva la intención para impedir duplicados." : "El movimiento puede haberse aplicado. Consulta su resultado antes de reenviar; no cambies los datos ni registres otro pago para sustituir este intento."}</p><p className="wrap-anywhere text-xs text-muted">Solicitud: {intent?.operationId}</p></>}
        </div>
        {phase === "confirmed" && result ? <div className="space-y-3" role="status"><h3 className="font-semibold text-positive">{action === "REVERSE" ? "Reversión confirmada" : action === "REPLACE" ? "Reemplazo confirmado" : "Pago registrado y confirmado"}</h3>
          <p className="wrap-anywhere text-sm text-primary">Folio: {result.receipt.referenceNumber}</p><p className="text-sm text-primary">{charge.demoPayment?"Saldo de demostración al confirmar":"Saldo oficial al confirmar"}: <strong>{money(result.receipt.balanceAfter)}</strong></p>
          {result.currentBalance !== result.receipt.balanceAfter && <p className="text-sm text-primary">Hay movimientos posteriores. Saldo actual: {money(result.currentBalance)}.</p>}
          <p className="text-sm text-muted">Cierra para consultar los movimientos y su comprobante en este detalle.</p></div>
          : phase === "capture" ? <form ref={form} id="payment-form" onSubmit={review} noValidate autoComplete="off" className="space-y-4">
            {action !== "REVERSE" && <>
              <div className="grid gap-4 sm:grid-cols-2"><label className="text-sm text-primary">Importe (MXN)<input className={inputClass} name="amount" inputMode="decimal" required placeholder="Ej. 125.50…" value={fields.amount} onChange={event => update("amount", event.target.value)} {...fieldError("amount")} /></label>
                <label className="text-sm text-primary">Fecha efectiva del pago<input className={inputClass} name="paidOn" type="date" required value={fields.paidOn} onChange={event => update("paidOn", event.target.value)} {...fieldError("paidOn")} /></label></div>
              <div><label htmlFor="payment-method" className="mb-1 block text-sm text-primary">Método</label><SelectField id="payment-method" name="method" value={fields.method} onValueChange={value => update("method", value)} options={Object.entries(paymentMethodLabels).map(([value, label]) => ({ value, label }))} searchable={false} required /></div>
              <label className="block text-sm text-primary">Referencia {fields.method === "TRANSFER" ? "de la transferencia (obligatoria)" : "externa (opcional)"}<input className={inputClass} name="externalReference" maxLength={200} spellCheck={false} value={fields.externalReference} onChange={event => update("externalReference", event.target.value)} required={fields.method === "TRANSFER"} {...fieldError("externalReference")} /></label>
              <div><label htmlFor="payment-receipt" className="block text-sm text-primary">Comprobante privado (obligatorio)</label><input id="payment-receipt" className={`${inputClass} file:mr-3 file:rounded-lg file:border-0 file:bg-background file:px-3 file:py-2 file:text-primary`} name="receipt" type="file" accept="application/pdf,image/jpeg,image/png" required aria-describedby={invalid === "receipt" ? "payment-file-help payment-error" : "payment-file-help"} aria-invalid={invalid === "receipt" || undefined} onChange={event => { setFile(event.target.files?.[0] ?? null); setDirty(true); setIntent(null); setInvalid(""); setMessage(""); }} />
                <p id="payment-file-help" className="mt-1 text-xs text-muted">PDF sin cifrado, JPG o PNG · hasta 10 MiB. Solo Tesorería autorizada puede consultarlo.</p>{file && <p className="mt-1 wrap-anywhere text-sm text-primary">Seleccionado: {file.name}. {""}Aún no acredita un pago.</p>}</div>
            </>}
            <label className="block text-sm text-primary">Motivo {action === "REGISTER" ? "del registro" : "de la corrección"}<textarea name="reason" required rows={2} maxLength={2000} className={inputClass} value={fields.reason} onChange={event => update("reason", event.target.value)} {...fieldError("reason")} /></label>
          </form> : intent && phase !== "confirmed" ? <div className="space-y-3 text-sm text-primary"><h3 ref={reviewTitle} tabIndex={-1} className="font-semibold focus-visible:outline-2 focus-visible:outline-accent">Revisa antes de confirmar</h3>
            {intent.action !== "REVERSE" && <dl className="grid grid-cols-2 gap-3"><div><dt className="text-muted">Pago a registrar</dt><dd className="mt-1 font-semibold tabular-nums">{money(intent.payment.amount)}</dd></div><div><dt className="text-muted">Fecha efectiva</dt><dd className="mt-1">{formatChargeDate(intent.payment.paidOn)}</dd></div><div><dt className="text-muted">Método</dt><dd className="mt-1">{paymentMethodLabels[intent.payment.method]}</dd></div><div className="min-w-0"><dt className="text-muted">Referencia externa</dt><dd className="mt-1 wrap-anywhere">{intent.payment.externalReference || "Sin referencia externa"}</dd></div><div className="col-span-2 min-w-0"><dt className="text-muted">Comprobante por verificar</dt><dd className="mt-1 wrap-anywhere">{file?.name}</dd></div></dl>}
            <p className="wrap-anywhere">Motivo: {intent.reason}</p><p className="rounded-xl border border-border bg-soft px-3 py-3">Saldo estimado después del movimiento: <strong className="tabular-nums">{preview && money(preview)}</strong>. El servidor lo recalculará al confirmar.</p>
          </div> : null}
      </div>
    </FormDialog>
  </section>;
}
