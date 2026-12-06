import { ShieldCheck, ShieldAlert } from "lucide-react";
import { ActionLink } from "@/components/ui/action-link";
import type { PublicCredentialVerification } from "../credential-contract";

export const credentialStateLabels = { CURRENT: "Vigente", EXPIRED: "Vencida", REVOKED: "Revocada", SUPERSEDED: "Sustituida por otra versión" } as const;

/** Solo recibe la lista positiva pública; no importar datos del jugador aquí. */
export function CredentialVerification({ data }: { data: PublicCredentialVerification }) {
  const verified = data.result === "VERIFIED" && data.credential !== null;
  const current = verified && data.credential?.state === "CURRENT";
  const Icon = current ? ShieldCheck : ShieldAlert;
  return <section className="mx-auto max-w-2xl space-y-6">
    <ActionLink variant="secondary" href="/futbol">Volver al portal público</ActionLink>
    <h1 className="text-balance text-3xl font-semibold text-primary">Verificar credencial deportiva</h1>
    <div className="space-y-5 rounded-2xl border border-border bg-surface p-6">
      <Icon aria-hidden="true" size={36} className={current ? "text-positive" : "text-muted"}/>
      <h2 className="text-xl font-semibold text-primary">{verified ? credentialStateLabels[data.credential!.state] : data.result === "ERROR" ? "No se pudo consultar la verificación" : "No es posible verificar esta credencial"}</h2>
      {verified ? <dl className="grid gap-4 text-sm sm:grid-cols-2">
        {[["Folio", data.credential!.referenceNumber], ["Versión emitida", String(data.credential!.version)], ["Liga", data.credential!.leagueName], ["Temporada", data.credential!.seasonName], ["Categoría de origen", data.credential!.categoryName], ["Comprobación", new Intl.DateTimeFormat("es-MX",{dateStyle:"medium",timeStyle:"short",timeZone:"America/Mexico_City"}).format(new Date(data.credential!.checkedAt))]].map(([label, value]) => <div key={label}><dt className="text-muted">{label}</dt><dd className="wrap-anywhere font-medium">{value}</dd></div>)}
      </dl> : <p className="text-sm leading-6 text-muted">No se encontró una credencial verificable en este momento. Comprueba el QR o solicita al club que consulte la versión vigente. Si la consulta falló, vuelve a intentarlo con conexión.</p>}
      {verified && !current && <p className="text-sm leading-6">Esta versión no está vigente. Solicita al club que revise su estado o consulte la versión actual.</p>}
    </div>
    <p className="text-sm leading-6 text-muted">Esta consulta muestra únicamente el contexto y la vigencia documental. No acredita identidad ni habilitación para un partido. La credencial completa requiere acceso autorizado.</p>
    <p className="text-sm leading-6 text-muted">Por privacidad, no se publican fotografía, nombre, CURP, INE, archivos del expediente ni identificadores internos.</p>
  </section>;
}
