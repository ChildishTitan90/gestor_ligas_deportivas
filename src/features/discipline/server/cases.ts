import "server-only";
import { createHash } from "node:crypto";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { getPrisma } from "@/server/db/prisma";
import { requireOperationalUser } from "@/server/auth/session";
import { AuthorizationError, getPermissionGrants, lockAuthorization, type PermissionAction } from "@/server/auth/authorization";
import { assertSeparationOfDuties } from "@/server/auth/authorization-domain";
import { articleSchema, consequences, consequenceLabel } from "../contract";
import { disciplinaryReferralSchema, type DisciplinaryReferral } from "../referral-contract";
import { sanctionIssuanceSchema, type SanctionIssuance } from "../effects-contract";
import { caseDecisionSchema, resolutionPolicySchema } from "../case-contract";

type Tx = Prisma.TransactionClient;
export class CaseError extends Error {}
const hash = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
async function caseGrants(tx: Tx, actorId: string, action: PermissionAction = "READ") {
  const grants = await getPermissionGrants(tx, actorId, "discipline", action);
  const roles = await tx.roles.findMany({ where: { code: { in: action === "READ" ? ["DISCIPLINARY_BOARD", "SUPERADMIN"] : ["DISCIPLINARY_BOARD"] } }, select: { id: true } });
  return grants.filter(g => roles.some(role => role.id === g.roleId) && !g.clubId && (!g.contextOnly || !!g.leagueId));
}
async function authorize(tx: Tx, actorId: string, leagueId: string, action: PermissionAction = "READ") {
  const grants = await caseGrants(tx, actorId, action);
  if (!grants.some(g => !g.leagueId || g.leagueId === leagueId)) throw new AuthorizationError();
}
export async function canReadCases() {
  const actor = await requireOperationalUser();
  return getPrisma().$transaction(async tx => (await caseGrants(tx, actor.id)).length > 0);
}
export async function listCasesForActor(actorId: string, input: unknown) {
  const parsed = z.strictObject({ season: z.uuid().optional(), q: z.string().trim().max(160).optional(), page: z.coerce.number().int().min(1).max(100000).default(1) }).safeParse(input);
  if (!parsed.success) throw new CaseError("INVALID");
  const { season, q, page } = parsed.data;
  return getPrisma().$transaction(async tx => {
    const grants = await caseGrants(tx, actorId);
    if (!grants.length) throw new AuthorizationError();
    const seasons = await tx.seasons.findMany({ where: { leagues: { is_active: true }, ...(grants.some(g => !g.leagueId) ? {} : { league_id: { in: grants.flatMap(g => g.leagueId ? [g.leagueId] : []) } }) }, select: { id: true, name: true, league_id: true, leagues: { select: { name: true } } }, orderBy: [{ start_date: "desc" }, { id: "asc" }] });
    if (season && !seasons.some(s => s.id === season)) throw new AuthorizationError();
    const where: Prisma.disciplinary_casesWhereInput = { season_id: { in: season ? [season] : seasons.map(s => s.id) }, ...(q ? { OR: [{ reference_number: { contains: q, mode: "insensitive" } }, { description: { contains: q, mode: "insensitive" } }] } : {}) };
    const count = await tx.disciplinary_cases.count({ where });
    const rows = await tx.disciplinary_cases.findMany({ where, select: { id: true, reference_number: true, status: true, description: true, created_at: true, seasons: { select: { name: true, leagues: { select: { name: true } } } } }, orderBy: [{ created_at: "desc" }, { id: "asc" }], take: 25, skip: (page - 1) * 25 });
    return { seasons, rows: rows.map(row => ({ ...row, created_at: row.created_at.toISOString() })), count, page };
  }, { isolationLevel: "RepeatableRead" });
}
export async function listCases(input: unknown) { return listCasesForActor((await requireOperationalUser()).id, input); }

