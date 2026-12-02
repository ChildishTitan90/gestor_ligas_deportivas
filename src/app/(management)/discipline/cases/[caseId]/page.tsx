import { EvidenceDownloads } from "@/features/discipline/components/evidence-downloads";
import { listCaseEvidenceForActor } from "@/features/discipline/server/evidence-download";
import { requireOperationalUser } from "@/server/auth/session";
import { redirect } from "next/navigation";
import { ManagementPageHeader } from "@/components/layout/management-page-header";
import { AuthorizationError } from "@/server/auth/authorization";
import { AuthAccessError } from "@/server/auth/session";
import { readCase } from "@/features/discipline/server/cases";
import { caseErrorMessages, caseStatusLabels } from "@/features/discipline/case-contract";
import { CaseDecisionForm } from "@/features/discipline/components/case-decision-form";

const displayDate = (value: string) => new Intl.DateTimeFormat("es-MX", { dateStyle: "medium", timeStyle: "short", timeZone: "America/Mexico_City" }).format(new Date(value));

export const metadata = { title: "Expediente disciplinario" };
export default async function CasePage({ params, searchParams }: { params: Promise<{ caseId: string }>; searchParams: Promise<{ view?: string }> }) {
  let data;
  let evidence: { id: string }[] = [];
  const { caseId } = await params;
  const evidenceOnly = (await searchParams).view === "evidence";
  try { const actor = await requireOperationalUser(); evidence = await listCaseEvidenceForActor(actor.id, caseId);
    if (evidenceOnly) {
      if (!evidence.length) throw new AuthorizationError();

    }
    if (!evidenceOnly) data = await readCase(caseId); }
  catch (error) {
    if (error instanceof AuthAccessError) redirect(error.code === "PASSWORD_CHANGE_REQUIRED" ? "/change-password" : "/login");
    if (!(error instanceof AuthorizationError)) throw error;
    if (evidence.length) return <section className="mx-auto max-w-5xl space-y-6"><ManagementPageHeader title="Evidencias del expediente" description="Consulta privada de los anexos autorizados para tu cuenta." back={{ href: "/discipline/evidence", label: "Volver a evidencias" }} /><EvidenceDownloads caseId={caseId} items={evidence} /></section>;
    return <section className="space-y-4"><ManagementPageHeader title="Expediente no disponible" description="No tienes acceso al expediente solicitado o no está disponible." back={{ href: "/access", label: "Volver a mi panel" }} /></section>;
  }
  if (!data) {
      return <section className="mx-auto max-w-5xl space-y-6"><ManagementPageHeader title="Evidencias del expediente" description="Solo se muestran los anexos autorizados para tu cuenta." back={{ href: "/discipline/evidence", label: "Volver a evidencias" }} /><EvidenceDownloads caseId={caseId} items={evidence} /></section>;
  }
  return <section className="mx-auto max-w-5xl space-y-6">
    <ManagementPageHeader title={data.reference} description={`${caseStatusLabels[data.status] ?? data.status} · ${data.league} · ${data.season}`} back={{ href: "/discipline/cases", label: "Volver a expedientes" }} />
    <section className="space-y-3" aria-labelledby="case-origin"><h2 id="case-origin" className="text-xl font-semibold">Incidencia y contexto</h2><p className="wrap-anywhere">{data.description}</p>
      {data.source ? <dl className="grid gap-3 sm:grid-cols-2"><div><dt className="font-medium">Partido</dt><dd>{data.source.matchNumber}</dd></div><div><dt className="font-medium">Cédula</dt><dd>{data.source.reportStatus === "CONFIRMED" ? "Confirmada" : "Sin confirmar"} · Versión {data.source.reportVersion}</dd></div><div><dt className="font-medium">Equipo involucrado</dt><dd>{data.source.team ?? "No registrado"}</dd></div><div><dt className="font-medium">Inscripción del jugador</dt><dd>{data.source.registration ?? "No registrada"}{data.source.jersey != null ? ` · Camiseta ${data.source.jersey}` : ""}</dd></div></dl> : <p>Sin incidencia de cédula vinculada. No se puede generar una propuesta automática.</p>}
    </section>
    <EvidenceDownloads caseId={caseId} items={evidence} />
    <section className="space-y-4 border-t border-border pt-5"><h2 className="text-xl font-semibold">{data.rulings.length ? "Referencia del reglamento consultado" : "Propuesta basada en el reglamento"}</h2>
      {data.proposal.available ? <><p>Artículo {data.proposal.snapshot.article.number} · Revisión {data.proposal.snapshot.articleRevision} · Reglamento versión {data.proposal.snapshot.ruleVersion}</p><p>{data.proposal.snapshot.article.description}</p><p className="font-semibold">{data.proposal.label}</p><p>Fuente: {data.proposal.snapshot.article.configuration.source.document} · {data.proposal.snapshot.article.configuration.source.reference}</p><p>Aplicación: {data.proposal.snapshot.policy.sourceReference}. La vigencia y la cantidad aplicadas se consultan en la resolución registrada.</p><p className="text-sm">{data.rulings.length ? "Ya existe una resolución. Consulta el historial para conocer la decisión y la sanción aplicadas." : "Esta propuesta todavía no es una resolución."}</p>
        {data.canDecide ? <CaseDecisionForm key={`${data.version}-${data.proposal.token}`} caseId={data.id} version={data.version} proposalToken={data.proposal.token} referralKind={data.proposal.snapshot.article.configuration.consequence.type === "FINE" ? "FINE" : data.proposal.snapshot.article.configuration.consequence.type === "TEAM_WITHDRAWAL" ? "TEAM_WITHDRAWAL" : undefined} modification={data.proposal.modificationLimits && "quantity" in data.proposal.snapshot.article.configuration.consequence ? {
          ...data.proposal.modificationLimits, originalQuantity: data.proposal.snapshot.article.configuration.consequence.quantity,
          unit: data.proposal.snapshot.article.configuration.consequence.type === "MATCHES" ? "partidos" : data.proposal.snapshot.article.configuration.consequence.type === "MATCHDAYS" ? "jornadas" : "días",
        } : null} /> : data.rulings.length ? <a href="#case-history" className="inline-flex min-h-12 items-center rounded-xl border border-border px-4 font-semibold">Ver resolución registrada</a> : <p role="status">Consulta habilitada. Para decidir se requiere autorización de Comisión, separación respecto al capturista y expediente y temporada abiertos.</p>}
      </> : <p role="status">{caseErrorMessages[data.proposal.code] ?? "Propuesta pendiente de reglas confirmadas."} El expediente sigue disponible para consulta.</p>}
    </section>
    <section className="space-y-4 border-t border-border pt-5"><h2 id="case-history" className="text-xl font-semibold">Historial de decisiones</h2><p className="text-sm text-muted">Fechas y horas del centro de México.</p>
      {!data.rulings.length ? <p>No hay resoluciones registradas.</p> : <ol className="space-y-5">{data.rulings.map(r => <li key={r.id} className="space-y-2 rounded-xl border border-border bg-surface p-4"><h3 className="font-semibold">Versión {r.version} · {r.decision === "PROPOSAL_VALIDATED" ? "Propuesta validada" : r.decision === "PROPOSAL_REJECTED" ? "Propuesta rechazada" : r.decision === "PROPOSAL_MODIFIED" ? "Propuesta modificada justificadamente" : r.decision}</h3><p>{r.reason}</p>{r.referral && <p className="wrap-anywhere">Referencia: {r.referral.reference}. {r.referral.kind === "FINE_REFERRAL" ? "Entrega registrada para Tesorería; este acuse no acredita cargo ni pago." : "Entrega registrada para revisión de baja; este acuse no acredita baja ejecutada."}</p>}{r.modification && <p>Cantidad modificada: {r.modification.originalQuantity} → {r.modification.appliedQuantity}. Límites autorizados: {r.modification.min} a {r.modification.max}.</p>}<p className="wrap-anywhere text-sm">Autoridad: @{r.authority} · {displayDate(r.issuedAt)} · Acuse: {r.id}</p>{r.sanctions.map(s => <p key={s.id}>{s.type}{s.quantity != null ? ` · Cantidad: ${s.quantity}` : ""} · Inicio: {displayDate(s.startsAt)}{s.endsAt ? ` · Fin: ${displayDate(s.endsAt)}` : ""} · {s.blocksParticipation ? "Impide participación" : "No impide participación"}</p>)}</li>)}</ol>}
    </section>
  </section>;
}
