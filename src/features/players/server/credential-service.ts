import "server-only";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { z } from "zod";
import { getPrisma } from "@/server/db/prisma";
import { Prisma } from "@prisma/client";
import { AuthorizationError } from "@/server/auth/authorization";
import { assertPlayerRegistrationRead, lockPlayerTeamContext } from "./access";
import { lockEligibilityIdentity, assessPlayerEligibility } from "./eligibility-assessment";
import { resolveRegistrationDocuments } from "./registration-document-requirements";
import { readCategoryDocumentState } from "./category-document-requirements";
import { minorAtDate } from "../document-rules";
import { currentPlayerPhotos } from "./match-photos";
import { readRegistrationLabels } from "./registration-labels";
import { createSupabasePlayerDocumentStorage } from "./supabase-document-storage";
import type {PrivatePlayerDocumentStorage} from "./document-storage";
import { renderCredentialImage } from "./credential-image";
import type { CredentialRead, PlayerCredentialVersion, PublicCredentialVerification } from "../credential-contract";

type Row = { id: string; registration_id: string; version: number; source_hash: string; snapshot: PlayerCredentialVersion; image_data: Uint8Array; valid_until: Date };
const credentialToday = () => new Intl.DateTimeFormat("en-CA", {timeZone:"America/Mexico_City"}).format(new Date());
const digest = (s: string | Uint8Array) => createHash("sha256").update(s).digest("hex");
export async function authorizeCredential(tx: Prisma.TransactionClient, actorId: string, id: string) {
  if (!z.uuid().safeParse(id).success) throw new AuthorizationError();
  const reg = await tx.player_registrations.findUnique({ where: { id }, select: { season_team_id: true } });
  if (!reg) throw new AuthorizationError();
  return assertPlayerRegistrationRead(tx, actorId, id, reg.season_team_id);
}