async function loadCase(tx: Tx, actorId: string, caseId: string, action: PermissionAction = "READ") {
  if (!z.uuid().safeParse(caseId).success) throw new AuthorizationError();
  const row = await tx.disciplinary_cases.findUnique({ where: { id: caseId }, select: { id: true, season_id: true, reference_number: true, status: true, description: true, event_id: true, created_at: true,
    seasons: { select: { name: true, status: true, league_id: true, leagues: { select: { name: true, is_active: true } } } } } });
  if (!row || !row.seasons.leagues.is_active) throw new AuthorizationError();
  await authorize(tx, actorId, row.seasons.league_id, action);
  return row;
}
type Origin = { eventId: string; eventCode: string; reportId: string; reportVersion: number; reportStatus: string; matchId: string; matchNumber: string; matchSeasonId: string; homeTeamId: string; awayTeamId: string; capturedBy: string; ruleId: string | null; teamId: string | null; teamName: string | null; registrationId: string | null; registrationReference: string | null; jersey: number | null; lineupTeamId: string | null; registrationSeasonId: string | null; teamSeasonId: string | null; description: string | null };
async function origin(tx: Tx, eventId: string | null) {
  if (!eventId) return null;
  const rows = await tx.$queryRaw<Origin[]>`SELECT e.id AS "eventId",et.code AS "eventCode",r.id AS "reportId",r.version AS "reportVersion",r.status AS "reportStatus",r.captured_by AS "capturedBy",
    m.home_team_id AS "homeTeamId",m.away_team_id AS "awayTeamId",m.id AS "matchId",m.number AS "matchNumber",m.season_id AS "matchSeasonId",COALESCE(stage.competition_rule_id,sc.competition_rule_id) AS "ruleId",
    e.season_team_id AS "teamId",t.name AS "teamName",l.registration_id AS "registrationId",pr.reference_number AS "registrationReference",l.jersey_number AS jersey,
    l.season_team_id AS "lineupTeamId",pr.season_id AS "registrationSeasonId",st.season_id AS "teamSeasonId",e.description
    FROM sports_management.match_events e JOIN sports_management.event_types et ON et.id=e.event_type_id
    JOIN sports_management.match_reports r ON r.id=e.match_report_id JOIN sports_management.matches m ON m.id=r.match_id
    LEFT JOIN sports_management.groups g ON g.id=m.group_id LEFT JOIN sports_management.season_categories sc ON sc.id=g.season_category_id
    LEFT JOIN sports_management.competition_stages stage ON stage.id=m.stage_id
    LEFT JOIN sports_management.season_teams st ON st.id=e.season_team_id LEFT JOIN sports_management.teams t ON t.id=st.team_id
    LEFT JOIN sports_management.lineups l ON l.id=e.lineup_id AND l.match_report_id=r.id
    LEFT JOIN sports_management.player_registrations pr ON pr.id=l.registration_id WHERE e.id=${eventId}::uuid`;
  return rows[0] ?? null;
}
async function buildProposal(tx: Tx, row: Awaited<ReturnType<typeof loadCase>>, source: Origin | null) {
  if (!source?.ruleId || source.reportStatus !== "CONFIRMED" || source.matchSeasonId !== row.season_id) return { available: false as const, code: "SOURCE_PENDING" };
  const rule = await tx.competition_rules.findUnique({ where: { id: source.ruleId }, select: { id: true, status: true, version_number: true, season_id: true, approved_by: true, approved_at: true } });
  const parameter = await tx.competition_rule_parameters.findUnique({ where: { competition_rule_id_parameter_key: { competition_rule_id: source.ruleId, parameter_key: "disciplinaryResolution" } }, select: { parameter_value: true, requires_validation: true, validated_by: true } });
  const policy = resolutionPolicySchema.safeParse(parameter?.parameter_value);
  if (!rule || rule.season_id !== row.season_id || rule.status !== "APPROVED" || !rule.approved_by || !rule.approved_at || !parameter?.validated_by || parameter.requires_validation || !policy.success) return { available: false as const, code: "RULES_PENDING" };
  const mapping = policy.data.rules.find(r => r.eventCode === source.eventCode);
  if (!mapping) return { available: false as const, code: "RULES_PENDING" };
  const article = await tx.regulation_articles.findUnique({ where: { id: mapping.articleId }, select: { id: true, competition_rule_id: true, number: true, description: true, parameters: true, revision: true, sanction_type_id: true, sanction_types: { select: { code: true } } } });
  const parsed = articleSchema.safeParse(article && { number: article.number, description: article.description, configuration: article.parameters });
  if (!article || article.competition_rule_id !== rule.id || !parsed.success || parsed.data.configuration.source.origin !== "DOCUMENTED" || !parsed.data.configuration.source.confirmed) return { available: false as const, code: "CATALOG_PENDING" };
  const config = parsed.data.configuration;
  if (config.consequence.type !== article.sanction_types.code) return { available: false as const, code: "CATALOG_PENDING" };
  // Other effects need their own approved contracts. Never silently omit them.
  if (!["MATCHES", "MATCHDAYS", "TIME", "FINE", "TEAM_WITHDRAWAL"].includes(config.consequence.type) || (config.consequence.type === "TIME" && config.consequence.unit !== "DAYS")) return { available: false as const, code: "EFFECT_PENDING" };
  if (!source.teamId || ![source.homeTeamId, source.awayTeamId].includes(source.teamId) || source.teamSeasonId !== row.season_id || (config.target === "PLAYER" && (!source.registrationId || source.registrationSeasonId !== row.season_id || source.lineupTeamId !== source.teamId))) return { available: false as const, code: "SUBJECT_PENDING" };
  // Referral-only decisions cannot implicitly block participation before the receiving procedure.
  if (["FINE", "TEAM_WITHDRAWAL"].includes(config.consequence.type) && mapping.blocksParticipation)
    return { available: false as const, code: "EFFECT_PENDING" };
  const snapshot = { ruleId: rule.id, ruleVersion: rule.version_number, articleId: article.id, articleRevision: article.revision, article: parsed.data, policy: policy.data, eventId: source.eventId, eventCode: source.eventCode, reportId: source.reportId, matchId: source.matchId, description: source.description, reportVersion: source.reportVersion, subjectId: config.target === "PLAYER" ? source.registrationId! : source.teamId, blocksParticipation: mapping.blocksParticipation };
  return { available: true as const, token: hash(snapshot), snapshot, sanctionTypeId: article.sanction_type_id, label: consequenceLabel(config.consequence),
    modificationLimits: policy.data.modifications === "NOT_ALLOWED" ? null : policy.data.modifications.limits.find(limit => limit.articleId === article.id) ?? null };
}
export async function readCaseForActor(actorId: string, caseId: string) {
  return getPrisma().$transaction(async tx => {
    const row = await loadCase(tx, actorId, caseId);
    const candidate = await origin(tx, row.event_id);
    const source = candidate?.matchSeasonId === row.season_id ? candidate : null;
    const proposal = await buildProposal(tx, row, source);
    const rulings = await tx.disciplinary_rulings.findMany({ where: { case_id: caseId }, orderBy: { version_number: "desc" }, select: { id: true, version_number: true, decision: true, reason: true, issued_at: true, users: { select: { username: true } }, sanctions: { select: { id: true, starts_at: true, ends_at: true, quantity: true, amount: true, blocks_participation: true, sanction_types: { select: { name: true, code: true } } } } } });
    const operationRecords = await tx.audit_logs.findMany({ where: { table_name: "disciplinary_case_operations", entity_id: caseId, id: { in: rulings.map(r => r.id) } }, select: { id: true, new_data: true } });
    const referrals = new Map(operationRecords.flatMap(record => {
      const saved = z.object({ referral: disciplinaryReferralSchema }).safeParse(record.new_data);
      return saved.success ? [[record.id, saved.data.referral] as const] : [];
    }));
    const modifications = new Map(operationRecords.flatMap(record => {
      const saved = z.object({ modification: z.object({ originalQuantity: z.number(), appliedQuantity: z.number(), min: z.number(), max: z.number() }) }).safeParse(record.new_data);
      return saved.success ? [[record.id, saved.data.modification] as const] : [];
    }));
    let canDecide = false;
    try { await authorize(tx, actorId, row.seasons.league_id, "APPROVE"); await assertSeparationOfDuties(tx, actorId, { kind: "disciplinary-resolution", caseId }); canDecide = true; }
    catch (error) { if (!(error instanceof AuthorizationError)) throw error; }
    const evidenceCount = await tx.case_evidence.count({ where: { case_id: caseId } });
    return { id: row.id, reference: row.reference_number, status: row.status, description: row.description, createdAt: row.created_at.toISOString(), season: row.seasons.name, league: row.seasons.leagues.name,
      version: rulings[0]?.version_number ?? 0, canDecide: canDecide && ["OPEN", "UNDER_ANALYSIS"].includes(row.status) && row.seasons.status !== "CLOSED", evidenceCount,
      source: source ? { matchNumber: source.matchNumber, eventCode: source.eventCode, reportStatus: source.reportStatus, reportVersion: source.reportVersion, team: source.teamName, registration: source.registrationReference, jersey: source.jersey } : null,
      proposal: proposal.available ? { available: true as const, token: proposal.token, label: proposal.label, modificationLimits: proposal.modificationLimits, snapshot: proposal.snapshot } : proposal,
      rulings: rulings.map(r => ({ id: r.id, referral: referrals.get(r.id) ?? null, modification: modifications.get(r.id) ?? null, version: r.version_number, decision: r.decision, reason: r.reason, issuedAt: r.issued_at.toISOString(), authority: r.users.username, sanctions: r.sanctions.map(s => ({ id: s.id, type: consequences[s.sanction_types.code as keyof typeof consequences] ?? s.sanction_types.name, startsAt: s.starts_at.toISOString(), endsAt: s.ends_at?.toISOString() ?? null, quantity: s.quantity, amount: s.amount?.toString() ?? null, blocksParticipation: s.blocks_participation })) })) };
  }, { isolationLevel: "RepeatableRead", timeout: 15000 });
}
export async function readCase(caseId: string) { return readCaseForActor((await requireOperationalUser()).id, caseId); }

