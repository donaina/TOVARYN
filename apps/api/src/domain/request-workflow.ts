// Request/approval workflow state machine (ticket B13a).
//
// The MVP OpenAPI describes `OperationalRequest.status` as:
//   "Workflow status; exact state machine remains a pilot design decision."
// So this module MAKES that pilot decision. It is recorded as *Proposed*, not
// settled, in docs/06-API/14-Request_Workflow_State_Machine.md.
//
// Contractual anchors (schemas/openapi/mvp-read-and-status.openapi.json):
//   * `PhoneChangeRequestReceipt.status` is `const "PENDING_APPROVAL"`, so the
//     initial state is contractual rather than invented.
//   * `OperationalRequest.outcome_status` is a separate enum
//     (NOT_ATTEMPTED/PENDING/SUCCEEDED/FAILED/UNKNOWN).
//   * Approval "authorizes execution by the adapter. It does not assert that the
//     Fineract write has already succeeded." → the workflow status and the
//     outcome status must never advance together.
//   * `PhoneChangeApproval.decision_note` is required (minLength 1) and must not
//     carry phone values or evidence text.
//
// Pure and deterministic: no I/O and no clock. Callers supply timestamps, so the
// same inputs always produce the same result.

export const REQUEST_WORKFLOW_STATUSES = ["PENDING_APPROVAL", "APPROVED", "REJECTED"] as const;
export type RequestWorkflowStatus = (typeof REQUEST_WORKFLOW_STATUSES)[number];

/** Exactly the OpenAPI `OperationalRequest.outcome_status` enum. */
export const OUTCOME_STATUSES = ["NOT_ATTEMPTED", "PENDING", "SUCCEEDED", "FAILED", "UNKNOWN"] as const;
export type OutcomeStatus = (typeof OUTCOME_STATUSES)[number];

/** Terminal workflow statuses. No command may move a request out of these. */
const TERMINAL: readonly RequestWorkflowStatus[] = ["APPROVED", "REJECTED"];

export interface RequestWorkflowState {
  requestId: string;
  tenantId: string;
  status: RequestWorkflowStatus;
  /** Optimistic lock. Every successful command increments this by exactly one. */
  version: number;
  /** The maker. The maker may never decide their own request. */
  makerSubject: string;
  assigneeSubject: string | null;
  createdAt: string;
  updatedAt: string;
  slaDueAt: string;
  decidedAt: string | null;
  decidedBy: string | null;
  decisionNote: string | null;
  /** Execution outcome. Independent of the workflow status (see header). */
  outcomeStatus: OutcomeStatus;
}

export type WorkflowErrorCode =
  | "version_conflict"
  | "invalid_transition"
  | "self_approval_forbidden"
  | "decision_note_required";

export interface WorkflowError {
  code: WorkflowErrorCode;
  message: string;
}

export type ApplyResult = { ok: true; state: RequestWorkflowState } | { ok: false; error: WorkflowError };

export interface CreateRequestInput {
  requestId: string;
  tenantId: string;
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
  actor: string;
  assigneeSubject: string;
  expectedVersion: number;
  at: string;
}

export interface DecisionCommand {
  type: "approve" | "reject";
  actor: string;
  expectedVersion: number;
  at: string;
  /** Checker justification. Required, and never a phone value or evidence text. */
  decisionNote: string;
}

export type RequestWorkflowCommand = AssignCommand | DecisionCommand;

function isBlank(value: string): boolean {
  return value.trim() === "";
}

/**
 * Apply a command. Ordering matters and is deliberate:
 *   1. optimistic lock,  2. terminal state,  3. maker ≠ checker,  4. justification.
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

/** SLA breach check. A decided request is never "overdue". */
export function isOverdue(state: RequestWorkflowState, now: string): boolean {
  return !isTerminal(state.status) && Date.parse(now) > Date.parse(state.slaDueAt);
}
