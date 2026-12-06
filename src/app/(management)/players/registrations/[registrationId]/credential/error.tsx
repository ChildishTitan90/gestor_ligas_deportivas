"use client";
import { ActionLink } from "@/components/ui/action-link";
export default function Error({ reset }: { reset: () => void }) {
  return <section className="mx-auto max-w-4xl space-y-5"><h1 className="text-2xl font-semibold text-primary">No se pudo abrir la credencial</h1><p role="alert">La consulta no se completó. Vuelve a intentar o regresa al listado autorizado.</p><div className="flex flex-wrap gap-3"><button type="button" onClick={reset} className="primary-action min-h-12 rounded-xl px-5 py-3 font-semibold">Volver a consultar</button><ActionLink href="/players/registrations" variant="secondary">Volver a jugadores</ActionLink></div></section>;
}
