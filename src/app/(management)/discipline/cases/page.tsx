import { redirect } from "next/navigation";
import { ManagementPageHeader } from "@/components/layout/management-page-header";
import { ActionLink } from "@/components/ui/action-link";
import { SelectField } from "@/components/ui/select-field";
import { CaseError, listCases } from "@/features/discipline/server/cases";
import { caseStatusLabels } from "@/features/discipline/case-contract";
import { AuthorizationError } from "@/server/auth/authorization";
import { AuthAccessError } from "@/server/auth/session";

export const metadata = { title: "Expedientes disciplinarios" };

export default async function CasesPage({ searchParams }: { searchParams: Promise<{ season?: string; q?: string; page?: string }> }) {
  const filters = await searchParams;
  let data;
  try { data = await listCases({ season: filters.season || undefined, q: filters.q, page: filters.page }); }
  catch (error) {
    if (error instanceof AuthAccessError) redirect(error.code === "PASSWORD_CHANGE_REQUIRED" ? "/change-password" : "/login");
    if (!(error instanceof AuthorizationError || error instanceof CaseError)) throw error;
    return <section className="space-y-4"><ManagementPageHeader title="Expedientes disciplinarios" description="Consulta de incidencias registradas." back={{ href: "/access", label: "Volver al panel" }} /><p role="alert">No tienes acceso a los expedientes o los filtros no son válidos.</p><ActionLink href="/discipline/cases" variant="secondary">Limpiar filtros</ActionLink></section>;
  }
  const pageUrl = (page: number) => `/discipline/cases?${new URLSearchParams({ ...(filters.season ? { season: filters.season } : {}), ...(filters.q ? { q: filters.q } : {}), page: String(page) })}`;
  return <section className="mx-auto max-w-6xl space-y-6">
    <ManagementPageHeader title="Expedientes disciplinarios" description="Incidencias registradas en la base de datos. Consulta el origen, la propuesta y el historial de cada expediente." back={{ href: "/access", label: "Volver a mi panel" }} />
    <form method="get" className="flex flex-col gap-3 sm:flex-row sm:items-end">
      <div className="min-w-0 flex-1"><label htmlFor="case-season" className="mb-1 block">Temporada</label><SelectField id="case-season" name="season" defaultValue={filters.season ?? ""} options={[{ value: "", label: "Todas mis temporadas" }, ...data.seasons.map(s => ({ value: s.id, label: s.name, description: s.leagues.name }))]} /></div>
      <div className="min-w-0 flex-1"><label htmlFor="case-search" className="mb-1 block">Folio o incidencia</label><input id="case-search" name="q" defaultValue={filters.q ?? ""} maxLength={160} className="min-h-12 w-full rounded-xl border border-border bg-surface px-3" /></div>
      <button className="primary-action min-h-12 rounded-xl px-5 font-semibold">Buscar expedientes</button>
    </form>
    <p className="text-sm text-muted">Información privada. Solo se muestran expedientes dentro de tu ámbito autorizado.</p>
    <p role="status">{data.count} expedientes encontrados · Página {data.page}</p>
    {!data.rows.length ? <p>No hay expedientes que coincidan con estos filtros. Los casos se abren al confirmar las incidencias correspondientes de una cédula.</p> : <ul className="divide-y divide-border rounded-2xl border border-border bg-surface">
      {data.rows.map(row => <li key={row.id} className="flex flex-col gap-3 p-4 sm:flex-row sm:items-start sm:justify-between"><div className="min-w-0 space-y-1"><h2 className="wrap-anywhere font-semibold">{row.reference_number}</h2><p>{caseStatusLabels[row.status] ?? row.status}</p><p className="wrap-anywhere">{row.description}</p><p className="text-sm text-muted">{row.seasons.leagues.name} · {row.seasons.name}</p></div><ActionLink href={`/discipline/cases/${row.id}`} variant="secondary">Consultar expediente</ActionLink></li>)}
    </ul>}
    <nav aria-label="Páginas de expedientes" className="flex gap-3">{data.page > 1 && <ActionLink href={pageUrl(data.page - 1)} variant="secondary">Anterior</ActionLink>}{data.page * 25 < data.count && <ActionLink href={pageUrl(data.page + 1)} variant="secondary">Siguiente</ActionLink>}</nav>
  </section>;
}
