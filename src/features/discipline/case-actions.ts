"use server";

import { AuthorizationError } from "@/server/auth/authorization";
import { AuthAccessError } from "@/server/auth/session";
import type { CaseAccessResult } from "./case-policy";
import { readCaseAvailability } from "./server/case-access";

/** Rechecks the authenticated actor; accepts no caller-supplied identity or policy. */
export async function refreshCaseAvailability(): Promise<CaseAccessResult> {
  try {
    return { ok: true, availability: await readCaseAvailability() };
  } catch (error) {
    if (error instanceof AuthorizationError || error instanceof AuthAccessError) {
      return { ok: false, code: "FORBIDDEN" };
    }
    return { ok: false, code: "UNAVAILABLE" };
  }
}
