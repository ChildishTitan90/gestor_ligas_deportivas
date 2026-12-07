import { chargeConceptLabels } from "../schemas";
import { formatChargeAmount, formatChargeDate, formatChargePeriod, formatChargeTime, recipientContext } from "../presentation";
import { ChargePaymentStatus } from "./charge-payment-status";
import type { ChargeDetail, ChargeTerms as Terms } from "../types";
import type { ReactNode } from "react";

const changeLabels = { CREATED: "Cargo creado", UPDATED: "Cargo modificado", VOIDED: "Cargo cancelado" };

export function ChargeTerms({ terms, preview = false }: { terms: Terms; preview?: boolean }) {
  const weekly = terms.frequency === "WEEKLY";
  return <dl className="grid grid-cols-2 gap-x-4 gap-y-4 text-sm sm:gap-x-6">
    <div className="col-span-2 min-w-0 sm:col-span-1">
      <dt className="text-muted">Destinatario</dt>
      <dd className="mt-1 wrap-anywhere text-base font-semibold text-primary">{terms.recipient.name}</dd>
      <dd className="mt-0.5 wrap-anywhere text-muted">{recipientContext(terms.recipient)}</dd>
    </div>
    <div className="col-span-2 min-w-0 sm:col-span-1">
      <dt className="text-muted">{preview && weekly ? "Importe por semana" : "Importe del cargo"}</dt>
      <dd className="mt-1 wrap-anywhere text-lg font-semibold text-primary tabular-nums">{formatChargeAmount(terms.amount, terms.currency)}</dd>
    </div>
    <div>
      <dt className="text-muted">Liga y temporada</dt>
      <dd className="mt-1 font-medium text-primary">{terms.season.league}</dd>
      <dd className="mt-0.5 text-muted">{terms.season.name}</dd>
    </div>
    <div>
      <dt className="text-muted">Concepto y {terms.automation ? "origen" : "modalidad"}</dt>
      <dd className="mt-1 font-medium text-primary">{chargeConceptLabels[terms.concept]} · {terms.automation?.label ?? (weekly ? "Semanal" : "Único")}</dd>
      {terms.automation && <dd className="mt-1 text-muted">Configuración de Tesorería · revisión {terms.automation.revision}</dd>}
    </div>
    <div>
      <dt className="text-muted">{preview && weekly ? "Ventana solicitada" : "Periodo del cargo"}</dt>
      <dd className="mt-1 font-medium text-primary">{formatChargePeriod(terms.periodStart, terms.periodEnd)}</dd>
    </div>
    <div>
      <dt className="text-muted">{preview && weekly ? "Vencimiento de referencia" : "Vencimiento"}</dt>
      <dd className="mt-1 font-medium text-primary">{formatChargeDate(terms.dueOn)}</dd>
    </div>
    {terms.fine && <div className="col-span-2 min-w-0 border-t border-border pt-3">
      <dt className="text-muted">Resolución disciplinaria de origen</dt>
      <dd className="mt-1 font-semibold text-primary">{terms.fine.caseReference}</dd>
      <dd className="mt-1 text-primary">{terms.fine.subjectKind === "PLAYER" ? "Multa a jugador, a cargo del club de la inscripción sancionada." : "Multa al equipo sancionado."}</dd>
      <dd className="mt-1 wrap-anywhere text-xs text-muted">Resolución: {terms.fine.resolutionId}</dd>
      <dd className="mt-1 wrap-anywhere text-xs text-muted">Referencia: {terms.fine.reference}</dd>
    </div>}
  </dl>;
}

export function WeeklyConditions() {
  return <div className="rounded-xl border border-border bg-soft px-4 py-3 text-sm leading-6 text-primary">
    <p className="font-semibold">Cómo crear los cargos de cada semana</p>
    <p>Primero guarda el importe y las fechas habilitadas. Después, desde Cargos, elige una semana de siete días y su vencimiento para generar un cargo. Cada semana se genera manualmente: guardar esta configuración todavía no crea una deuda ni registra un pago.</p>
  </div>;
}

export function ChargeDetails({ charge, paymentContent }: { charge: ChargeDetail; paymentContent?: ReactNode }) {
  const visiblePayment=charge.demoPayment??charge.payment;
  return <div className="space-y-5">
    <section aria-labelledby="charge-terms" className="space-y-4 rounded-2xl border border-border bg-surface p-5 sm:p-6">
      <h2 id="charge-terms" className="text-lg font-semibold text-primary">Datos del cargo</h2>
      <ChargeTerms terms={charge} />
      <p className="border-t border-border pt-3 text-sm text-muted">Emitido el {formatChargeDate(charge.issuedOn)} · Versión {charge.version}</p>
      {charge.billingPlanId && <p className="text-sm text-muted">Este cargo proviene de un plan semanal.</p>}
    </section>
    <section aria-labelledby="charge-payment" className="space-y-3 rounded-2xl border border-border bg-surface p-5 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3"><h2 id="charge-payment" className="text-lg font-semibold text-primary">Pagos y saldo</h2><ChargePaymentStatus charge={charge} /></div>
      {visiblePayment && <dl className="grid grid-cols-2 gap-4 text-sm tabular-nums">
        <div><dt className="text-muted">Pagos vigentes</dt><dd className="mt-1 font-semibold text-primary">{formatChargeAmount(visiblePayment.paid, charge.currency)}</dd></div>
        <div><dt className="text-muted">Saldo</dt><dd className="mt-1 font-semibold text-primary">{formatChargeAmount(visiblePayment.balance, charge.currency)}</dd></div>
      </dl>}
      {charge.demoPayment&&charge.payment&&<details className="text-xs text-muted"><summary className="cursor-pointer py-2">Información del entorno de pruebas</summary><p>No se realizaron cobros bancarios. Saldo sin operaciones de prueba: {formatChargeAmount(charge.payment.balance,charge.currency)}.</p></details>}
    </section>
    {paymentContent}
    <section aria-labelledby="charge-history" className="rounded-2xl border border-border bg-surface p-5 sm:p-6">
      <h2 id="charge-history" className="text-lg font-semibold text-primary">Historial de modificaciones</h2>
      {charge.history.length ? <ol role="list" className="mt-1 divide-y divide-border">
        {charge.history.map(entry => <li key={entry.id} className="space-y-1 py-4 last:pb-0">
          <div className="flex flex-wrap justify-between gap-x-4 gap-y-1 text-sm">
            <h3 className="font-semibold text-primary">{changeLabels[entry.event]}</h3>
            <time dateTime={entry.at} className="text-muted">{formatChargeTime(entry.at)}</time>
          </div>
          <p className="text-xs text-muted">{entry.actorLabel}</p>
          <p className="wrap-anywhere text-sm text-primary"><strong className="font-medium">Motivo:</strong> {entry.reason}</p>
          {entry.change && <p className="wrap-anywhere text-sm text-muted">{entry.change}</p>}
        </li>)}
      </ol> : <p className="mt-2 text-sm text-muted">Todavía no hay movimientos en el historial.</p>}
    </section>
  </div>;
}
