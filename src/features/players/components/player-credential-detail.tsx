"use client";
import { useRef, useState } from "react";
import Image from "next/image";
import { CredentialQr } from "./credential-qr";
import { ActionLink } from "@/components/ui/action-link";
import { playerRequest } from "../player-client";
import {credentialReadSchema,type CredentialRead} from "../credential-contract";
type Detail = CredentialRead;
export function PlayerCredentialDetail({ initial, registrationId, actorId }: { initial: Detail; registrationId: string; actorId: string }) {
  const [data, setData] = useState(initial), [busy, setBusy] = useState(false), [message, setMessage] = useState("");
  const [imageState,setImageState]=useState<"loading"|"ready"|"error">("loading");
  const [imageAttempt,setImageAttempt]=useState(0);
  const lock=useRef(false);
  const endpoint = `/api/player-registrations/${registrationId}/credential`;
  const imageUrl = data.credential ? `${endpoint}?download=image&documentId=${data.credential.documentId}` : "";
  async function refresh() { if (lock.current) return; lock.current=true; setBusy(true); setMessage("");
    try { await playerRequest(actorId, endpoint, {}); const next = credentialReadSchema.parse(await playerRequest(actorId, endpoint)); setData(next); setImageState("loading"); setImageAttempt(attempt=>attempt+1);
      setMessage(next.credential ? "Consulta actualizada desde el servidor." : "La credencial requiere un registro habilitado, expediente completo y fotografía aprobada. Completa los requisitos y vuelve a consultar.");
    } catch { setMessage("No se pudo confirmar la emisión. Vuelve a consultar; el servidor conserva cualquier versión ya generada sin duplicarla."); } finally { lock.current=false; setBusy(false); }
  }
  return <div className="space-y-5">
    <dl className="grid gap-4 rounded-xl border border-border bg-surface p-5 sm:grid-cols-3"><div><dt className="text-sm text-muted">Versión emitida</dt><dd>{data.credential?.version ?? "Sin emisión"}</dd></div><div><dt className="text-sm text-muted">Credencial</dt><dd>{({ CURRENT: "Vigente", REVOKED:"Revocada por baja", EXPIRED: "Vencida", REVIEW_REQUIRED: "Requiere actualizar los datos de la credencial", NOT_ISSUED: "No emitida" })[data.state]}</dd></div><div><dt className="text-sm text-muted">Registro deportivo</dt><dd>{({ACTIVE:"Activo",INELIGIBLE:"Pendiente de habilitación",SUSPENDED:"Suspendido",WITHDRAWN:"Baja registrada"} as Record<string,string>)[data.sportsStatus] ?? "Consulta el expediente"}</dd></div></dl>
    <p className="text-sm leading-6 text-muted">La credencial se genera automáticamente cuando el registro está habilitado, el expediente completo y su única fotografía aprobada. No requiere una cuenta de acceso del jugador y no autoriza por sí sola a disputar un partido.</p>
    {data.credential && <section className="space-y-3"><h2 className="text-xl font-semibold text-primary">{data.credential.playerName}</h2><p>{data.credential.clubName} · {data.credential.teamName} · {data.credential.seasonName}</p><p>Folio: {data.credential.referenceNumber}</p>
      {data.state === "CURRENT" && <><div data-player-credential-print><Image key={`${imageUrl}:${imageAttempt}`} src={imageUrl} alt={`Credencial de ${data.credential.playerName}`} width={1100} height={650} unoptimized onLoad={()=>setImageState("ready")} onError={()=>setImageState("error")} className="h-auto w-full rounded-xl border border-border"/></div>{imageState!=="ready" && <p role="status">{imageState==="error"?"No se pudo cargar la imagen. Comprueba tu conexión y vuelve a consultar antes de imprimir.":"Cargando imagen de la credencial…"}</p>}{data.credential.verificationUrl && <CredentialQr value={data.credential.verificationUrl}/>}<div className="flex flex-wrap gap-3"><ActionLink href={imageUrl} download>Descargar imagen de credencial</ActionLink><button type="button" className="min-h-12 rounded-xl border border-border px-5 py-3 font-semibold disabled:opacity-50" disabled={imageState!=="ready"} onClick={()=>window.print()}>Imprimir credencial</button></div><p className="text-sm text-muted">Comparte la imagen únicamente con el jugador o su responsable. El QR no publica su fotografía ni su nombre.</p></>}
    </section>}
    {data.state==="CURRENT" && data.credential?.verificationUrl && <ActionLink href={data.credential.verificationUrl} variant="secondary">Abrir verificación pública del QR</ActionLink>}
    {data.canReconcile && <button type="button" disabled={busy} onClick={() => void refresh()} className="primary-action min-h-12 rounded-xl px-5 py-3 font-semibold disabled:opacity-50">{busy ? "Consultando requisitos…" : "Comprobar emisión automática"}</button>}
    <p role="status" className="text-sm leading-6">{message}</p>
    <ActionLink variant="secondary" href={`/players/registrations/${registrationId}/documents`}>Volver al expediente</ActionLink>
    <style jsx global>{`@media print {
      body:has([data-player-credential-print]) * { visibility: hidden; }
      body:has([data-player-credential-print]) [data-player-credential-print],
      body:has([data-player-credential-print]) [data-player-credential-print] * { visibility: visible; }
      [data-player-credential-print] { position: absolute; inset: 0 auto auto 0; width: 100%; }
      [data-player-credential-print] img { width: 100%; height: auto; max-height: 260mm; object-fit: contain; border: 0; }
    }`}</style>
  </div>;
}
