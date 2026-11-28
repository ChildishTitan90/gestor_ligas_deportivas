import { setTimeout as delay } from "node:timers/promises";
import { MFA_STEP_MS, totpAt } from "../../src/server/auth/two-factor-crypto";

/** Real HTTP tests need a previous-step code with enough transport margin.
 * Never widen the verifier window or change the machine/server clock.
 * Exact boundaries and ±1 rejection remain covered by the pure clock tests.
 */
export async function previousIntervalCode(secret: string) {
  const elapsed = Date.now() % MFA_STEP_MS;
  if (elapsed > MFA_STEP_MS - 10_000) await delay(MFA_STEP_MS - elapsed + 50);
  return totpAt(secret, Math.floor(Date.now() / MFA_STEP_MS) - 1);
}
