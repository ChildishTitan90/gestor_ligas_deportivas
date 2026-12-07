"use client";
export default function CasesError({ reset }: { reset: () => void }) {
  return <section className="space-y-4"><h1 className="text-xl font-semibold">No se pudieron cargar los expedientes</h1><p role="alert">La consulta falló. Reintenta para comprobar el estado actual antes de enviar una decisión.</p><button type="button" onClick={reset} className="min-h-12 rounded-xl border border-border px-4">Reintentar consulta</button></section>;
}
