// Request/approval workflow state machine (ticket B13a).
//
// The MVP OpenAPI describes `OperationalRequest.status` as:
//   "Workflow status; exact state machine remains a pilot design decision."
// So this module MAKES that pilot decision. It was reviewed and accepted on
// 2026-10-18 and is recorded in docs/06-API/14-Request_Workflow_State_Machine.md.
//
// Contractual anchors (schemas/openapi/mvp-read-and-status.openapi.json):
//   * `PhoneChangeRequestReceipt.status` is `const "PENDING_APPROVAL"`, so the
//     initial state is contractual rather than invented.
//   * `OperationalRequest.outcome_status` is a separate enum
//     (NOT_ATTEMPTED/PENDING/SUCCEEDED/FAILED/UNKNOWN).
//   * Approval "authorizes execution by the adapter. It does not assert that the
//     core-banking write has already succeeded." → the workflow status and the
//     outcome status must never advance together.
//   * `PhoneChangeApproval.decision_note` is required (minLength 1) and must not
//     carry phone values or evidence text.
//
// Pure and deterministic: no I/O and no clock. Callers supply timestamps, so the
// same inputs always produce the same result.
//
// Two layers, one entry point:
//   authorizeWorkflowAction() — may this principal act on this request at all?
//   apply()                   — is the state transition legal?
//   handleWorkflowCommand()   — composes both, in that order. Callers should use
//                               this, so authorization cannot be skipped. It is
//                               deliberately usable from the worker as well as
//                               the API boundary (AGENTS.md: re-check
//                               authorization in the worker, not only at the edge).

import { authorize, branchAllowed, tenantAllowed } from "../auth/authorize.js";
import type { AuthorizationDecision } from "../auth/authorize.js";
import type { Permission, Principal } from "../auth/model.js";

export const REQUEST_WORKFLOW_STATUSES = ["PENDING_APPROVAL", "APPROVED", "REJECTED", "CANCELLED"] as const;
export type RequestWorkflowStatus = (typeof REQUEST_WORKFLOW_STATUSES)[number];

/** Exactly the OpenAPI `OperationalRequest.outcome_status` enum. */
export const OUTCOME_STATUSES = ["NOT_ATTEMPTED", "PENDING", "SUCCEEDED", "FAILED", "UNKNOWN"] as const;
export type OutcomeStatus = (typeof OUTCOME_STATUSES)[number];

/** Terminal workflow statuses. No command may move a request out of these. */
const TERMINAL: readonly RequestWorkflowStatus[] = ["APPROVED", "REJECTED", "CANCELLED"];

export interface RequestWorkflowState {
  requestId: string;
  tenantId: string;
  /** Branch the request belongs to. Null means the request is not branch-scoped. */
  branchId: string | null;
  status: RequestWorkflowStatus;
  /** Optimistic lock. Every successful command increments this by exactly one. */
  version: number;
  /** The maker. The maker may never decide their own request. */
  makerSubject: string;
  assigneeSubject: string | null;
  createdAt: string;
  updatedAt: string;
  /**
   * Null when no SLA policy applied (a request created before policy existed).
   * `createRequestWorkflow` always sets it, so new requests always have one.
   */
  slaDueAt: string | null;
  decidedAt: string | null;
  decidedBy: string | null;
  /** Recorded justification for any decision, including a withdrawal. */
  decisionNote: string | null;
  /** Execution outcome. Independent of the workflow status (see header). */
  outcomeStatus: OutcomeStatus;
}

export type WorkflowErrorCode =
  // authorization (checked before the state rules, so a denial never leaks state)
  | "missing_permission"
  | "tenant_mismatch"
  | "out_of_scope_branch"
  | "not_the_maker"
  // state rules
  | "version_conflict"
  | "invalid_transition"
  | "self_approval_forbidden"
  | "decision_note_required";

export interface WorkflowError {
  code: WorkflowErrorCode;
  message: string;
}

/**
 * The pure rules above know nothing about storage. A caller that has to *find*
 * the request first, or that has to resolve an identity-provider subject to a
 * stored staff row, can fail in two ways the rules cannot express. Those codes
 * live here rather than widening `WorkflowErrorCode`, so the pure state machine
 * keeps its narrow contract.
 */
