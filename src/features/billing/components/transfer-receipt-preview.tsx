"use client";
import { useEffect, useState } from "react";
import { PrivateDocumentMedia } from "@/components/ui/private-document-preview";
import { FormDialog } from "@/components/ui/form-dialog";

type Props = { submissionId: string; actorId: string };
type Preview = { status: "LOADING" | "ERROR" | "DENIED" } | { status: "READY"; url: string; mime: string };

export function TransferReceiptDialog(props: Props) {
  const [open, setOpen] = useState(false);
  return <>
    <button type="button" className="min-h-12 rounded-xl border border-border bg-surface px-4 py-2 text-sm font-semibold text-primary hover:bg-background" onClick={() => setOpen(true)}>Ver comprobante</button>
    <FormDialog open={open} title="Comprobante de transferencia" description="Consulta el archivo presentado. Abrirlo no registra ni aprueba un pago." dismissLabel="Cerrar" onClose={() => setOpen(false)}>
      {open && <TransferReceiptPreview {...props} />}
    </FormDialog>
  </>;
}

export function TransferReceiptPreview(props: Props) {
  const [attempt, setAttempt] = useState(0);
  return <div className="space-y-3 rounded-xl border border-border bg-background p-3 sm:p-4">
    <h3 className="font-semibold text-primary">Vista previa del comprobante</h3>
    <ReceiptContent key={`${props.actorId}:${props.submissionId}:${attempt}`} {...props} retry={() => setAttempt(value => value + 1)} />
  </div>;
}

function ReceiptContent({ submissionId, actorId, retry }: Props & { retry: () => void }) {
  const [preview, setPreview] = useState<Preview>({ status: "LOADING" });
  useEffect(() => {
    const abort = new AbortController();
    let url: string | undefined;
    async function load() {
      try {
        const response = await fetch(`/api/billing/submissions/${submissionId}/receipt`, {
          credentials: "same-origin", cache: "no-store", headers: { "X-Expected-Actor-Id": actorId },
          signal: AbortSignal.any([abort.signal, AbortSignal.timeout(30000)]),
        });
        if (abort.signal.aborted) return;
        if ([401, 403].includes(response.status)) { setPreview({ status: "DENIED" }); return; }
        if (!response.ok) throw Error();
        const blob = await response.blob();
        if (abort.signal.aborted) return;
        if (!blob.size || blob.size > 10485760 || !["application/pdf", "image/png", "image/jpeg"].includes(blob.type)) throw Error();
        url = URL.createObjectURL(blob);
        setPreview({ status: "READY", url, mime: blob.type });
      } catch { if (!abort.signal.aborted) setPreview({ status: "ERROR" }); }
    }
    void load();
    return () => { abort.abort(); if (url) URL.revokeObjectURL(url); };
  }, [submissionId, actorId]);

  return <div className="space-y-3" aria-busy={preview.status === "LOADING"}>
    {preview.status === "LOADING" && <p role="status" className="text-sm text-muted">Cargando comprobante privado…</p>}
    {preview.status === "DENIED" && <p role="alert" className="text-sm text-danger">Tu sesión o permiso ya no permite consultar el comprobante. Cierra la revisión y vuelve a consultar tu acceso.</p>}
    {preview.status === "ERROR" && <p role="alert" className="text-sm text-danger">No se pudo mostrar el comprobante. Tu decisión y motivo se conservan; vuelve a cargar la vista previa.</p>}
    {preview.status === "READY" && <PrivateDocumentMedia url={preview.url} mimeType={preview.mime} label="Comprobante de transferencia" onError={() => setPreview({ status: "ERROR" })} />}
    {(preview.status === "ERROR" || preview.status === "DENIED") && <button type="button" className="min-h-12 rounded-xl border border-border bg-surface px-4 py-2 text-sm font-semibold text-primary hover:bg-background" onClick={retry}>Reintentar vista previa</button>}
  </div>;
}
