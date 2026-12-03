import { formatChargeAmount,formatChargeTime } from "../presentation";
import type { CardDemoMovement } from "../card-demo-schemas";
export function CardDemoHistory({entries}:{entries:CardDemoMovement[]}){
  if(!entries.length)return null;
  return <section className="rounded-2xl border border-border bg-surface p-5 sm:p-6" aria-labelledby="card-demo-history"><div className="flex flex-wrap items-center gap-3"><h2 id="card-demo-history" className="text-lg font-semibold text-primary">Pagos con tarjeta</h2><span className="rounded-full border border-border bg-soft px-2 py-1 text-xs text-muted">Modo de pruebas</span></div><ol role="list" className="mt-3 divide-y divide-border">{entries.map(entry=><li key={entry.id} className="space-y-1 py-4 text-sm text-primary"><h3 className="font-semibold">{formatChargeAmount(entry.amount,"MXN")} · Aprobado</h3><p>{entry.actor} · {entry.card}</p><p className="text-muted">{formatChargeTime(entry.at)}</p><p className="wrap-anywhere text-xs text-muted">Folio: {entry.id}</p></li>)}</ol></section>;
}