export type WorkflowServiceErrorCode = WorkflowErrorCode | "not_found" | "unknown_actor" | "unknown_assignee" | "unknown_reason";

export interface WorkflowServiceError {
  code: WorkflowServiceErrorCode;
  message: string;
}

export type ApplyResult = { ok: true; state: RequestWorkflowState } | { ok: false; error: WorkflowError };

/** Result of a command that had to be loaded and committed. */
export type ServiceResult =
  | { ok: true; state: RequestWorkflowState }
  | { ok: false; error: WorkflowServiceError };

export interface CreateRequestInput {
  requestId: string;
  tenantId: string;
  branchId?: string | null;
  makerSubject: string;
  at: string;
  /**
   * Supplied by the caller. The SLA duration is an institution policy, so this
   * module deliberately does not default it.
   */
  slaDurationMs: number;
  assigneeSubject?: string | null;
}

export function createRequestWorkflow(input: CreateRequestInput): RequestWorkflowState {
  if (!Number.isFinite(input.slaDurationMs) || input.slaDurationMs <= 0) {
    throw new RangeError("slaDurationMs must be a positive number");
  }
  return {
    requestId: input.requestId,
    tenantId: input.tenantId,
    branchId: input.branchId ?? null,
    status: "PENDING_APPROVAL",
    version: 0,
    makerSubject: input.makerSubject,
    assigneeSubject: input.assigneeSubject ?? null,
    createdAt: input.at,
    updatedAt: input.at,
    slaDueAt: new Date(Date.parse(input.at) + input.slaDurationMs).toISOString(),
    decidedAt: null,
    decidedBy: null,
    decisionNote: null,
    outcomeStatus: "NOT_ATTEMPTED"
  };
}

export interface AssignCommand {
  type: "assign";
  /** Authenticated subject of the actor. */
  actor: string;
  assigneeSubject: string;
  expectedVersion: number;
  at: string;
  /** Optional trace id; the durable store falls back to the request id. */
  correlationId?: string | null;
}

export interface DecisionCommand {
  type: "approve" | "reject";
  actor: string;
  expectedVersion: number;
  at: string;
  /** Checker justification. Required, and never a phone value or evidence text. */
  decisionNote: string;
  /** Optional trace id; the durable store falls back to the request id. */
  correlationId?: string | null;
}

export interface WithdrawCommand {
  type: "withdraw";
  actor: string;
  expectedVersion: number;
  at: string;
  /** Optional justification, recorded in `decisionNote`. */
  reason?: string;
  /** Optional trace id; the durable store falls back to the request id. */
  correlationId?: string | null;
}

export type RequestWorkflowCommand = AssignCommand | DecisionCommand | WithdrawCommand;
export type WorkflowAction = RequestWorkflowCommand["type"];

/**
 * The validated idempotency values a request command carries into the store.
 * The HTTP layer owns the header and fingerprint; the store owns the claim.
 */
export interface RequestCommandIdempotency {
  key: string;
  operation: string;
  fingerprint: string;
  /** Caller-supplied "now", so the command and its claim share one clock. */
  at: string;
}

/**
 * Capability required per action.
 *
 * `withdraw` requires none: retracting your own undecided submission is not a
 * privileged act, and the maker check below is what limits it.
 *
 * `assign` requires `request.assign`, defined by B04a. It deliberately does not
 * reuse `case.assign`: assignment authority over a case is not automatically
 * authority to assign an operational request.
 */
const ACTION_PERMISSION: Record<WorkflowAction, Permission | null> = {
  assign: "request.assign",
  approve: "workflow.approve",
  reject: "workflow.approve",
  withdraw: null
};

/**
 * May this principal act on this request at all? Reuses the B08a rules so that
 * tenant isolation and branch scope have exactly one implementation.
 */
export function authorizeWorkflowAction(
  principal: Principal,
  state: RequestWorkflowState,
  action: WorkflowAction
): AuthorizationDecision {
  const permission = ACTION_PERMISSION[action];
  if (permission !== null) {
    return authorize(principal, { permission, tenantId: state.tenantId, branchId: state.branchId });
  }
  if (!tenantAllowed(principal, state.tenantId)) return { allowed: false, reason: "tenant_mismatch" };
  if (state.branchId !== null && !branchAllowed(principal, state.branchId)) {
    return { allowed: false, reason: "out_of_scope_branch" };
  }
  return { allowed: true };
}