export async function decideCaseForActor(actorId: string, input: unknown) {
  const parsed = caseDecisionSchema.safeParse(input);
  if (!parsed.success) throw new CaseError("INVALID");
  const data = parsed.data;
  return getPrisma().$transaction(async tx => {
    await lockAuthorization(tx);
    await tx.$queryRaw`SELECT id FROM sports_management.disciplinary_cases WHERE id=${data.caseId}::uuid FOR UPDATE`;
    const row = await loadCase(tx, actorId, data.caseId, "APPROVE");
    await assertSeparationOfDuties(tx, actorId, { kind: "disciplinary-resolution", caseId: data.caseId });
    const receipt = await tx.audit_logs.findUnique({ where: { id: data.operationId }, select: { user_id: true, table_name: true, entity_id: true, new_data: true } });
    const contentHash = hash(data);
    if (receipt) {
      const saved = receipt.new_data as { hash?: string; rulingId?: string; referral?: unknown } | null;
      if (receipt.user_id !== actorId || receipt.table_name !== "disciplinary_case_operations" || receipt.entity_id !== data.caseId || saved?.hash !== contentHash || !saved.rulingId) throw new CaseError("OPERATION_CONFLICT");
      const referral = saved.referral ? disciplinaryReferralSchema.parse(saved.referral) : null;
      return { rulingId: saved.rulingId, replayed: true, ...(referral ? { referral } : {}) };
    }
    await tx.$queryRaw`SELECT id FROM sports_management.seasons WHERE id=${row.season_id}::uuid FOR SHARE`;
    const season = await tx.seasons.findUniqueOrThrow({ where: { id: row.season_id }, select: { status: true } });
    if (!["OPEN", "UNDER_ANALYSIS"].includes(row.status) || season.status === "CLOSED") throw new CaseError("CLOSED");
    const last = await tx.disciplinary_rulings.findFirst({ where: { case_id: row.id }, orderBy: { version_number: "desc" }, select: { id: true, version_number: true } });
    if ((last?.version_number ?? 0) !== data.expectedVersion) throw new CaseError("STALE");
    let source = await origin(tx, row.event_id);
    if (source) {
      await tx.$queryRaw`SELECT id FROM sports_management.match_reports WHERE id=${source.reportId}::uuid FOR SHARE`;
      if (source.ruleId) {
        await tx.$queryRaw`SELECT id FROM sports_management.competition_rules WHERE id=${source.ruleId}::uuid FOR SHARE`;
        await tx.$queryRaw`SELECT id FROM sports_management.competition_rule_parameters WHERE competition_rule_id=${source.ruleId}::uuid FOR SHARE`;
        await tx.$queryRaw`SELECT id FROM sports_management.regulation_articles WHERE competition_rule_id=${source.ruleId}::uuid FOR SHARE`;
      }
      source = await origin(tx, row.event_id);
    }
    const proposal = await buildProposal(tx, row, source);
    if (!proposal.available) throw new CaseError(proposal.code);
    if (proposal.token !== data.proposalToken) throw new CaseError("STALE");
    const originalConsequence = proposal.snapshot.article.configuration.consequence;
    let modification: { originalQuantity: number; appliedQuantity: number; min: number; max: number } | null = null;
    if (data.action === "modify") {
      const policy = proposal.snapshot.policy.modifications;
      const limits = policy === "NOT_ALLOWED" ? undefined : policy.limits.find(limit => limit.articleId === proposal.snapshot.articleId);
      if (!limits || !("quantity" in originalConsequence)) throw new CaseError("MODIFICATION_PENDING");
      if (data.quantity === undefined || data.quantity < limits.min || data.quantity > limits.max || data.quantity === originalConsequence.quantity)
        throw new CaseError("MODIFICATION_INVALID");
      const adjusted = articleSchema.safeParse({ ...proposal.snapshot.article, configuration: {
        ...proposal.snapshot.article.configuration, consequence: { ...originalConsequence, quantity: data.quantity },
      } });
      if (!adjusted.success) throw new CaseError("MODIFICATION_INVALID");
      modification = { originalQuantity: originalConsequence.quantity, appliedQuantity: data.quantity, min: limits.min, max: limits.max };
    }
    await tx.$queryRaw`SELECT set_config('app.user_id',${actorId},true),set_config('app.reason','Resolución de expediente disciplinario',true)`;
    const now = new Date();
    const ruling = await tx.disciplinary_rulings.create({ data: { id: data.operationId, case_id: row.id, version_number: data.expectedVersion + 1, replaces_ruling_id: last?.id, decided_by: actorId, issued_at: now, decision: data.action === "modify" ? "PROPOSAL_MODIFIED" : data.action === "validate" ? "PROPOSAL_VALIDATED" : "PROPOSAL_REJECTED", reason: data.reason }, select: { id: true } });
    let issuance: SanctionIssuance | null = null;
    let referral: DisciplinaryReferral | null = null;
    if (data.action !== "reject") {
      const { consequence, target } = proposal.snapshot.article.configuration;
      if (consequence.type === "FINE" || consequence.type === "TEAM_WITHDRAWAL") {
        const sanction = await tx.sanctions.create({ data: {
          ruling_id: ruling.id, article_id: proposal.snapshot.articleId, sanction_type_id: proposal.sanctionTypeId,
          registration_id: target === "PLAYER" ? proposal.snapshot.subjectId : null,
          season_team_id: target === "TEAM" ? proposal.snapshot.subjectId : null,
          starts_at: now, ends_at: null, quantity: null,
          amount: consequence.type === "FINE" ? new Prisma.Decimal(consequence.amount) : null,
          blocks_participation: false,
        }, select: { id: true } });
        const common = {
          schemaVersion: 1, caseId: row.id, rulingId: ruling.id, sanctionId: sanction.id,
          leagueId: row.seasons.league_id, seasonId: row.season_id,
          ruleId: proposal.snapshot.ruleId, ruleVersion: proposal.snapshot.ruleVersion,
          articleId: proposal.snapshot.articleId, articleRevision: proposal.snapshot.articleRevision,
          issuedAt: now.toISOString(), subject: { kind: target, id: proposal.snapshot.subjectId },
        };
        referral = disciplinaryReferralSchema.parse(consequence.type === "FINE" ? {
          ...common, kind: "FINE_REFERRAL", reference: `discipline:${sanction.id}:fine:v1`,
          consumer: "PDGLD-77", amount: consequence.amount, currency: consequence.currency,
          status: "PENDING_BILLING_INTEGRATION",
        } : {
          ...common, kind: "TEAM_WITHDRAWAL_REFERRAL", reference: `discipline:${sanction.id}:withdrawal:v1`,
          consumer: "PDGLD-87", status: "PENDING_WITHDRAWAL_REVIEW",
        });
      } else {
      if (!("quantity" in consequence)) throw new CaseError("EFFECT_PENDING");
      const quantity = modification?.appliedQuantity ?? consequence.quantity;
      const endsAt = consequence.type === "TIME" ? new Date(now.getTime() + quantity * 86400000) : null;
      if (endsAt && !Number.isFinite(endsAt.getTime())) throw new CaseError("MODIFICATION_INVALID");
      const sanction = await tx.sanctions.create({ data: { ruling_id: ruling.id, article_id: proposal.snapshot.articleId, sanction_type_id: proposal.sanctionTypeId,
        registration_id: target === "PLAYER" ? proposal.snapshot.subjectId : null, season_team_id: target === "TEAM" ? proposal.snapshot.subjectId : null,
        starts_at: now, ends_at: endsAt, quantity, blocks_participation: proposal.snapshot.blocksParticipation }, select: { id: true } });
      issuance = sanctionIssuanceSchema.parse({
        schemaVersion: 1, kind: "SANCTION_ISSUED", effectId: `discipline:${sanction.id}:issued:v1`,
        operationId: data.operationId, caseId: row.id, rulingId: ruling.id, sanctionId: sanction.id,
        leagueId: row.seasons.league_id, seasonId: row.season_id,
        ruleId: proposal.snapshot.ruleId, ruleVersion: proposal.snapshot.ruleVersion,
        articleId: proposal.snapshot.articleId, articleRevision: proposal.snapshot.articleRevision,
        subject: { kind: target, id: proposal.snapshot.subjectId },
        unit: consequence.type === "TIME" ? "DAYS" : consequence.type, quantity,
        startsAt: now.toISOString(), endsAt: endsAt?.toISOString() ?? null,
        timeBasis: consequence.type === "TIME" ? "ELAPSED_24_HOURS" : "OFFICIAL_EVENTS_PENDING_POLICY",
        blocksParticipation: proposal.snapshot.blocksParticipation,
        fulfillmentIntegration: "PENDING_PDGLD_28", appealIntegration: "PENDING_PDGLD_88",
      });
      }
    }
    // A rejected proposal does not absolve or close the case.
    await tx.disciplinary_cases.update({ where: { id: row.id }, data: { status: data.action !== "reject" ? "RESOLVED" : "UNDER_ANALYSIS" }, select: { id: true } });
    await tx.audit_logs.create({ data: { id: data.operationId, user_id: actorId, action: "INSERT", table_name: "disciplinary_case_operations", entity_id: row.id, reason: "Acuse y fuente versionada de resolución", new_data: { hash: contentHash, rulingId: ruling.id, snapshot: proposal.snapshot, modification, issuance, referral } }, select: { id: true } });
    return { rulingId: ruling.id, replayed: false, ...(referral ? { referral } : {}) };
  }, { timeout: 15000 });
}
export async function decideCase(input: unknown) { return decideCaseForActor((await requireOperationalUser()).id, input); }

