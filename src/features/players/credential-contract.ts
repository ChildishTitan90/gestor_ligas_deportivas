import {z} from "zod";
/** La conciliación resuelve todas sus fuentes en servidor; no acepta datos ni excepciones del navegador. */
export const credentialReconciliationSchema=z.strictObject({});
/** Contratos PDGLD-17/80. Los IDs y las capacidades del navegador no conceden acceso. */
export type CredentialState = "CURRENT" | "EXPIRED" | "REVOKED" | "SUPERSEDED";

export type CredentialParticipation = {
  participationId: string;
  seasonTeamId: string;
  seasonCategoryId: string;
  teamName: string;
  categoryName: string;
};

/** Instantánea inmutable de una emisión, siempre ligada a la inscripción de origen. */
export type PlayerCredentialVersion = {
  /** URL con token opaco, solo en el documento y su consulta autorizada. */
  verificationUrl?: string;
  documentId: string;
  registrationId: string;
  seasonId: string;
  originSeasonTeamId: string;
  originSeasonCategoryId: string;
  referenceNumber: string;
  registrationReference: string;
  version: number;
  previousDocumentId: string | null;
  issuedAt: string;
  validUntil: string;
  identityVersion: number;
  playerName: string;
  photo: { documentId: string; identityVersion: number; authorizedUrl: string } | null;
  leagueName: string;
  seasonName: string;
  clubName: string;
  teamName: string;
  categoryName: string;
  /** Dorsal habitual de origen, no un dorsal inventado para otra categoría. */
  jerseyNumber: number | null;
  participations: readonly CredentialParticipation[];
};

export type CredentialRead = {
  credential: PlayerCredentialVersion | null;
  state: "CURRENT" | "EXPIRED" | "REVOKED" | "REVIEW_REQUIRED" | "NOT_ISSUED";
  sportsStatus: string;
  canReconcile: boolean;
};
export const credentialReadSchema=z.object({
  state:z.enum(["CURRENT","EXPIRED","REVOKED","REVIEW_REQUIRED","NOT_ISSUED"]),sportsStatus:z.string(),canReconcile:z.boolean(),
  credential:z.object({documentId:z.uuid(),registrationId:z.uuid(),seasonId:z.uuid(),originSeasonTeamId:z.uuid(),originSeasonCategoryId:z.uuid(),referenceNumber:z.string(),registrationReference:z.string(),version:z.number().int().positive(),previousDocumentId:z.uuid().nullable(),issuedAt:z.string(),validUntil:z.string(),identityVersion:z.number().int().positive(),playerName:z.string(),leagueName:z.string(),seasonName:z.string(),clubName:z.string(),teamName:z.string(),categoryName:z.string(),jerseyNumber:z.number().nullable(),verificationUrl:z.url().optional(),
    photo:z.object({documentId:z.uuid(),identityVersion:z.number().int().positive(),authorizedUrl:z.string()}).nullable(),
    participations:z.array(z.object({participationId:z.uuid(),seasonTeamId:z.uuid(),seasonCategoryId:z.uuid(),teamName:z.string(),categoryName:z.string()}))}).nullable()
});

/** Lista positiva anónima. No extender con el DTO privado ni con un spread. */
export type PublicCredentialVerification = {
  result: "VERIFIED" | "UNAVAILABLE" | "ERROR";
  credential: {
    referenceNumber: string;
    version: number;
    leagueName: string;
    seasonName: string;
    categoryName: string;
    state: CredentialState;
    checkedAt: string;
  } | null;
};

