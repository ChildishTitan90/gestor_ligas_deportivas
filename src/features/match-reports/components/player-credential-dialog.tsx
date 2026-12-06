"use client";
import Image from "next/image";
import { useState } from "react";
import { FormDialog } from "@/components/ui/form-dialog";
import type { ReportPlayer } from "../types";
export function PlayerCredentialDialog({ player, confirming, onConfirm, onClose, offline }: { player: ReportPlayer; confirming: boolean; onConfirm: (documentId: string) => void; onClose: () => void; offline: boolean }) {
  const [failed, setFailed] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const credential = player.credential;
  const ready = credential?.state === "CURRENT" && !!credential.imageUrl && loaded && !failed && player.eligible;
  return <FormDialog open title={confirming ? "Comprobar identidad antes de incorporar" : "Credencial del jugador"} description={player.name} onClose={onClose} dismissLabel="Cancelar"
    footer={confirming && <button type="button" disabled={!ready} className="primary-action min-h-12 rounded-xl px-5 py-3 font-semibold disabled:opacity-50" onClick={() => ready && onConfirm(credential!.documentId)}>Confirmar identidad e incorporar</button>}>
    <div className="space-y-4 text-sm leading-6">
      {credential?.imageUrl && !failed ? <><Image src={credential.imageUrl} alt={`Credencial de ${player.name}`} width={1100} height={650} unoptimized onLoad={() => setLoaded(true)} onError={() => setFailed(true)} className="h-auto w-full rounded-xl border border-border"/>{!loaded && <p role="status">Cargando la credencial para comprobar la identidad…</p>}</> : <p role="status">{failed ? "No se pudo cargar la credencial. Cancela y vuelve a consultar con conexión." : !credential ? "Credencial no emitida. El club debe completar el expediente y aprobar la fotografía." : "Esta credencial no está vigente o requiere revisar sus datos. El club debe consultar el expediente."}</p>}
      {credential && <p>Folio: {credential.referenceNumber} · Versión {credential.version}</p>}
      {credential?.state==="HISTORICAL" && <p role="status">Versión utilizada al sellar la alineación. Se conserva como evidencia de ese partido; esta consulta no acredita su vigencia actual.</p>}
      {offline && <p className="rounded-xl border border-border bg-soft p-3">Copia preparada previamente. Sin conexión no se confirma la vigencia actual; el servidor volverá a comprobar la versión al sincronizar. Consulta preparada: {credential?.checkedAt ? new Intl.DateTimeFormat("es-MX", { dateStyle: "medium", timeStyle: "short", timeZone: "America/Mexico_City" }).format(new Date(credential.checkedAt)) : "no disponible"}.</p>}
      {confirming && <p>Compara el rostro de la persona presente con la fotografía. Si no puedes confirmar su identidad, cancela: no se incorporará a la alineación.</p>}
      {!player.eligible && <p role="status">El registro está bloqueado para este partido. Confirmar identidad no elimina sus restricciones deportivas.</p>}
      <p className="text-muted">La fotografía es la misma del expediente. Esta consulta privada no autoriza publicarla en el portal.</p>
    </div>
  </FormDialog>;
}
