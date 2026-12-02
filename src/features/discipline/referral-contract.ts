import { z } from "zod";

const source = {
  schemaVersion: z.literal(1),
  caseId: z.uuid(), rulingId: z.uuid(), sanctionId: z.uuid(),
  leagueId: z.uuid(), seasonId: z.uuid(),
  ruleId: z.uuid(), ruleVersion: z.number().int().positive(),
  articleId: z.uuid(), articleRevision: z.number().int().positive(),
  issuedAt: z.iso.datetime(),
};

/** Private handoff only. No payment, charge or withdrawal is executed by this contract. */
export const disciplinaryReferralSchema = z.discriminatedUnion("kind", [
  z.strictObject({ ...source,
    kind: z.literal("FINE_REFERRAL"),
    reference: z.string(), consumer: z.literal("PDGLD-77"),
    subject: z.strictObject({ kind: z.enum(["PLAYER", "TEAM"]), id: z.uuid() }),
    amount: z.string().regex(/^(?:0|[1-9]\d{0,7})\.\d{2}$/).refine(value => !/^0\.00$/.test(value)),
    currency: z.literal("MXN"),
    status: z.literal("PENDING_BILLING_INTEGRATION"),
  }),
  z.strictObject({ ...source,
    kind: z.literal("TEAM_WITHDRAWAL_REFERRAL"),
    reference: z.string(), consumer: z.literal("PDGLD-87"),
    subject: z.strictObject({ kind: z.literal("TEAM"), id: z.uuid() }),
    status: z.literal("PENDING_WITHDRAWAL_REVIEW"),
  }),
]).superRefine((value, ctx) => {
  const suffix = value.kind === "FINE_REFERRAL" ? "fine" : "withdrawal";
  if (value.reference !== `discipline:${value.sanctionId}:${suffix}:v1`)
    ctx.addIssue({ code: "custom", path: ["reference"], message: "La referencia no corresponde a la sanción." });
});
export type DisciplinaryReferral = z.infer<typeof disciplinaryReferralSchema>;

/** Validate a persisted official handoff, never a browser assertion of authority.
 * The caller must first authorize the actor and load the resolution's immutable snapshot. */
export function readDisciplinaryReferral(input: unknown): DisciplinaryReferral {
  return disciplinaryReferralSchema.parse(input);
}
