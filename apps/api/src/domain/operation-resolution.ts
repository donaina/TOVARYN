// Operator resolution domain (ticket B17).
//
// Pure and deterministic: no I/O and no clock. Callers supply timestamps, so the
// same inputs always produce the same result.
//
// The dual-control policy lives here: the resolver must not be the same person
// who initiated the operation (the checker who approved the request) or the
// maker who created it. That check is enforced before any state rule, so a
// denial is reported as a denial rather than leaking the operation's state.

import type { AuthorizationDecision } from "../auth/authorize.js";
import { authorize, tenantAllowed } from "../auth/authorize.js";
import type { Permission, Principal } from "../auth/model.js";

export type OperationResolution = "SUCCEEDED" | "FAILED";

export const OPERATION_RESOLUTIONS: readonly OperationResolution[] = [
  "SUCCEEDED",
  "FAILED"
] as const;

export function isOperationResolution(value: unknown): value is OperationResolution {
  return typeof value === "string" && (OPERATION_RESOLUTIONS as readonly string[]).includes(value);
}

export interface OperationResolutionState {
  operationId: string;
  tenantId: string;
  requestId: string;
  operationType: string;
  status: string; // "PENDING" | "RUNNING" | "SUCCEEDED" | "FAILED" | "UNKNOWN" | "CANCELLED"
  externalReference: string | null;
  attemptCount: number;
  resolvedAt: string | null;
  resolvedBy: string | null;
  resolutionNote: string | null;
  resolutionEvidenceReference: string | null;
  createdAt: string;
  updatedAt: string;
  /** The subject who approved/initiated this operation. Null when unknown. */
  initiatedBySubject: string | null;
  /** The subject who created the underlying request. Null when unknown. */
  makerSubject: string | null;
}

export type ResolutionErrorCode =
  // authorization (checked before the state rules)
  | "missing_permission"
  | "tenant_mismatch"
  | "out_of_scope_branch"
  // dual control
  | "self_resolution_forbidden"
  // state rules
  | "invalid_transition"
  | "decision_note_required"
  | "evidence_reference_required"
  // persistence
  | "not_found";

export interface ResolutionError {
  code: ResolutionErrorCode;
  message: string;
}

export type ResolutionApplyResult =
  | { ok: true; state: OperationResolutionState }
  | { ok: false; error: ResolutionError };

/** Capability required per action. */
const ACTION_PERMISSION: Record<"enquire" | "resolve", Permission | null> = {
  enquire: "operation.enquire",
  resolve: "operation.resolve"
};

/** May this principal act on this operation at all? */
export function authorizeResolutionAction(
  principal: Principal,
  state: OperationResolutionState,
  action: "enquire" | "resolve"
): AuthorizationDecision {
  const permission = ACTION_PERMISSION[action];
  if (permission !== null) {
    return authorize(principal, { permission, tenantId: state.tenantId, branchId: null });
  }
  if (!tenantAllowed(principal, state.tenantId)) return { allowed: false, reason: "tenant_mismatch" };
  return { allowed: true };
}

const RESOLUTION_DENIAL_MESSAGE: Record<string, string> = {
  missing_permission: "You do not have permission to perform this action.",
  tenant_mismatch: "The requested resource belongs to another tenant.",
  out_of_scope_branch: "The requested resource is outside your branch scope.",
  self_resolution_forbidden: "The person who initiated this operation cannot resolve it.",
  invalid_transition: "This operation cannot be resolved in its current state.",
  decision_note_required: "A resolution note is required.",
  evidence_reference_required: "An evidence reference is required."
};

export type ResolutionCommand =
  | { type: "enquire"; actor: string; evidenceReference: string; note?: string; at: string }
  | { type: "resolve"; actor: string; resolution: OperationResolution; evidenceReference: string; note: string; at: string };

export type ResolutionAction = ResolutionCommand["type"];

export function handleResolutionCommand(
  principal: Principal,
  state: OperationResolutionState,
  command: ResolutionCommand
): ResolutionApplyResult {
  const decision = authorizeResolutionAction(principal, state, command.type);
  if (!decision.allowed) {
    return {
      ok: false,
      error: {
        code: decision.reason,
        message: RESOLUTION_DENIAL_MESSAGE[decision.reason] ?? "Not authorized."
      }
    };
  }

  if (command.type === "enquire") {
    return applyEnquiry(state, command);
  }
  return applyResolve(state, command);
}

function isBlank(value: string): boolean {
  return value.trim() === "";
}

function applyEnquiry(
  state: OperationResolutionState,
  command: Extract<ResolutionCommand, { type: "enquire" }>
): ResolutionApplyResult {
  if (state.status !== "UNKNOWN") {
    return {
      ok: false,
      error: {
        code: "invalid_transition",
        message: `Operation ${state.operationId} is ${state.status}; only UNKNOWN operations can be enquired into.`
      }
    };
  }

  return {
    ok: true,
    state: {
      ...state,
      updatedAt: command.at
      // Enquiry does not change status or resolution fields; it records findings
      // separately (audit + outbox). The operation remains UNKNOWN until resolved.
    }
  };
}

function applyResolve(
  state: OperationResolutionState,
  command: Extract<ResolutionCommand, { type: "resolve" }>
): ResolutionApplyResult {
  if (state.status !== "UNKNOWN") {
    return {
      ok: false,
      error: {
        code: "invalid_transition",
        message: `Operation ${state.operationId} is ${state.status}; only UNKNOWN operations can be resolved.`
      }
    };
  }

  // Dual control: the resolver must not be the person who initiated the operation
  // (the checker who approved the underlying request).
  if (state.initiatedBySubject !== null && command.actor === state.initiatedBySubject) {
    return {
      ok: false,
      error: {
        code: "self_resolution_forbidden",
        message: "The person who initiated this operation cannot resolve its UNKNOWN outcome."
      }
    };
  }

  // Dual control: the resolver must not be the maker of the underlying request.
  if (state.makerSubject !== null && command.actor === state.makerSubject) {
    return {
      ok: false,
      error: {
        code: "self_resolution_forbidden",
        message: "The maker of the underlying request cannot resolve this operation's UNKNOWN outcome."
      }
    };
  }

  if (isBlank(command.note)) {
    return {
      ok: false,
      error: { code: "decision_note_required", message: "A resolution note is required." }
    };
  }

  if (isBlank(command.evidenceReference)) {
    return {
      ok: false,
      error: { code: "evidence_reference_required", message: "An evidence reference is required." }
    };
  }

  return {
    ok: true,
    state: {
      ...state,
      status: command.resolution,
      resolvedAt: command.at,
      resolvedBy: command.actor,
      resolutionNote: command.note.trim(),
      resolutionEvidenceReference: command.evidenceReference.trim(),
      updatedAt: command.at
    }
  };
}

/** Entry point callers should use. Authorization is evaluated first. */
export function applyResolutionCommand(
  principal: Principal,
  state: OperationResolutionState,
  command: ResolutionCommand
): ResolutionApplyResult {
  return handleResolutionCommand(principal, state, command);
}

/** An operation needs operator attention when it is UNKNOWN and unresolved. */
export function needsOperatorAttention(state: OperationResolutionState): boolean {
  return state.status === "UNKNOWN" && state.resolvedAt === null;
}
