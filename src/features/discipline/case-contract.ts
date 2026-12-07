import type { DisciplinaryReferral } from "./referral-contract";
import { z } from "zod";

// Explicit, versioned application rules. No fallback values or implicit sanctions.
export const resolutionPolicySchema = z.strictObject({
  schemaVersion: z.literal(1),
  sourceReference: z.string().trim().min(1).max(500),
  authority: z.literal("DISCIPLINARY_BOARD"),
  startsAt: z.literal("DECISION_TIME"),
  timeBasis: z.literal("ELAPSED_24_HOURS"),
  modifications: z.union([
    z.literal("NOT_ALLOWED"),
    z.strictObject({
      mode: z.literal("QUANTITY_ONLY"),
      limits: z.array(z.strictObject({
        articleId: z.uuid(),
        min: z.number().int().positive().max(2147483647),
        max: z.number().int().positive().max(2147483647),
      }).refine(limit => limit.min <= limit.max, "El mínimo no puede superar el máximo.")).min(1).max(100),
    }).refine(value => new Set(value.limits.map(limit => limit.articleId)).size === value.limits.length,
      "Cada artículo requiere un solo rango de modificación."),
  ]),
  exceptions: z.literal("NOT_ALLOWED"),
  rules: z.array(z.strictObject({
    eventCode: z.enum(["SENDING_OFF", "SERIOUS_INCIDENT"]),
    articleId: z.uuid(),
    blocksParticipation: z.boolean(),
  })).min(1).max(100),
}).superRefine((value, ctx) => {
  if (new Set(value.rules.map(rule => rule.eventCode)).size !== value.rules.length)
    ctx.addIssue({ code: "custom", message: "Cada incidencia requiere una regla inequívoca." });
});

export const caseDecisionSchema = z.strictObject({
  operationId: z.uuid(), caseId: z.uuid(),
  action: z.enum(["validate", "reject", "modify"]),
  reason: z.string().trim().min(1).max(1000),
  expectedVersion: z.number().int().min(0),
  proposalToken: z.string().regex(/^[a-f0-9]{64}$/),
  quantity: z.number().int().positive().max(2147483647).optional(),
}).superRefine((value, ctx) => {
  if (value.action !== "modify" && value.quantity !== undefined)
    ctx.addIssue({ code: "custom", path: ["quantity"], message: "Solo la modificación admite otra cantidad." });
});
export type CaseDecisionInput = z.infer<typeof caseDecisionSchema>;
export const caseStatusLabels: Record<string, string> = {
  OPEN: "Abierto", UNDER_ANALYSIS: "En revisión", RESOLVED: "Resuelto", UNDER_APPEAL: "En recurso", CLOSED: "Cerrado",
};
export const caseErrorMessages: Record<string, string> = {
  INVALID: "Revisa el motivo y los datos enviados.",
  FORBIDDEN: "No tienes permiso para realizar esta acción sobre el expediente.",
  RULES_PENDING: "Falta una regla de aplicación aprobada para esta incidencia.",
  CATALOG_PENDING: "El artículo o su fuente todavía no están confirmados.",
  EFFECT_PENDING: "El efecto de esta consecuencia necesita un procedimiento aún no conectado.",
  SUBJECT_PENDING: "No se puede verificar el vínculo de la persona o equipo con la incidencia.",
  SOURCE_PENDING: "Se requiere una incidencia de cédula confirmada y su reglamento aplicable.",
  MODIFICATION_PENDING: "No hay una regla aprobada que permita modificar esta propuesta.",
  MODIFICATION_INVALID: "Indica una cantidad distinta de la propuesta, dentro del rango autorizado por el reglamento.",
  STALE: "El expediente o sus reglas cambiaron. Consulta la versión actual antes de decidir.",
  CLOSED: "El expediente o la temporada ya no admiten esta operación.",
  OPERATION_CONFLICT: "La referencia de envío ya se utilizó con otro contenido.",
  UNCERTAIN: "No se pudo confirmar el resultado. Consulta el expediente antes de reintentar el mismo envío.",
};
export type CaseDecisionResult = { ok: true; rulingId: string; replayed: boolean; referral?: DisciplinaryReferral } | { ok: false; code: string };
