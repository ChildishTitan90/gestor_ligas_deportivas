"use client";

import { useRef, useState } from "react";
import { caseBlockers, type CaseAccessResult, type CaseAvailability, type CaseOperation } from "../case-policy";

type View = "list" | "detail" | "review";
type Decision = "validate" | "modify" | "reject";

const operationLabels: Record<CaseOperation, string> = {
  read: "Consultar expediente real", evidence: "Descargar evidencia", propose: "Generar propuesta",
  validate: "Validar propuesta", modify: "Modificar propuesta", reject: "Rechazar propuesta",
  exception: "Aplicar excepción", publish: "Publicar resolución", payment: "Registrar pago", withdrawal: "Ejecutar baja",
};

export function CasePreview({ availability: initialAvailability, refreshAvailability }: {
  availability: CaseAvailability;
  refreshAvailability: () => Promise<CaseAccessResult>;
}) {
  const [availability, setAvailability] = useState(initialAvailability);
  const [accessState, setAccessState] = useState<"ready" | "loading" | "error" | "denied" | "checked">("ready");
  const refreshing = useRef(false);
  const [view, setView] = useState<View>("list");
  const [decision, setDecision] = useState<Decision | "">("");
  const [reason, setReason] = useState("");
  const [filter, setFilter] = useState("");
  const showCase = "demo-001 incidente grave".includes(filter.trim().toLowerCase());
  const navigate = (next: View) => { setView(next); requestAnimationFrame(() => document.getElementById("case-view-title")?.focus()); };
  const refreshAccess = async () => {
    if (refreshing.current) return;
    refreshing.current = true;
    setAccessState("loading");
    try {
      const result = await refreshAvailability();
      if (result.ok) { setAvailability(result.availability); setAccessState("checked"); }
      else {
        setAccessState(result.code === "FORBIDDEN" ? "denied" : "error");
        if (result.code === "FORBIDDEN") { setDecision(""); setReason(""); setFilter(""); setView("list"); }
      }
    } catch { setAccessState("error"); }
    finally { refreshing.current = false; }
  };
  return <div className="space-y-6">
    <section aria-labelledby="case-access-title" className="space-y-3 rounded-xl border border-border bg-surface p-4">
      <h2 id="case-access-title" className="text-lg font-semibold">Permisos y decisiones pendientes</h2>
      <p className="max-w-prose text-sm">La Comisión revisa las propuestas. Antes de emitir una resolución, la Liga debe confirmar el catálogo, las autoridades, los cambios permitidos y las excepciones. Superadmin no puede omitir estas condiciones.</p>
      <p className="max-w-prose text-sm">El expediente, los involucrados, las notas y las evidencias son privados. Esta demostración no consulta esos datos ni los publica.</p>
      <button type="button" disabled={accessState === "loading"} onClick={refreshAccess} className="min-h-12 rounded-xl border border-border px-4 font-semibold disabled:opacity-60">
        {accessState === "loading" ? "Comprobando permisos…" : "Volver a comprobar permisos"}
      </button>
      <p role={accessState === "error" || accessState === "denied" ? "alert" : "status"}>
        {accessState === "error" ? "No se pudieron comprobar los permisos. Reintenta; las operaciones oficiales permanecen bloqueadas."
          : accessState === "denied" ? "Ya no tienes acceso a esta demostración. Solicita la revisión de tus permisos."
          : accessState === "checked" ? "Permisos comprobados. Las operaciones oficiales continúan bloqueadas por decisiones pendientes."
          : accessState === "loading" ? "Consultando tus permisos actuales en el servidor." : "Solo está habilitada la demostración con datos ficticios."}
      </p>
      {accessState !== "denied" && <details>
        <summary className="min-h-11 cursor-pointer py-2 font-medium">Consultar acciones y motivos de bloqueo</summary>
        <dl className="divide-y divide-border">
          {(Object.keys(operationLabels) as CaseOperation[]).map(operation => <div key={operation} className="space-y-1 py-3">
            <dt className="font-medium">{operationLabels[operation]} · Bloqueado</dt>
            <dd className="max-w-prose text-sm">{caseBlockers[availability.operations[operation].reason]}</dd>
          </div>)}
        </dl>
      </details>}
    </section>
    {accessState !== "denied" && <>
    <div role="status" className="rounded-xl border border-border bg-surface p-4 text-sm">Vista de demostración con datos ficticios. No consulta expedientes ni guarda decisiones oficiales.</div>
    <nav aria-label="Etapas del expediente" className="flex flex-wrap gap-3 text-sm">
      <button type="button" className="underline" onClick={() => navigate("list")} aria-current={view === "list" ? "page" : undefined}>Bandeja</button>
      {view !== "list" && <><button type="button" className="underline" onClick={() => navigate("detail")} aria-current={view === "detail" ? "page" : undefined}>Expediente DEMO-001</button><button type="button" className="underline" onClick={() => navigate("review")} aria-current={view === "review" ? "page" : undefined}>Revisión</button></>}
    </nav>
    {view === "list" && <section className="space-y-4" aria-labelledby="case-view-title">
      <h2 id="case-view-title" tabIndex={-1} className="text-xl font-semibold">Bandeja de expedientes</h2>
      <div><label htmlFor="case-search" className="block text-sm font-medium">Buscar por folio o incidencia</label><input id="case-search" value={filter} onChange={e => setFilter(e.target.value)} className="mt-2 min-h-12 w-full rounded-xl border border-border bg-surface px-3 sm:max-w-md" /></div>
      {showCase ? <article className="rounded-2xl border border-border bg-surface p-5 space-y-3"><p className="text-sm font-semibold">DEMO-001 · Abierto</p><h3 className="font-semibold">Incidente grave</h3><p className="text-sm">Temporada de ejemplo · Cédula de demostración</p><button type="button" className="primary-action min-h-12 rounded-xl px-5 font-semibold" onClick={() => navigate("detail")}>Consultar expediente</button></article> : <p role="status">No hay expedientes de demostración que coincidan con la búsqueda.</p>}
    </section>}
    {view === "detail" && <section className="space-y-4" aria-labelledby="case-view-title">
      <h2 id="case-view-title" tabIndex={-1} className="text-xl font-semibold">Expediente DEMO-001</h2>
      <div className="grid gap-4 md:grid-cols-2">
        <article className="rounded-2xl border border-border bg-surface p-5"><h3 className="font-semibold">Cédula e incidencia</h3><p className="mt-2 text-sm">Partido de ejemplo · Incidente grave registrado en cédula.</p></article>
        <article className="rounded-2xl border border-border bg-surface p-5"><h3 className="font-semibold">Personas y equipos</h3><p className="mt-2 text-sm">Equipo y persona de ejemplo. La identidad y el vínculo deberán verificarse en el expediente real.</p></article>
        <article className="rounded-2xl border border-border bg-surface p-5"><h3 className="font-semibold">Evidencia privada</h3><p id="case-evidence-blocker" className="mt-2 text-sm">{caseBlockers[availability.operations.evidence.reason]}</p><button type="button" disabled aria-describedby="case-evidence-blocker" className="mt-3 min-h-12 rounded-xl border border-border px-4 opacity-60">Descargar evidencia</button></article>
        <article className="rounded-2xl border border-border bg-surface p-5"><h3 className="font-semibold">Artículo relacionado</h3><p className="mt-2 text-sm">Pendiente de revisión; no se ha vinculado un artículo ni una versión.</p></article>
      </div><button type="button" className="primary-action min-h-12 rounded-xl px-5 font-semibold" onClick={() => navigate("review")}>Revisar propuesta</button>
    </section>}
    {view === "review" && <section className="space-y-4" aria-labelledby="case-view-title">
      <h2 id="case-view-title" tabIndex={-1} className="text-xl font-semibold">Revisión de la Comisión</h2>
      <div className="grid gap-4 md:grid-cols-2"><article className="rounded-2xl border border-border bg-surface p-5"><h3 className="font-semibold">Propuesta</h3><p className="mt-2 text-sm">Pendiente: se requieren reglas y artículo confirmados para generar una propuesta.</p></article><article className="rounded-2xl border border-border bg-surface p-5"><h3 className="font-semibold">Decisión oficial</h3><p className="mt-2 text-sm">No se ha emitido una resolución en este ejemplo.</p></article></div>
      <p id="case-decision-blocker" className="max-w-prose text-sm">No hay propuesta oficial que resolver. La autorización por acción, el rango de modificación y las excepciones siguen pendientes. Un motivo escrito no habilita estas acciones.</p>
      <div className="flex flex-wrap gap-3" aria-describedby="case-decision-blocker">
        {(["validate", "modify", "reject"] as const).map(operation => <button key={operation} type="button" disabled aria-describedby="case-decision-blocker" className="min-h-12 rounded-xl border border-border px-4 opacity-60">{operationLabels[operation]}</button>)}
      </div>
      <fieldset className="space-y-3 rounded-2xl border border-border p-5"><legend className="px-2 font-semibold">Ensayar una decisión</legend><p className="text-sm">Esta selección solo ilustra la revisión; no se envía ni se guarda.</p>{([["validate", "Validar"], ["modify", "Modificar"], ["reject", "Rechazar"]] as const).map(([value, label]) => <label key={value} className="flex min-h-11 items-center gap-3"><input type="radio" name="decision" value={value} checked={decision === value} onChange={() => setDecision(value)} />{label}</label>)}<label htmlFor="case-reason" className="block text-sm font-medium">Motivo {decision === "modify" || decision === "reject" ? "(necesario para la decisión real)" : ""}</label><textarea id="case-reason" value={reason} onChange={e => setReason(e.target.value)} rows={4} className="w-full rounded-xl border border-border bg-surface p-3" /><p className="text-sm">La emisión oficial y sus permisos se habilitarán en la siguiente etapa.</p></fieldset>
    </section>}
    </>}
  </div>;
}
