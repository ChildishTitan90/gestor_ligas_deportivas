import "server-only";
import { AuthorizationError, getPermissionGrants } from "@/server/auth/authorization";
import { requireOperationalUser } from "@/server/auth/session";
import { getPrisma } from "@/server/db/prisma";
import { getCaseAvailability } from "./case-policy";

/** Only synthetic preview data is enabled. Never reuse this as real case authorization. */
export async function readCaseAvailability() {
  const actor = await requireOperationalUser();
  return getPrisma().$transaction(async tx => {
    const grants = await getPermissionGrants(tx, actor.id, "discipline", "READ");
    const roles = await tx.roles.findMany({
      where: { code: { in: ["DISCIPLINARY_BOARD", "SUPERADMIN"] } },
      select: { id: true },
    });
    const roleIds = new Set(roles.map(role => role.id));
    if (!grants.some(grant => roleIds.has(grant.roleId) && !grant.clubId &&
      (!grant.contextOnly || !!grant.leagueId))) throw new AuthorizationError();
    // No case/evidence query: privacy and interested-party access are unconfirmed.
    return getCaseAvailability();
  });
}
