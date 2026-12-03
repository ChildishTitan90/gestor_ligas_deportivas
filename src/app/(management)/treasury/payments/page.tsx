import Link from "next/link";
import { ManagementPageHeader } from "@/components/layout/management-page-header";
import { ChargeAccessDenied } from "@/features/billing/components/charge-access-denied";
import { TransferReceiptDialog } from "@/features/billing/components/transfer-receipt-preview";
import { ReviewTransfer } from "@/features/billing/components/transfer-submission";
import { submissionStatusLabels } from "@/features/billing/submission-schemas";
import { formatChargeAmount,formatChargeDate } from "@/features/billing/presentation";
import { paymentInbox } from "@/features/billing/server/submission-queries";
import { billingPageQuery } from "@/features/billing/server/page-access";
export const metadata={title:"Pagos por revisar"};
export default async function PaymentInboxPage(){
  const workspace=await billingPageQuery(paymentInbox);if(!workspace)return <ChargeAccessDenied/>;
  const pending=workspace.submissions.filter(row=>row.status==="PENDING"),reviewed=workspace.submissions.filter(row=>row.status!=="PENDING");
  return <section className="mx-auto max-w-5xl space-y-5"><ManagementPageHeader title="Pagos por revisar" description="Revisa las transferencias informadas por los clubes. Un archivo adjunto no acredita por sí solo que la Liga haya recibido el dinero." back={{href:"/treasury/charges",label:"Volver a cargos"}}/>
    <p role="status" className="rounded-xl border border-border bg-soft px-4 py-3 text-sm text-primary">{pending.length?`Tienes ${pending.length} comprobante${pending.length===1?"":"s"} pendiente${pending.length===1?"":"s"} de revisión en tu ámbito.`:"No tienes comprobantes pendientes en tu ámbito."}</p>
    {[{title:"Pendientes de Tesorería",rows:pending},{title:"Decisiones registradas",rows:reviewed}].map(group=><section key={group.title} className="rounded-2xl border border-border bg-surface p-5 sm:p-6"><h2 className="text-lg font-semibold text-primary">{group.title}</h2>{!group.rows.length?<p className="mt-2 text-sm text-muted">No hay registros en esta sección.</p>:<ul className="mt-3 divide-y divide-border">{group.rows.map(row=><li key={row.id} className="space-y-2 py-4"><div className="flex flex-wrap justify-between gap-2"><h3 className="font-semibold text-primary">{row.recipient} · {formatChargeAmount(row.amount,"MXN")}</h3><p className="text-sm text-primary">{submissionStatusLabels[row.status]}</p></div><p className="text-sm text-muted">{row.season} · Transferencia del {formatChargeDate(row.paidOn)} · {row.submitter}</p><p className="wrap-anywhere text-sm text-primary">Referencia: {row.reference}</p><p className="wrap-anywhere text-sm text-primary">Motivo: {row.reason}</p>{row.reviewReason&&<p className="wrap-anywhere text-sm text-primary">Decisión de {row.reviewer}: {row.reviewReason}</p>}<div className="flex flex-wrap items-center gap-3"><Link className="inline-flex min-h-11 items-center text-sm font-semibold text-primary underline" href={`/treasury/charges/${row.chargeId}`}>Ver cargo y saldo</Link>{row.canReview?<ReviewTransfer submission={row} actorId={workspace.actorId}/>:<TransferReceiptDialog submissionId={row.id} actorId={workspace.actorId}/>}</div></li>)}</ul>}</section>)}
  </section>;
}
