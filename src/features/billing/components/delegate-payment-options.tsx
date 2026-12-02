"use client";
import { useState } from "react";
import { CircleAlert } from "lucide-react";
import { chargeIsPaid } from "../presentation";
import type { ChargeDetail } from "../types";
import type { BankDto, SubmissionDto } from "../submission-schemas";
import { CardPaymentDemo } from "./card-payment-demo";
import { TransferSubmission } from "./transfer-submission";

export function DelegatePaymentOptions({ charge, bank, actorId, submissions, cardAvailable }: {
  charge: ChargeDetail; bank: BankDto | null; actorId: string; submissions: SubmissionDto[]; cardAvailable: boolean;
}) {
  const [transferActive, setTransferActive] = useState(false);
  const pendingTransfer = submissions.some(row => row.status === "PENDING");
  const lastRejected = !pendingTransfer && submissions[0]?.status === "REJECTED" ? submissions[0] : null;
  const blockedReason = pendingTransfer
    ? "Tesorería debe revisar el comprobante pendiente. Hasta entonces no puedes informar otra transferencia ni pagar con tarjeta."
    : transferActive ? "Tienes un comprobante en curso. Termina el envío o descarta la captura antes de cambiar a tarjeta." : undefined;
  const settled = chargeIsPaid(charge);
  return <div className={settled ? "contents" : `space-y-4 rounded-2xl border p-5 sm:p-6 ${lastRejected ? "border-danger/50 bg-danger-surface" : "border-border bg-surface"}`}>
    {!settled && <>
      {lastRejected ? <div role="status" aria-atomic="true" className="space-y-3">
        <h2 className="flex items-center gap-2 text-lg font-semibold text-danger"><CircleAlert size={22} className="shrink-0" aria-hidden="true" />Comprobante rechazado</h2>
        <p className="wrap-anywhere whitespace-pre-wrap text-sm text-primary"><strong>Motivo de Tesorería:</strong> {lastRejected.reviewReason}</p>
        <p className="text-sm text-primary">Este comprobante no acreditó un pago. Tu saldo sigue pendiente. Envía otro comprobante que atienda el motivo del rechazo{cardAvailable ? " o paga con tarjeta" : ""}.</p>
      </div> : <>
        <h2 className="text-lg font-semibold text-primary">{pendingTransfer ? "Transferencia por revisar" : "Pagar o informar una transferencia"}</h2>
        <p role={blockedReason ? "status" : undefined} className="text-sm text-muted">{blockedReason ?? `Puedes informar una transferencia para revisión de Tesorería${cardAvailable ? " o pagar con tarjeta" : ""}.`}</p>
      </>}
      {lastRejected && blockedReason && <p role="status" className="text-sm text-primary">{blockedReason}</p>}
    </>}
    <div className="flex flex-wrap gap-3">
      <TransferSubmission charge={charge} bank={bank} submissions={submissions} onActivityChange={setTransferActive} />
      {cardAvailable && <CardPaymentDemo charge={charge} actorId={actorId} blockedReason={blockedReason} />}
    </div>
  </div>;
}