export async function readCaseReceiptForActor(actorId: string, caseId: string, operationId: string) {
  if (!z.uuid().safeParse(operationId).success) throw new AuthorizationError();
  return getPrisma().$transaction(async tx => {
    await loadCase(tx, actorId, caseId);
    const receipt = await tx.audit_logs.findUnique({ where: { id: operationId }, select: { user_id: true, table_name: true, entity_id: true, new_data: true } });
    if (!receipt) return null;
    if (receipt.user_id !== actorId || receipt.entity_id !== caseId || receipt.table_name !== "disciplinary_case_operations") throw new AuthorizationError();
    const saved = receipt.new_data as { rulingId: string; referral?: unknown };
    const referral = saved.referral ? disciplinaryReferralSchema.parse(saved.referral) : null;
    return { rulingId: saved.rulingId, ...(referral ? { referral } : {}) };
  });
}
export async function readCaseReceipt(caseId: string, operationId: string) { return readCaseReceiptForActor((await requireOperationalUser()).id, caseId, operationId); }

/** Authorized handoff for future PDGLD-28/88 consumers; null means legacy/rejected/no contract.
 * Does not apply fulfillment, recalculate eligibility, or suspend a sanction. */
export async function readCaseIssuanceForActor(actorId: string, caseId: string, rulingId: string) {
  if (!z.uuid().safeParse(rulingId).success) throw new AuthorizationError();
  return getPrisma().$transaction(async tx => {
    await loadCase(tx, actorId, caseId);
    const ruling = await tx.disciplinary_rulings.findFirst({ where: { id: rulingId, case_id: caseId }, select: { id: true } });
    if (!ruling) throw new AuthorizationError();
    const operation = await tx.audit_logs.findUnique({ where: { id: rulingId }, select: { table_name: true, entity_id: true, new_data: true } });
    if (!operation || operation.table_name !== "disciplinary_case_operations" || operation.entity_id !== caseId) return null;
    const parsed = z.object({ issuance: sanctionIssuanceSchema }).safeParse(operation.new_data);
    if (!parsed.success) return null;
    const issuance = parsed.data.issuance;
    if (issuance.caseId !== caseId || issuance.rulingId !== rulingId || issuance.operationId !== rulingId) throw new AuthorizationError();
    const sanction = await tx.sanctions.findFirst({ where: { id: issuance.sanctionId, ruling_id: rulingId, article_id: issuance.articleId }, select: { id: true } });
    if (!sanction) throw new AuthorizationError();
    return issuance;
  });
}

