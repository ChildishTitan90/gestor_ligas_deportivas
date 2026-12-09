// Un error transitorio al comprobar la sesión no debe cerrarla ni conceder acceso.
import assert from "node:assert/strict";
import test, { mock } from "node:test";

const sid = "A".repeat(43);
const identity = { sub: "00000000-0000-4000-8000-000000000001", userVersion: 3, mustChangePassword: false, sid, secondFactor: "VERIFIED" as const, idleExpiresAt: Date.now() + 60_000 };
let behaviour: "error" | "valid" | "revoked" = "error";
mock.module("./persistent-session", { namedExports: {
  validateIdentitySession: async () => {
    if (behaviour === "error") throw Error("P2024: pool timeout");
    if (behaviour === "revoked") return null;
    return { userId: identity.sub, secondFactor: "VERIFIED", userVersion: 3, mustChangePassword: false, idleExpiresAt: identity.idleExpiresAt };
  },
} });

test("error transitorio: conserva la identidad en la cookie y no concede usuario en esta petición", async () => {
  const { refreshIdentityToken } = await import("./token");
  behaviour = "error";
  const token = await refreshIdentityToken(identity);
  assert.equal(token.sessionUnavailable, true);
  assert.equal(token.sid, sid, "La cookie conserva la sesión para revalidarla");
  behaviour = "valid";
  const recovered = await refreshIdentityToken(token);
  assert.equal(recovered.sessionUnavailable, undefined, "La siguiente validación correcta la restablece");
  assert.equal(recovered.sub, identity.sub);
  behaviour = "revoked";
  assert.deepEqual(await refreshIdentityToken(token), {}, "Una sesión revocada sí se cierra");
});

test("la sesión pública no expone usuario mientras no pudo comprobarse", async () => {
  process.env.NEXTAUTH_SECRET ??= "secreto-sintetico-de-prueba-solo-local-0123456789";
  const { getAuthOptions } = await import("./options");
  const session = await getAuthOptions().callbacks!.session!({ session: { expires: new Date().toISOString() }, token: { ...identity, sessionUnavailable: true } } as never);
  assert.equal((session as { user?: unknown }).user, undefined);
  assert.equal((session as { unavailable?: boolean }).unavailable, true);
});
