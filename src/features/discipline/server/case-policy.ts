import "server-only";
import type { CaseAvailability, CaseOperation } from "../case-policy";

/** Fail closed until the decisions in PDGLD-159 have recorded approval.
 * No client flags, role override or catalogue confirmed boolean can unlock this.
 */
export function getCaseAvailability(): CaseAvailability {
  return { mode: "preview", operations: {
    read: { allowed: false, reason: "PRIVACY_PENDING" },
    evidence: { allowed: false, reason: "EVIDENCE_PENDING" },
    propose: { allowed: false, reason: "RULES_PENDING" },
    validate: { allowed: false, reason: "AUTHORITY_PENDING" },
    modify: { allowed: false, reason: "MODIFICATION_PENDING" },
    reject: { allowed: false, reason: "AUTHORITY_PENDING" },
    exception: { allowed: false, reason: "EXCEPTION_PENDING" },
    publish: { allowed: false, reason: "SEPARATE_PROCEDURE" },
    payment: { allowed: false, reason: "SEPARATE_PROCEDURE" },
    withdrawal: { allowed: false, reason: "SEPARATE_PROCEDURE" },
  } };
}

export class CaseOperationBlockedError extends Error {
  constructor(readonly operation: CaseOperation) {
    super(getCaseAvailability().operations[operation].reason);
  }
}

/** Guard for future real services; not an authorization grant or a persistence API. */
export function assertCaseOperationEnabled(operation: CaseOperation): never {
  throw new CaseOperationBlockedError(operation);
}
