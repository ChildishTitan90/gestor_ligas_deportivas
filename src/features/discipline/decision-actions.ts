"use server";
import { revalidatePath } from "next/cache";
import { AuthorizationError } from "@/server/auth/authorization";
import { AuthAccessError } from "@/server/auth/session";
import { CaseError, decideCase, readCaseReceipt } from "./server/cases";
import type { CaseDecisionResult } from "./case-contract";

export async function submitCaseDecision(input: unknown): Promise<CaseDecisionResult> {
  try {
    const result = await decideCase(input);
    revalidatePath("/discipline/cases", "layout");
    return { ok: true, ...result };
  } catch (error) {
    if (error instanceof AuthorizationError || error instanceof AuthAccessError) return { ok: false, code: "FORBIDDEN" };
    if (error instanceof CaseError) return { ok: false, code: error.message };
    return { ok: false, code: "UNCERTAIN" };
  }
}
export async function checkCaseDecision(caseId: string, operationId: string) {
  try { return { ok: true as const, receipt: await readCaseReceipt(caseId, operationId) }; }
  catch (error) { return { ok: false as const, code: error instanceof AuthorizationError || error instanceof AuthAccessError ? "FORBIDDEN" : "UNCERTAIN" }; }
}