const DENIAL_MESSAGE: Record<string, string> = {
  missing_permission: "You do not have permission to perform this action.",
  tenant_mismatch: "The requested resource belongs to another tenant.",
  out_of_scope_branch: "The requested resource is outside your branch scope."
};

/**
 * The entry point callers should use. Authorization is evaluated first, so a
 * denial is reported as a denial rather than leaking the request's state.
 */
export function handleWorkflowCommand(
  principal: Principal,
  state: RequestWorkflowState,
  command: RequestWorkflowCommand
): ApplyResult {
  const decision = authorizeWorkflowAction(principal, state, command.type);
  if (!decision.allowed) {
    return {
      ok: false,
      error: {
        code: decision.reason,
        message: DENIAL_MESSAGE[decision.reason] ?? "Not authorized."
      }
    };
  }
  return apply(state, command);
}

function isBlank(value: string): boolean {
  return value.trim() === "";
}

/**
 * Apply a command. Ordering matters and is deliberate:
 *   1. optimistic lock,  2. terminal state,  3. maker/checker rules.
 * A stale command therefore fails on the lock even if it would also be illegal.
 */
export function apply(state: RequestWorkflowState, command: RequestWorkflowCommand): ApplyResult {
  if (command.expectedVersion !== state.version) {
    return {
      ok: false,
      error: {
        code: "version_conflict",
        message: `Request ${state.requestId} has moved on (expected version ${command.expectedVersion}, current ${state.version}).`
      }
    };
  }

  if (TERMINAL.includes(state.status)) {
    return {
      ok: false,
      error: {
        code: "invalid_transition",
        message: `Request ${state.requestId} is ${state.status} and cannot be changed.`
      }
    };
  }

  if (command.type === "assign") {
    return {
      ok: true,
      state: {
        ...state,
        assigneeSubject: command.assigneeSubject,
        version: state.version + 1,
        updatedAt: command.at
      }
    };
  }

  if (command.type === "withdraw") {
    // Only the maker may retract their own submission.
    if (command.actor !== state.makerSubject) {
      return {
        ok: false,
        error: { code: "not_the_maker", message: "Only the maker of a request may withdraw it." }
      };
    }
    const reason = command.reason?.trim();
    return {
      ok: true,
      state: {
        ...state,
        status: "CANCELLED",
        version: state.version + 1,
        updatedAt: command.at,
        decidedAt: command.at,
        decidedBy: command.actor,
        decisionNote: reason !== undefined && reason !== "" ? reason : null
        // outcomeStatus untouched: nothing was ever attempted.
      }
    };
  }

  if (command.actor === state.makerSubject) {
    return {
      ok: false,
      error: { code: "self_approval_forbidden", message: "The maker of a request cannot decide it." }
    };
  }

  if (isBlank(command.decisionNote)) {
    return {
      ok: false,
      error: { code: "decision_note_required", message: "A decision note is required." }
    };
  }

  return {
    ok: true,
    state: {
      ...state,
      status: command.type === "approve" ? "APPROVED" : "REJECTED",
      version: state.version + 1,
      updatedAt: command.at,
      decidedAt: command.at,
      decidedBy: command.actor,
      decisionNote: command.decisionNote
      // outcomeStatus is deliberately untouched: approval authorizes execution,
      // it does not assert the CBA write succeeded.
    }
  };
}

export function isTerminal(status: RequestWorkflowStatus): boolean {
  return TERMINAL.includes(status);
}

/**
 * SLA breach check — INFORMATIONAL ONLY (reviewed decision, 2026-10-18).
 * A decided request is never "overdue"; a request with no SLA policy has no due
 * time and is never overdue; and nothing is auto-rejected or auto-escalated,
 * because an automatic adverse outcome about a customer needs its own approved
 * control design.
 */
export function isOverdue(state: RequestWorkflowState, now: string): boolean {
  if (state.slaDueAt === null) return false;
  return !isTerminal(state.status) && Date.parse(now) > Date.parse(state.slaDueAt);
}
