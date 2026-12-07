"use client";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { submitCaseDecision, checkCaseDecision } from "../decision-actions";
import { caseErrorMessages, type CaseDecisionInput } from "../case-contract";

export function CaseDecisionForm({ caseId, version, proposalToken, modification, referralKind }: { caseId: string; version: number; proposalToken: string; referralKind?: "FINE" | "TEAM_WITHDRAWAL"; modification?: { min: number; max: number; originalQuantity: number; unit: string } | null }) {
  const router = useRouter();
  const [reason, setReason] = useState("");
  const [action, setAction] = useState<"validate" | "reject" | "modify">("validate");
  const [quantity, setQuantity] = useState("");
  const [state, setState] = useState<"idle" | "sending" | "uncertain" | "done" | "stale">("idle");
  const [message, setMessage] = useState("");
  const pending = useRef<CaseDecisionInput | null>(null);
  const busy = useRef(false);
  useEffect(() => {
    if (state === "done" || (!reason && !quantity && action === "validate" && state === "idle")) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [reason, quantity, action, state]);
  async function send() {
    if (busy.current || state === "done" || state === "stale") return;
    if (!reason.trim()) { setMessage("Escribe el motivo de tu decisión."); return; }
    if (!pending.current && action === "modify" && (!modification || !quantity.trim() || !Number.isInteger(Number(quantity)) || Number(quantity) < modification.min || Number(quantity) > modification.max || Number(quantity) === modification.originalQuantity)) {
      setMessage(caseErrorMessages.MODIFICATION_INVALID); document.getElementById("decision-quantity")?.focus(); return;
    }
    busy.current = true;
    pending.current ??= { operationId: crypto.randomUUID(), caseId, expectedVersion: version, proposalToken, action, reason: reason.trim(), ...(action === "modify" ? { quantity: Number(quantity) } : {}) };
    setState("sending"); setMessage("Enviando decisión. Espera el acuse del servidor.");
    try {
      const result = await submitCaseDecision(pending.current);
      if (result.ok) { setState("done"); setMessage(`Decisión registrada. Acuse: ${result.rulingId}${result.referral ? `. Referencia: ${result.referral.reference}. Pendiente del procedimiento correspondiente.` : ""}`); router.refresh(); }
      else {
        setMessage(caseErrorMessages[result.code] ?? "No se pudo registrar la decisión.");
        if (result.code === "UNCERTAIN") setState("uncertain");
        else { pending.current = null; setState(["STALE", "CLOSED", "FORBIDDEN"].includes(result.code) ? "stale" : "idle"); }
      }
    } catch { setState("uncertain"); setMessage(caseErrorMessages.UNCERTAIN); }
    finally { busy.current = false; }
  }
  async function check() {
    if (busy.current || !pending.current) return;
    busy.current = true;
    try {
      const result = await checkCaseDecision(caseId, pending.current.operationId);
      if (result.ok && result.receipt) { setState("done"); setMessage(`Decisión registrada. Acuse: ${result.receipt.rulingId}${result.receipt.referral ? `. Referencia: ${result.receipt.referral.reference}. Pendiente del procedimiento correspondiente.` : ""}`); router.refresh(); }
      else setMessage(result.ok ? "Todavía no hay acuse para este envío. Puedes reintentar el mismo contenido." : caseErrorMessages[result.code]);
    } catch { setMessage(caseErrorMessages.UNCERTAIN); }
    finally { busy.current = false; }
  }
  return <form className="space-y-4" onSubmit={event => { event.preventDefault(); void send(); }}>
    <fieldset disabled={state !== "idle"} className="space-y-3">
      <legend className="font-semibold">Decisión de la Comisión</legend>
      {referralKind && <p role="note">{referralKind === "FINE" ? "Se registra la multa y su referencia para Tesorería. No se crea el cargo ni se registra un pago." : "Se registra la resolución y su referencia para revisar la baja deportiva. No se da de baja al equipo ni se modifican partidos."}</p>}
      <label className="flex min-h-11 items-center gap-3"><input type="radio" name="decision" checked={action === "validate"} onChange={() => setAction("validate")} />{referralKind ? "Validar resolución y generar referencia pendiente" : "Validar y aplicar la consecuencia propuesta"}</label>
      <label className="flex min-h-11 items-center gap-3"><input type="radio" name="decision" checked={action === "reject"} onChange={() => setAction("reject")} />Rechazar la propuesta y mantener el expediente en revisión</label>
      {modification ? <>
        <label className="flex min-h-11 items-center gap-3"><input type="radio" name="decision" checked={action === "modify"} onChange={() => setAction("modify")} />Modificar cantidad y aplicar la consecuencia</label>
        {action === "modify" && <div className="space-y-2">
          <p>Propuesta original: {modification.originalQuantity} {modification.unit}. Rango autorizado: {modification.min} a {modification.max}.</p>
          <label htmlFor="decision-quantity" className="block font-medium">Nueva cantidad de {modification.unit}</label>
          <input id="decision-quantity" name="quantity" type="number" inputMode="numeric" required min={modification.min} max={modification.max} step={1} value={quantity} onChange={event => setQuantity(event.target.value)} aria-describedby="decision-quantity-help decision-message" className="min-h-12 w-full rounded-xl border border-border bg-surface px-3" />
          <p id="decision-quantity-help" className="text-sm">Se conservan el artículo, el tipo de sanción y el involucrado. Explica el ajuste en el motivo.</p>
        </div>}
      </> : <p className="text-sm">Este reglamento no autoriza modificar la cantidad o no define sus límites.</p>}
      <label htmlFor="decision-reason" className="block font-medium">Motivo de la decisión</label>
      <textarea id="decision-reason" required maxLength={1000} value={reason} onChange={event => setReason(event.target.value)} rows={4} aria-describedby="decision-help decision-message" className="w-full rounded-xl border border-border bg-surface p-3" />
      <p id="decision-help" className="text-sm">El motivo quedará en el historial privado. No incluyas identificaciones, contactos ni datos personales innecesarios. Las excepciones permanecen bloqueadas. La modificación conserva la propuesta original en el historial.</p>
    </fieldset>
    <p id="decision-message" role="status">{message}</p>
    {state === "idle" && <button className="primary-action min-h-12 rounded-xl px-5 font-semibold">{action === "modify" ? "Registrar modificación y sanción" : action === "validate" ? (referralKind ? "Registrar resolución y referencia" : "Registrar resolución y sanción") : "Registrar rechazo de propuesta"}</button>}
    {state === "uncertain" && <div className="flex flex-wrap gap-3"><button type="button" onClick={check} className="min-h-12 rounded-xl border border-border px-4">Consultar resultado</button><button type="button" onClick={send} className="min-h-12 rounded-xl border border-border px-4">Reintentar el mismo envío</button></div>}
    {state === "stale" && <a href={`/discipline/cases/${caseId}`} className="underline">Consultar el expediente actualizado</a>}
    {state === "sending" && <p>No cierres la página hasta recibir el resultado.</p>}
  </form>;
}
