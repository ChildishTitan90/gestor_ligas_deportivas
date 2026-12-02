import { z } from "zod";

/** Private issuance contract for PDGLD-28/88. Not a fulfillment or appeal decision. */
export const sanctionIssuanceSchema = z.strictObject({
  schemaVersion: z.literal(1),
  kind: z.literal("SANCTION_ISSUED"),
  effectId: z.string().min(1),
  operationId: z.uuid(), caseId: z.uuid(), rulingId: z.uuid(), sanctionId: z.uuid(),
  leagueId: z.uuid(), seasonId: z.uuid(),
  ruleId: z.uuid(), ruleVersion: z.number().int().positive(),
  articleId: z.uuid(), articleRevision: z.number().int().positive(),
  subject: z.strictObject({ kind: z.enum(["PLAYER", "TEAM"]), id: z.uuid() }),
  unit: z.enum(["MATCHES", "MATCHDAYS", "DAYS"]),
  quantity: z.number().int().positive(),
  startsAt: z.iso.datetime(), endsAt: z.iso.datetime().nullable(),
  timeBasis: z.enum(["ELAPSED_24_HOURS", "OFFICIAL_EVENTS_PENDING_POLICY"]),
  blocksParticipation: z.boolean(),
  fulfillmentIntegration: z.literal("PENDING_PDGLD_28"),
  appealIntegration: z.literal("PENDING_PDGLD_88"),
}).superRefine((value, ctx) => {
  const timed = value.unit === "DAYS";
  if (timed ? value.timeBasis !== "ELAPSED_24_HOURS" || !value.endsAt || Date.parse(value.endsAt) - Date.parse(value.startsAt) !== value.quantity * 86400000
    : value.endsAt !== null || value.timeBasis !== "OFFICIAL_EVENTS_PENDING_POLICY")
    ctx.addIssue({ code: "custom", message: "La unidad y la vigencia no corresponden." });
  if (value.effectId !== `discipline:${value.sanctionId}:issued:v1`)
    ctx.addIssue({ code: "custom", path: ["effectId"], message: "Referencia de efecto inconsistente." });
});
export type SanctionIssuance = z.infer<typeof sanctionIssuanceSchema>;