/** Private, authorized consultation of the persisted referral; never creates a charge or withdrawal. */
export async function readCaseReferralForActor(actorId: string, caseId: string, rulingId: string) {
  if (!z.uuid().safeParse(rulingId).success) throw new AuthorizationError();
  return getPrisma().$transaction(async tx => {
    await loadCase(tx, actorId, caseId);
    const ruling = await tx.disciplinary_rulings.findFirst({ where: { id: rulingId, case_id: caseId }, select: { id: true } });
    if (!ruling) throw new AuthorizationError();
    const operation = await tx.audit_logs.findUnique({ where: { id: rulingId }, select: { entity_id: true, table_name: true, new_data: true } });
    if (!operation || operation.entity_id !== caseId || operation.table_name !== "disciplinary_case_operations") return null;
    const saved = z.object({ referral: disciplinaryReferralSchema }).safeParse(operation.new_data);
    if (!saved.success) return null;
    const referral = saved.data.referral;
    if (referral.caseId !== caseId || referral.rulingId !== rulingId) throw new AuthorizationError();
    const sanction = await tx.sanctions.findFirst({ where: { id: referral.sanctionId, ruling_id: rulingId, article_id: referral.articleId }, select: { id: true } });
    if (!sanction) throw new AuthorizationError();
    return referral;
  });
}
