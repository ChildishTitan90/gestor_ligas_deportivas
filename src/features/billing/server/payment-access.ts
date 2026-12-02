import "server-only";
import { Prisma } from "@prisma/client";
import { authorizeRecipient, BillingError, recipientOf } from "./access";

export async function authorizePaymentCharge(tx: Prisma.TransactionClient, actorId: string, chargeId: string, action: "READ" | "CREATE" | "UPDATE") {
  const charge = await tx.charges.findUnique({ where: { id: chargeId }, select: {
    id: true, season_id: true, club_id: true, season_team_id: true, amount: true, voided_at: true,
    seasons: { select: { league_id: true } },
  } });
  if (!charge) throw new BillingError("CONTEXT_CHANGED");
  await authorizeRecipient(tx, actorId, action, charge.season_id, recipientOf(charge));
  return charge;
}

/** Decisión PDGLD-179: el cierre permite liquidar deuda, pero no corregir pagos. */
export async function assertPaymentCorrectionOpen(tx: Prisma.TransactionClient, seasonId: string) {
  const season = await tx.seasons.findUniqueOrThrow({ where: { id: seasonId }, select: { status: true } });
  if (season.status === "CLOSED") throw new BillingError("SEASON_CLOSED");
}