/** Efecto de operaciones POST autorizadas, nunca de una consulta pública o GET. */
export async function ensurePlayerCredentialForActor(actorId: string, id: string, storage?:PrivatePlayerDocumentStorage, action: "UPDATE" | "APPROVE" = "UPDATE") {
  return getPrisma().$transaction(async tx => {
    const context = await authorizeCredential(tx, actorId, id);
    await lockPlayerTeamContext(tx, actorId, context.seasonTeamId, action);
    await lockEligibilityIdentity(tx, id);
    const reg = await tx.player_registrations.findUniqueOrThrow({ where: { id }, select: { reference_number: true, jersey_number: true, status: true, registered_at: true, people: { select: { birth_date: true, identity_version: true } } } });
    const season = await tx.seasons.findUniqueOrThrow({ where: { id: context.seasonId }, select: { end_date: true, leagues: { select: { name: true } } } });
    const photo = (await currentPlayerPhotos(tx, [id])).get(id);
    if (!photo) return { issued: false, reason: "PHOTO_REQUIRED" };
    const reference = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Mexico_City" }).format(reg.registered_at);
    const minor = minorAtDate(reg.people.birth_date?.toISOString().slice(0, 10) ?? null, reference);
    const { combined } = await resolveRegistrationDocuments(tx, actorId, id, context, minor);
    const documents = await readCategoryDocumentState(tx, id, reg.people.identity_version, combined);
    const assessment = await assessPlayerEligibility(tx, id, [context], true);
    if (reg.status !== "ACTIVE" || !documents.dossierComplete || !assessment.ready || season.end_date.toISOString().slice(0,10) < credentialToday()) return { issued: false, reason: "REQUIREMENTS_PENDING" };
    const participations = await tx.player_category_participations.findMany({ where: { origin_registration_id: id, status: "AUTHORIZED" }, select: { id: true, target_season_team_id: true, target_season_category_id: true, season_teams: { select: { teams: { select: { name: true } } } }, player_category_levels: { select: { season_categories: { select: { categories: { select: { name: true } } } } } } }, orderBy: { id: "asc" } });
    const labels = await readRegistrationLabels(tx, id);
    const sourceHash = digest(JSON.stringify([assessment.fingerprint, combined.fingerprint, photo.documentId, photo.file.sha256, labels, reg.jersey_number, participations]));
    const [previous] = await tx.$queryRaw<Row[]>`SELECT id,source_hash,version FROM sports_management.player_credentials WHERE registration_id=${id}::uuid ORDER BY version DESC LIMIT 1`;
    if (previous?.source_hash === sourceHash) return { issued: true, documentId: previous.id, replayed: true };
    const documentId = randomUUID(), token = randomBytes(32).toString("base64url"), version = (previous?.version ?? 0) + 1;
    const snapshot: PlayerCredentialVersion = { documentId, registrationId: id, seasonId: context.seasonId, originSeasonTeamId: context.seasonTeamId, originSeasonCategoryId: context.seasonCategoryId,
      referenceNumber: `CD-${documentId.toUpperCase()}`, registrationReference: reg.reference_number, version, previousDocumentId: previous?.id ?? null,
      issuedAt: new Date().toISOString(), validUntil: season.end_date.toISOString().slice(0, 10), identityVersion: reg.people.identity_version, playerName: labels.name,
      photo: { documentId: photo.documentId, identityVersion: photo.identityVersion, authorizedUrl: "" }, leagueName: season.leagues.name, seasonName: labels.season, clubName: labels.club, teamName: labels.team, categoryName: labels.category, jerseyNumber: reg.jersey_number,
      participations: participations.map(p => ({ participationId: p.id, seasonTeamId: p.target_season_team_id, seasonCategoryId: p.target_season_category_id, teamName: p.season_teams.teams.name, categoryName: p.player_category_levels.season_categories.categories.name })) };
    const bytes = await (storage ?? createSupabasePlayerDocumentStorage()).read(photo.file.storage_key, 10485760, photo.file.mime_type);
    if (BigInt(bytes.length) !== photo.file.size_bytes || digest(bytes) !== photo.file.sha256) throw new AuthorizationError();
    const origin = new URL(process.env.NEXTAUTH_URL ?? "http://127.0.0.1:3000").origin;
    snapshot.verificationUrl = `${origin}/verify/player-credentials/${token}`;
    const image = await renderCredentialImage(snapshot, bytes, snapshot.verificationUrl);
    await tx.$executeRaw`INSERT INTO sports_management.player_credentials(id,registration_id,season_id,photo_file_id,version,source_hash,reference_number,verification_token_hash,snapshot,image_data,generated_by,valid_until)
      VALUES(${documentId}::uuid,${id}::uuid,${context.seasonId}::uuid,${photo.file.id}::uuid,${version},${sourceHash},${snapshot.referenceNumber},${digest(token)},${JSON.stringify(snapshot)}::jsonb,${image},${actorId}::uuid,${season.end_date}::date)`;
    await tx.audit_logs.create({ data: { user_id: actorId, action: "PLAYER_CREDENTIAL_AUTO_ISSUED", table_name: "player_credentials", entity_id: documentId, reason: "Expediente completo, registro habilitado y fotografía aprobada", new_data: { registrationId: id, version, sourceHash } } });
    return { issued: true, documentId, replayed: false };
  }, { timeout: 30000 });
}

export async function readPlayerCredentialForActor(actorId: string, id: string):Promise<CredentialRead> {
  return getPrisma().$transaction(async tx => { const context=await authorizeCredential(tx, actorId, id); let canReconcile=false; try{await lockPlayerTeamContext(tx,actorId,context.seasonTeamId,"UPDATE");canReconcile=true;}catch(error){if(!(error instanceof AuthorizationError))throw error;} return {...await readCredentialInContext(tx, id),canReconcile}; });
}
/** Consumidor ya autorizó el registro o el partido y la pertenencia a su plantilla. */
export async function readCredentialInContext(tx: Prisma.TransactionClient, id: string):Promise<Omit<CredentialRead,"canReconcile">> {
  return (await readCredentialsInContext(tx, [id])).get(id)!;
}

/** El consumidor ya autorizó cada inscripción. Un plantel se consulta por lote,
 * sin omitir las comprobaciones de identidad, foto, dorsal, vigencia o bajas. */
