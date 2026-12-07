import "server-only";
import type { Prisma } from "@prisma/client";
import { getPrisma } from "@/server/db/prisma";
import { assertPermission, AuthorizationError, getPermissionGrants, type AuthorizationContext, type PermissionGrant } from "@/server/auth/authorization";

type PortalAction = "CREATE" | "APPROVE" | "PUBLISH";
const roles: Record<PortalAction, readonly string[]> = {
  CREATE: ["SCHEDULER"],
  APPROVE: ["EXECUTIVE_PRESIDENT"],
  PUBLISH: ["EXECUTIVE_PRESIDENT", "SECRETARY", "SUPERADMIN"],
};

/** Una concesión para sanciones no abre borradores deportivos de otros módulos. */
export async function portalGrants(tx: Prisma.TransactionClient, actorId: string, actions: readonly PortalAction[] = ["CREATE", "APPROVE", "PUBLISH"]) {
  const grants = (await Promise.all(actions.map(action => getPermissionGrants(tx, actorId, "portal", action)))).flat();
  const ids = [...new Set(grants.map(grant => grant.roleId))];
  const assigned = await tx.roles.findMany({ where: { id: { in: ids } }, select: { id: true, code: true } });
  const codes = new Map(assigned.map(role => [role.id, role.code]));
  return grants.filter(grant => !grant.clubId && roles[grant.action as PortalAction]?.includes(codes.get(grant.roleId) ?? ""));
}

export function portalGrantCoversLeague(grant: PermissionGrant, leagueId: string, action?: PortalAction) {
  return (!action || grant.action === action) && !grant.clubId &&
    (grant.leagueId === leagueId || (!grant.leagueId && !grant.contextOnly));
}

/** Cada escritura vuelve a comprobar permiso, rol y ámbito en la misma transacción. */
export async function assertPortalAuthority(tx: Prisma.TransactionClient, actorId: string, action: PortalAction, context: AuthorizationContext) {
  const grants = await assertPermission(tx, actorId, { module: "portal", action, context });
  const eligible = grants.filter(grant => !grant.clubId);
  const assigned = await tx.roles.findMany({ where: { id: { in: eligible.map(grant => grant.roleId) }, code: { in: [...roles[action]] } }, select: { id: true } });
  if (!assigned.length) throw new AuthorizationError();
  return eligible.filter(grant => assigned.some(role => role.id === grant.roleId));
}

export async function portalActionsForActor(actorId: string) {
  const grants = await getPrisma().$transaction(tx => portalGrants(tx, actorId));
  return { can: (action: PortalAction, leagueId: string) => grants.some(grant => portalGrantCoversLeague(grant, leagueId, action)) };
}
