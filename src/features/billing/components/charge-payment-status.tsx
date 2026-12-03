import { CircleCheck } from "lucide-react";
import { chargeIsPaid, chargePaymentLabel } from "../presentation";
import type { ChargeSummary } from "../types";

export function ChargePaymentStatus({ charge }: { charge: ChargeSummary }) {
  return <div className="flex flex-wrap items-center gap-2 text-xs">
    {chargeIsPaid(charge) ? <span className="inline-flex items-center gap-1.5 rounded-full border border-positive/30 bg-positive-surface px-2.5 py-1 font-semibold text-positive">
      <CircleCheck size={15} aria-hidden="true" />Pagado
    </span> : <span className="text-muted">{chargePaymentLabel(charge.demoPayment ?? charge.payment)}</span>}
    {charge.demoPayment && <span className="rounded-full border border-border bg-surface px-2 py-0.5 text-muted">Modo de pruebas</span>}
  </div>;
}
