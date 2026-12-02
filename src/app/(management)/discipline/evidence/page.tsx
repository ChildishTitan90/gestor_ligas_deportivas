import { redirect } from "next/navigation";
import { ManagementPageHeader } from "@/components/layout/management-page-header";
import { ActionLink } from "@/components/ui/action-link";
import { listEvidenceInbox } from "@/features/discipline/server/evidence-inbox";
import { AuthAccessError } from "@/server/auth/session";
import { AuthorizationError } from "@/server/auth/authorization";
export const metadata = { title: "Evidencias autorizadas" };
export default async function EvidenceInbox({ searchParams }: { searchParams: Promise<{ q?: string; page?: string }> }) {
  const filters = await searchParams;
  let data;
  try { data = await listEvidenceInbox({ q: filters.q ?? "", page: filters.page ?? 1 }); }
  catch (error) {
    if (error instanceof AuthAccessError) redirect(error.code === "PASSWORD_CHANGE_REQUIRED" ? "/change-password" : "/login");
    if (!(error instanceof AuthorizationError)) throw error;
    return <section className="space-y-4"><ManagementPageHeader title="Evidencias autorizadas" description="No tienes acceso a esta consulta." back={{ href: "/access", label: "Volver a mi panel" }} /><p role="alert">Solicita la revisión de tus permisos si necesitas consultar evidencias.</p></section>;
  }
  const pageUrl = (page: number) => `/discipline/evidence?${new URLSearchParams({ q: filters.q ?? "", page: String(page) })}`;
  return <section className="mx-auto max-w-5xl space-y-6">
    <ManagementPageHeader title="Evidencias autorizadas" description="Anexos privados dentro de tu liga o del club que representas. Esta consulta no permite resolver sanciones." back={{ href: "/access", label: "Volver a mi panel" }} />
    <form method="get" className="flex flex-wrap items-end gap-3"><div className="min-w-0 flex-1"><label htmlFor="evidence-search" className="mb-2 block">Buscar por folio</label><input id="evidence-search" name="q" placeholder="Ejemplo: DEMO-DISC-001" aria-describedby="evidence-search-help" maxLength={160} defaultValue={filters.q ?? ""} className="min-h-12 w-full rounded-xl border border-border bg-surface px-3" /></div><button className="primary-action min-h-12 rounded-xl px-5 font-semibold">Buscar</button><ActionLink href="/discipline/evidence" variant="secondary">Limpiar filtros</ActionLink></form><p id="evidence-search-help" className="text-sm text-muted">Escribe el folio del expediente y pulsa Buscar. Deja el campo vacío para consultar todos los expedientes con anexos autorizados. Aprobar una sanción no agrega archivos al expediente.</p>
    {data.invalid ? <p role="alert">Los filtros no son válidos. Limpia los filtros y vuelve a intentar.</p> : !data.rows.length ? <p role="status">{filters.q ? "No encontramos anexos autorizados con ese folio. Revisa el folio o limpia los filtros." : "Todavía no hay expedientes con anexos disponibles para tu cuenta. Aquí aparecerán cuando tengan archivos adjuntos y permiso de consulta."}</p> : <ul className="divide-y divide-border rounded-xl border border-border bg-surface">{data.rows.map(row => <li key={row.id} className="flex flex-wrap items-center justify-between gap-3 p-4"><div className="min-w-0"><h2 className="wrap-anywhere font-semibold">{row.reference}</h2><p>{row.league} · {row.season}</p></div><ActionLink href={`/discipline/cases/${row.id}?view=evidence`} variant="secondary">Consultar anexos</ActionLink></li>)}</ul>}
    <nav aria-label="Páginas de evidencias" className="flex gap-3">{data.page>1 && <ActionLink href={pageUrl(data.page-1)} variant="secondary">Anterior</ActionLink>}{data.hasNext && <ActionLink href={pageUrl(data.page+1)} variant="secondary">Siguiente</ActionLink>}</nav>
  </section>;
}
