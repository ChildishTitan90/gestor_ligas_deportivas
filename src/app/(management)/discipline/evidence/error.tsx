"use client";
export default function EvidenceError({ reset }: { reset: () => void }) {
  return <section className="space-y-4"><h1 className="text-xl font-semibold">No se pudieron cargar las evidencias</h1><p role="alert">La consulta falló. Reintenta para comprobar los anexos disponibles para tu cuenta.</p><button type="button" onClick={reset} className="min-h-12 rounded-xl border border-border px-4">Reintentar consulta</button></section>;
}
