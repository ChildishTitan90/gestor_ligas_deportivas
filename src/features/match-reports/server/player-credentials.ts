import "server-only";
import type { Prisma } from "@prisma/client";
import { AuthorizationError } from "@/server/auth/authorization";
import { getPrisma } from "@/server/db/prisma";
import { isRegistrationInAuthorizedMatchRoster } from "@/features/matches/server/eligibility";
import { readCredentialInContext } from "@/features/players/server/credential-service";
import { reportReadAccess } from "./access";
import { ReportError } from "../contract";

export async function matchCredential(tx: Prisma.TransactionClient, registrationId: string, matchId: string, offline = false, sealedDocumentId?:string) {
  const detail = await readCredentialInContext(tx, registrationId);
  if (!detail.credential) return null;
  if(sealedDocumentId){
    const [sealed]=await tx.$queryRaw<{id:string;version:number;reference_number:string;image_data:Uint8Array}[]>`SELECT id,version,reference_number,image_data FROM sports_management.player_credentials WHERE id=${sealedDocumentId}::uuid AND registration_id=${registrationId}::uuid`;
    if(!sealed)return null;
    return {documentId:sealed.id,version:sealed.version,referenceNumber:sealed.reference_number,state:"HISTORICAL",checkedAt:new Date().toISOString(),imageUrl:offline?`data:image/png;base64,${Buffer.from(sealed.image_data).toString("base64")}`:`/api/match-reports/${matchId}/players/${registrationId}/credential?documentId=${sealed.id}`};
  }
  let imageUrl: string | null = null;
  if (detail.state === "CURRENT") {
    if (offline) {
      const [row] = await tx.$queryRaw<{ image_data: Uint8Array }[]>`SELECT image_data FROM sports_management.player_credentials WHERE id=${detail.credential.documentId}::uuid`;
      imageUrl = `data:image/png;base64,${Buffer.from(row.image_data).toString("base64")}`;
    } else imageUrl = `/api/match-reports/${matchId}/players/${registrationId}/credential?documentId=${detail.credential.documentId}`;
  }
  return { documentId: detail.credential.documentId, version: detail.credential.version, referenceNumber: detail.credential.referenceNumber, state: detail.state, imageUrl, checkedAt: new Date().toISOString() };
}
export async function readMatchCredentialImage(actorId: string, matchId: string, registrationId: string, documentId:string) {
  return getPrisma().$transaction(async tx => {
    const match = await reportReadAccess(tx, actorId, matchId);
    if (!await isRegistrationInAuthorizedMatchRoster(tx, match, registrationId)) throw new AuthorizationError();
    const detail = await readCredentialInContext(tx, registrationId);
    if (detail.state !== "CURRENT" || !detail.credential || detail.credential.documentId!==documentId) {
      const seal=await tx.match_report_syncs.findFirst({where:{match_reports:{match_id:matchId},status:"APPLIED",private_payload:{path:["command","kind"],equals:"lock-lineups"}},select:{private_payload:true}});
      const evidence=seal?.private_payload as unknown as {command:{draft:{lineups:{playerId:string;selected:boolean;identityCredentialId?:string}[]}}}|undefined;
      if(!evidence?.command.draft.lineups.some(row=>row.playerId===registrationId&&row.selected&&row.identityCredentialId===documentId))throw new AuthorizationError();
    }
    const [row] = await tx.$queryRaw<{ image_data: Uint8Array }[]>`SELECT image_data FROM sports_management.player_credentials WHERE id=${documentId}::uuid AND registration_id=${registrationId}::uuid`;
    if(!row)throw new AuthorizationError();
    return row.image_data;
  });
}
export async function assertLineupCredentials(tx: Prisma.TransactionClient, rows: readonly { selected: boolean; playerId: string; identityCredentialId?: string }[]) {
  // Conservar las fuentes hasta confirmar el sello. Los escritores de foto,
  // revisión, identidad y dorsal bloquean estas mismas filas de origen.
  for (const id of [...new Set(rows.filter(row=>row.selected).map(row=>row.playerId))].sort()) {
    await tx.$queryRaw`SELECT pr.id FROM sports_management.player_registrations pr JOIN sports_management.people p ON p.id=pr.person_id WHERE pr.id=${id}::uuid FOR UPDATE OF pr,p`;
  }
  for (const row of rows.filter(row => row.selected)) {
    const detail = await readCredentialInContext(tx, row.playerId);
    if (detail.state !== "CURRENT" || !detail.credential || row.identityCredentialId !== detail.credential.documentId) throw new ReportError("PLAYER_CREDENTIAL_CONFIRMATION_REQUIRED");
  }
}
