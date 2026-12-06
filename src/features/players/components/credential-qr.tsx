"use client";
import QRCode from "react-qr-code";
export function CredentialQr({ value }: { value: string }) {
  return <figure className="flex flex-wrap items-center gap-4">
    <div className="rounded-lg bg-white p-3"><QRCode value={value} size={112} level="M" title="QR de verificación de credencial"/></div>
    <figcaption className="min-w-0 max-w-xs text-xs leading-5 text-muted">La consulta muestra solo folio, versión, contexto y vigencia documental. No publica nombre ni fotografía.</figcaption>
  </figure>;
}
