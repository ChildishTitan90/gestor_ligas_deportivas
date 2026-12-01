"use client";
import { useRef, useState } from "react";
export function EvidenceDownloads({ caseId, items }: { caseId: string; items: { id: string }[] }) {
  const [pending, setPending] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  const busy = useRef(false);
  async function download(id: string) {
    if (busy.current) return;
    busy.current = true; setPending(id); setMessage("");
    try {
      const response = await fetch(`/api/disciplinary-cases/${caseId}/evidence/${id}/download`, { method: "POST", cache: "no-store" });
      if (!response.ok) { setMessage(response.status === 403 ? "Ya no tienes acceso a esta evidencia. Actualiza la página." : "No se pudo obtener el archivo. Inténtalo nuevamente."); return; }
      const blob = await response.blob();
      const extension = ({ "application/pdf": "pdf", "image/png": "png", "image/jpeg": "jpg" } as Record<string, string>)[blob.type];
      if (!extension) throw Error("INVALID_FILE");
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a"); link.href = url; link.download = `evidencia.${extension}`;
      document.body.appendChild(link); link.click(); link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      setMessage("Archivo entregado al navegador. Revisa tus descargas.");
    } catch { setMessage("No se pudo completar la descarga. Comprueba tu conexión y vuelve a intentar."); }
    finally { busy.current = false; setPending(null); }
  }
  return <section className="space-y-3 border-t border-border pt-5" aria-labelledby="case-evidence-title">
    <h2 id="case-evidence-title" className="text-xl font-semibold">Evidencia privada</h2>
    <p className="text-sm text-muted">Cada descarga comprueba tu acceso y registra la entrega.</p>
    {items.length ? <ul className="space-y-3">{items.map((item, index) => <li key={item.id} className="flex flex-wrap items-center justify-between gap-3"><span>Anexo {index + 1}</span><button type="button" className="primary-action min-h-12 rounded-xl px-5 font-semibold disabled:opacity-60" disabled={pending !== null} onClick={() => download(item.id)}>{pending === item.id ? "Descargando…" : `Descargar anexo ${index + 1}`}</button></li>)}</ul> : <p>No hay anexos disponibles para tu cuenta.</p>}
    <p role="status" aria-live="polite">{message}</p>
  </section>;
}
