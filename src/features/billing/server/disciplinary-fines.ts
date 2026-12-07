import "server-only";
import { Prisma } from "@prisma/client";
import { disciplinaryReferralSchema } from "@/features/discipline/referral-contract";
import type { BillableFine, BillingSeason, FineOrigin } from "../types";
import { authorizeRecipient, BillingError } from "./access";

type Tx = Prisma.TransactionClient;
type Source = {
  sanctionId: string; resolutionId: string; caseId: string; caseReference: string; caseStatus: string;
  caseSeason: string; seasonId: string; leagueId: string; seasonStatus: string;
  teamId: string; clubId: string; registrationId: string | null; sanctionTeamId: string | null;
  amount: string | null; articleId: string; ruleId: string; ruleVersion: number; ruleSeason: string;
  decision: string; issuedAt: Date; decidedBy: string; operationActor: string | null;
  referral: unknown; latest: boolean; restricted: boolean; sanctionType: string; blocksParticipation: boolean;
};

/** Acceso mínimo de Tesorería: no entrega propuestas, motivos disciplinarios ni anexos. */
async function sources(tx: Tx, catalog: readonly BillingSeason[], resolutionId?: string) {
  const scope = catalog.flatMap(season => season.recipients.map(recipient => Prisma.sql`(
    c.season_id=${season.id}::uuid AND ${recipient.kind === "TEAM"
      ? Prisma.sql`s.season_team_id=${recipient.id}::uuid`
      : Prisma.sql`s.registration_id IS NOT NULL AND st.club_id=${recipient.id}::uuid`})`));
  if (!scope.length) return [];
  return tx.$queryRaw<Source[]>(Prisma.sql`SELECT s.id AS "sanctionId",r.id AS "resolutionId",c.id AS "caseId",
    c.reference_number AS "caseReference",c.status AS "caseStatus",c.season_id AS "caseSeason",
    st.season_id AS "seasonId",se.league_id AS "leagueId",se.status AS "seasonStatus",st.id AS "teamId",st.club_id AS "clubId",
    s.registration_id AS "registrationId",s.season_team_id AS "sanctionTeamId",s.amount::text AS amount,ty.code AS "sanctionType",s.blocks_participation AS "blocksParticipation",
    s.article_id AS "articleId",a.competition_rule_id AS "ruleId",cr.version_number AS "ruleVersion",cr.season_id AS "ruleSeason",
    r.decision,r.issued_at AS "issuedAt",r.decided_by AS "decidedBy",op.user_id AS "operationActor",op.new_data->'referral' AS referral,
    NOT EXISTS(SELECT 1 FROM sports_management.disciplinary_rulings newer WHERE newer.case_id=c.id AND newer.version_number>r.version_number) AS latest,
    EXISTS(SELECT 1 FROM sports_management.appeals ap LEFT JOIN sports_management.appeal_decisions ad ON ad.appeal_id=ap.id
      WHERE ap.ruling_id=r.id AND (ap.suspends_sanction OR ad.outcome IN ('MODIFY','REVOKE'))) AS restricted
    FROM sports_management.sanctions s JOIN sports_management.sanction_types ty ON ty.id=s.sanction_type_id JOIN sports_management.disciplinary_rulings r ON r.id=s.ruling_id
    JOIN sports_management.disciplinary_cases c ON c.id=r.case_id JOIN sports_management.seasons se ON se.id=c.season_id
    JOIN sports_management.regulation_articles a ON a.id=s.article_id JOIN sports_management.competition_rules cr ON cr.id=a.competition_rule_id
    LEFT JOIN sports_management.player_registrations pr ON pr.id=s.registration_id AND pr.season_id=c.season_id
    JOIN sports_management.season_teams st ON st.id=COALESCE(s.season_team_id,pr.season_team_id)
    LEFT JOIN sports_management.audit_logs op ON op.id=r.id AND op.action='INSERT' AND op.table_name='disciplinary_case_operations' AND op.entity_id=c.id
    WHERE s.amount IS NOT NULL AND ty.code='FINE' AND (${Prisma.join(scope, " OR ")}) ${resolutionId ? Prisma.sql`AND r.id=${resolutionId}::uuid` : Prisma.empty}
    ORDER BY r.issued_at DESC,s.id`);
}
function validated(row: Source): BillableFine | null {
  const parsed = disciplinaryReferralSchema.safeParse(row.referral);
  if (!parsed.success || parsed.data.kind !== "FINE_REFERRAL" || !row.amount || row.sanctionType !== "FINE" || row.blocksParticipation) return null;
  const source = parsed.data;
  const player = source.subject.kind === "PLAYER";
  if (source.sanctionId !== row.sanctionId || source.rulingId !== row.resolutionId || source.caseId !== row.caseId
    || source.seasonId !== row.caseSeason || row.seasonId !== row.caseSeason || row.ruleSeason !== row.caseSeason
    || source.leagueId !== row.leagueId || source.articleId !== row.articleId || source.ruleId !== row.ruleId
    || source.ruleVersion !== row.ruleVersion || source.issuedAt !== row.issuedAt.toISOString()
    || source.subject.id !== (player ? row.registrationId : row.sanctionTeamId)
    || (player ? row.sanctionTeamId !== null : row.registrationId !== null)
    || row.operationActor !== row.decidedBy || !new Prisma.Decimal(row.amount).equals(source.amount)) return null;
  return { resolutionId: row.resolutionId, sanctionId: row.sanctionId, reference: source.reference,
    caseReference: row.caseReference, subjectKind: source.subject.kind, seasonId: row.caseSeason,
    recipientId: player ? row.clubId : row.teamId, recipientKind: player ? "CLUB" : "TEAM", amount: source.amount };
}
function actionable(row: Source) {
  return row.latest && !row.restricted && ["RESOLVED", "CLOSED"].includes(row.caseStatus)
    && row.seasonStatus !== "CLOSED" && ["PROPOSAL_VALIDATED", "PROPOSAL_MODIFIED"].includes(row.decision);
}
export async function listBillableFines(tx: Tx, actorId: string, catalog: readonly BillingSeason[]) {
  const rows = await sources(tx, catalog);
  const charged = new Set((await tx.charges.findMany({ where: { sanction_id: { in: rows.map(row => row.sanctionId) } }, select: { sanction_id: true } })).map(row => row.sanction_id));
  const counts = new Map<string, number>();
  for (const row of rows) counts.set(row.resolutionId, (counts.get(row.resolutionId) ?? 0) + 1);
  const result: BillableFine[] = [];
  for (const row of rows) {
    const fine = validated(row);
    if (!fine || !actionable(row) || charged.has(fine.sanctionId) || counts.get(row.resolutionId) !== 1) continue;
    await authorizeRecipient(tx, actorId, "CREATE", fine.seasonId, fine.recipientKind === "CLUB"
      ? { kind: "CLUB", clubId: fine.recipientId } : { kind: "TEAM", seasonTeamId: fine.recipientId });
    result.push(fine);
  }
  return result;
}
export async function readFineForCreation(tx: Tx, actorId: string, catalog: readonly BillingSeason[], resolutionId: string) {
  const before = await sources(tx, catalog, resolutionId);
  if (before.length !== 1 || !validated(before[0])) throw new BillingError("RESOLUTION_UNAVAILABLE");
  // Comparte el bloqueo con decideCaseForActor; la propuesta no se convierte en deuda.
  await tx.$queryRaw`SELECT id FROM sports_management.disciplinary_cases WHERE id=${before[0].caseId}::uuid FOR UPDATE`;
  const [row] = await sources(tx, catalog, resolutionId);
  const fine = row && validated(row);
  if (!fine) throw new BillingError("RESOLUTION_UNAVAILABLE");
  await authorizeRecipient(tx, actorId, "CREATE", fine.seasonId, fine.recipientKind === "CLUB"
    ? { kind: "CLUB", clubId: fine.recipientId } : { kind: "TEAM", seasonTeamId: fine.recipientId });
  if (!actionable(row)) throw new BillingError("RESOLUTION_CHANGED");
  return fine;
}

/** La consulta de deuda conserva el origen histórico aunque después se revise la sanción. */
export async function readFineOrigin(tx: Tx, sanctionId: string): Promise<FineOrigin | undefined> {
  const row = await tx.sanctions.findUnique({ where: { id: sanctionId }, select: { ruling_id: true,
    disciplinary_rulings: { select: { disciplinary_cases: { select: { reference_number: true } } } } } });
  if (!row) return;
  const [operation] = await tx.$queryRaw<{ referral: unknown }[]>`SELECT new_data->'referral' AS referral FROM sports_management.audit_logs
    WHERE id=${row.ruling_id}::uuid AND table_name='disciplinary_case_operations'`;
  const parsed = disciplinaryReferralSchema.safeParse(operation?.referral);
  if (!parsed.success || parsed.data.kind !== "FINE_REFERRAL" || parsed.data.sanctionId !== sanctionId || parsed.data.rulingId !== row.ruling_id) return;
  return { resolutionId: row.ruling_id, sanctionId, reference: parsed.data.reference,
    caseReference: row.disciplinary_rulings.disciplinary_cases.reference_number, subjectKind: parsed.data.subject.kind };
}
