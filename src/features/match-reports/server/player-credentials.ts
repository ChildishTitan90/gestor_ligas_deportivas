import "server-only";
import { Prisma } from "@prisma/client";
import { AuthorizationError } from "@/server/auth/authorization";
import { getPrisma } from "@/server/db/prisma";
import { isRegistrationInAuthorizedMatchRoster } from "@/features/matches/server/eligibility";
import { readCredentialInContext, readCredentialsInContext } from "@/features/players/server/credential-service";
import type { ReportPlayer } from "../types";
import { reportReadAccess } from "./access";
import { ReportError } from "../contract";

export async function matchCredential(tx: Prisma.TransactionClient, registrationId: string, matchId: string, offline = false, sealedDocumentId?:string) {
  return (await matchCredentials(tx,[{registrationId,sealedDocumentId}],matchId,offline)).get(registrationId) ?? null;
}

/** Solo recibe el plantel que el servicio de cédulas ya autorizó. Las imágenes
 * históricas deben coincidir con la inscripción y el sello de esa alineación. */
export async function matchCredentials(tx: Prisma.TransactionClient, players: readonly {registrationId:string;sealedDocumentId?:string}[], matchId:string, offline=false) {
  const result = new Map<string, ReportPlayer["credential"]>();
  if (!players.length) return result;
  const details = await readCredentialsInContext(tx,players.map(p=>p.registrationId));
  const documentIds = [...new Set(players.flatMap(p=>{
    const detail=details.get(p.registrationId);
    return detail?.credential && (p.sealedDocumentId || offline && detail.state==="CURRENT") ? [p.sealedDocumentId ?? detail.credential.documentId] : [];
  }))];
  const documents = documentIds.length ? await tx.$queryRaw<{id:string;registration_id:string;version:number;reference_number:string;image_data:Uint8Array|null}[]>`
    SELECT id,registration_id,version,reference_number,${offline ? Prisma.sql`image_data` : Prisma.sql`NULL::bytea AS image_data`}
    FROM sports_management.player_credentials WHERE id IN (${Prisma.join(documentIds.map(id=>Prisma.sql`${id}::uuid`))})` : [];
  const checkedAt=new Date().toISOString();
  for (const player of players) {
    const detail=details.get(player.registrationId);
    if (!detail?.credential) { result.set(player.registrationId,null); continue; }
    const document=documents.find(d=>d.id===(player.sealedDocumentId ?? detail.credential!.documentId)&&d.registration_id===player.registrationId);
    if (player.sealedDocumentId && !document) { result.set(player.registrationId,null); continue; }
    const id=player.sealedDocumentId ?? detail.credential.documentId;
    const state=player.sealedDocumentId ? "HISTORICAL" : detail.state;
    const visible=state==="CURRENT"||state==="HISTORICAL";
    result.set(player.registrationId,{documentId:id,version:document?.version ?? detail.credential.version,referenceNumber:document?.reference_number ?? detail.credential.referenceNumber,state,checkedAt,
      imageUrl:!visible ? null : offline ? document?.image_data ? `data:image/png;base64,${Buffer.from(document.image_data).toString("base64")}` : null : `/api/match-reports/${matchId}/players/${player.registrationId}/credential?documentId=${id}`});
  }
  return result;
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
  const details = await readCredentialsInContext(tx, rows.filter(row=>row.selected).map(row=>row.playerId));
  for (const row of rows.filter(row => row.selected)) {
    const detail = details.get(row.playerId);
    if (detail?.state !== "CURRENT" || !detail.credential || row.identityCredentialId !== detail.credential.documentId) throw new ReportError("PLAYER_CREDENTIAL_CONFIRMATION_REQUIRED");
  }
}