export async function readCredentialsInContext(tx: Prisma.TransactionClient, registrationIds: readonly string[]): Promise<Map<string, Omit<CredentialRead,"canReconcile">>> {
  const ids = [...new Set(registrationIds)];
  const result = new Map<string, Omit<CredentialRead,"canReconcile">>();
  if (!ids.length) return result;
  const rows = await tx.$queryRaw<Row[]>`SELECT DISTINCT ON (registration_id) id,registration_id,version,source_hash,snapshot,valid_until
    FROM sports_management.player_credentials WHERE registration_id IN (${Prisma.join(ids.map(id => Prisma.sql`${id}::uuid`))})
    ORDER BY registration_id,version DESC`;
  const registrations = await tx.player_registrations.findMany({ where: { id: { in: ids } }, select: { id:true,status:true,withdrawn_at:true,jersey_number:true,people:{select:{identity_version:true}} } });
  if (registrations.length !== ids.length) throw new AuthorizationError();
  const photos = await currentPlayerPhotos(tx, ids);
  const seasons = await tx.seasons.findMany({where:{id:{in:[...new Set(rows.map(row=>row.snapshot.seasonId))]}},select:{id:true,status:true}});
  const participations = await tx.player_category_participations.findMany({where:{origin_registration_id:{in:ids},status:"AUTHORIZED"},select:{id:true,origin_registration_id:true},orderBy:{id:"asc"}});
  const today = credentialToday();
  const byRegistration = new Map(rows.map(row => [row.registration_id,row]));
  for (const reg of registrations) {
    const row = byRegistration.get(reg.id);
    if (!row) { result.set(reg.id,{credential:null,state:"NOT_ISSUED",sportsStatus:reg.status}); continue; }
    const season = seasons.find(season=>season.id===row.snapshot.seasonId);
    if (!season) throw new AuthorizationError();
    const participationChanged = JSON.stringify(participations.filter(p=>p.origin_registration_id===reg.id).map(p=>p.id)) !== JSON.stringify(row.snapshot.participations.map(p=>p.participationId));
    const state = reg.withdrawn_at || reg.status==="WITHDRAWN" ? "REVOKED" : season.status==="CLOSED" || row.valid_until.toISOString().slice(0,10)<today ? "EXPIRED" : participationChanged || reg.jersey_number!==row.snapshot.jerseyNumber || reg.people.identity_version!==row.snapshot.identityVersion || photos.get(reg.id)?.documentId!==row.snapshot.photo?.documentId ? "REVIEW_REQUIRED" : "CURRENT";
    result.set(reg.id,{credential:row.snapshot,state,sportsStatus:reg.status});
  }
  return result;
}
export async function readPlayerCredentialImage(actorId: string, id: string, expectedDocumentId?: string) {
  return getPrisma().$transaction(async tx => { await authorizeCredential(tx, actorId, id);
    const state = await readCredentialInContext(tx, id);
    if (!state.credential || state.state !== "CURRENT" || (expectedDocumentId && state.credential.documentId !== expectedDocumentId)) throw new AuthorizationError();
    const [row] = await tx.$queryRaw<Row[]>`SELECT image_data FROM sports_management.player_credentials WHERE id=${state.credential.documentId}::uuid`;
    return row.image_data;
  });
}
export async function verifyPlayerCredential(token: string): Promise<PublicCredentialVerification> {
  if (!/^[A-Za-z0-9_-]{43}$/.test(token)) return { result: "UNAVAILABLE", credential: null };
  return getPrisma().$transaction(async tx => {
    const [row] = await tx.$queryRaw<Row[]>`SELECT id,registration_id,version,snapshot,valid_until FROM sports_management.player_credentials WHERE verification_token_hash=${digest(token)}`;
    if (!row) return { result: "UNAVAILABLE", credential: null };
    const current = await readCredentialInContext(tx, row.registration_id);
    if (current.state === "REVIEW_REQUIRED") return { result: "UNAVAILABLE", credential: null };
    return { result: "VERIFIED", credential: { referenceNumber: row.snapshot.referenceNumber, version: row.version, leagueName: row.snapshot.leagueName, seasonName: row.snapshot.seasonName, categoryName: row.snapshot.categoryName,
      state: current.credential?.documentId !== row.id ? "SUPERSEDED" : current.state === "EXPIRED" ? "EXPIRED" : current.state === "REVOKED" ? "REVOKED" : "CURRENT", checkedAt: new Date().toISOString() } };
  });
}
