/** Safe presentation contract. These values never authorize a server operation. */
export const caseOperations = ["read", "evidence", "propose", "validate", "modify", "reject", "exception", "publish", "payment", "withdrawal"] as const;
export type CaseOperation = typeof caseOperations[number];
export const caseBlockers = {
  PRIVACY_PENDING: "Falta confirmar quién puede consultar el expediente y sus datos privados.",
  EVIDENCE_PENDING: "Falta confirmar el acceso a cada evidencia. Consultar el expediente no autoriza descargar archivos.",
  RULES_PENDING: "Falta confirmar el catálogo, su versión y las reglas aplicables. No se generarán sanciones de ejemplo como propuestas oficiales.",
  AUTHORITY_PENDING: "Falta confirmar la autoridad por acción y ámbito antes de emitir o rechazar una resolución.",
  MODIFICATION_PENDING: "Falta confirmar qué cambios se permiten y sus límites. Escribir un motivo no autoriza una modificación.",
  EXCEPTION_PENDING: "Falta una regla formal y su autoridad para aplicar excepciones.",
  SEPARATE_PROCEDURE: "Esta acción requiere su procedimiento y autorización propios; no se ejecuta desde la revisión del expediente.",
} as const;
export type CaseBlocker = keyof typeof caseBlockers;
export type CaseAvailability = {
  mode: "preview";
  operations: Record<CaseOperation, { allowed: false; reason: CaseBlocker }>;
};
export type CaseAccessResult = { ok: true; availability: CaseAvailability } | { ok: false; code: "FORBIDDEN" | "UNAVAILABLE" };
