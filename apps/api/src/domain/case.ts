// Case lifecycle (ticket B25a).
//
// Grounded in docs/03-Modules/Case_and_Complaint_Management_PRD.md:
//   * BANKOS-CASE-110 lists a configurable lifecycle. Its MVP vocabulary is
//     adopted here as a closed enum, with PENDING_APPROVAL deferred because
//     closure approval uses the shared Workflow module (BANKOS-CASE-220) and no
//     path exists to enter that state contractually.
//   * BANKOS-CASE-111 — "Case transitions shall follow configured rules. Users
//     shall not arbitrarily overwrite status." Hence an explicit transition
//     table, not a settable status field.
//   * BANKOS-CASE-131 — reassignment is auditable (done by the store, not here).
//   * BANKOS-CASE-230/240/241 — closure and reopen, with prior closure history
//     preserved (the append-only audit trail keeps it).
//
// Pure and deterministic: no I/O and no clock. Callers supply `at` and `now`, so
// the same inputs always produce the same result and the same rules can run in
// the worker as at the API boundary (AGENTS.md).
//
// Two layers, one entry point, mirroring the request workflow (B13a):
//   authorizeCaseAction()  — may this principal act on this case at all?
//   applyCaseCommand()     — is the transition legal?
//   handleCaseCommand()    — composes both, in that order, so authorization can
//                            never be skipped and a denial never leaks state.

import { authorize } from "../auth/authorize.js";
import type { AuthorizationDecision } from "../auth/authorize.js";
import type { Permission, Principal } from "../auth/model.js";
import type {
  CaseContact,
  CaseSummary,
  ClosingBlocker,
  Complaint,
  NewComplaint,
  RecordContactRequest,
  SummaryQuery
} from "./case-closing.js";
import type {
  AddCaseLinkRequest,
  AddCaseTaskRequest,
  CaseHistoryEntry,
  CaseLink,
  CasePart,
  CasePartOutcome,
  CaseTask,
  FinishCaseTaskRequest,
  ReferenceType
} from "./case-work.js";
import type {
  AddCaseCommentRequest,
  AddCaseEvidenceRequest,
  AnnotationQuery,
  CaseCommentOutcome,
  CaseCommentPage,
  CaseEvidenceOutcome,
  CaseEvidencePage
} from "./case-annotations.js";

/** bankos-case-110 MVP vocabulary. PENDING_APPROVAL is deliberately absent. */
export const CASE_STATUSES = [
  "NEW",
  "ASSIGNED",
  "IN_PROGRESS",
  "PENDING_EXTERNAL_INPUT",
  "RESOLVED",
  "CLOSED"
] as const;
export type CaseStatus = (typeof CASE_STATUSES)[number];

export const CASE_PRIORITIES = ["LOW", "NORMAL", "HIGH"] as const;
export type CasePriority = (typeof CASE_PRIORITIES)[number];

/** BANKOS-CASE-151. Warning and Paused happen only where the case type's policy asks for them (W5.3). */
export const CASE_SLA_STATES = ["ON_TRACK", "WARNING", "BREACHED", "PAUSED", "COMPLETED"] as const;
export type CaseSlaState = (typeof CASE_SLA_STATES)[number];

/**
 * The legal transitions. Every state's entry lists what it may become, so the
 * graph is readable in one place and a new edge is a visible edit here rather
 * than a condition buried in a handler.
 *
 *   NEW                       → ASSIGNED, IN_PROGRESS, RESOLVED
 *   ASSIGNED                  → IN_PROGRESS, RESOLVED
 *   IN_PROGRESS               → PENDING_EXTERNAL_INPUT, RESOLVED
 *   PENDING_EXTERNAL_INPUT    → IN_PROGRESS, RESOLVED
 *   RESOLVED                  → CLOSED, IN_PROGRESS   (un-resolve before closing)
 *   CLOSED                    → IN_PROGRESS           (reopen, BANKOS-CASE-240)
 *
 * `ASSIGNED` is reached by the assign command, not by a status transition; it is
 * a legal target here as well so a reassignment of a self-started case is
 * expressible without a second rule.
 */
export const CASE_TRANSITIONS: Record<CaseStatus, readonly CaseStatus[]> = {
  NEW: ["ASSIGNED", "IN_PROGRESS", "RESOLVED"],
  ASSIGNED: ["IN_PROGRESS", "RESOLVED"],
  IN_PROGRESS: ["PENDING_EXTERNAL_INPUT", "RESOLVED"],
  PENDING_EXTERNAL_INPUT: ["IN_PROGRESS", "RESOLVED"],
  RESOLVED: ["CLOSED", "IN_PROGRESS"],
  CLOSED: ["IN_PROGRESS"]
};

const CASE_TYPE = /^[A-Z][A-Z0-9_]{1,63}$/;
const ISO_UTC = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/;

export function isCaseStatus(value: string): value is CaseStatus {
  return (CASE_STATUSES as readonly string[]).includes(value);
}

export function isCasePriority(value: string): value is CasePriority {
  return (CASE_PRIORITIES as readonly string[]).includes(value);
}

/** Case types are governed codes (`CUSTOMER_COMPLAINT`), not free text. */
export function isCaseType(value: string): boolean {
  return CASE_TYPE.test(value);
}

export function isIsoTimestamp(value: string): boolean {
  return ISO_UTC.test(value) && !Number.isNaN(Date.parse(value));
}

export function canTransition(from: CaseStatus, to: CaseStatus): boolean {
  return CASE_TRANSITIONS[from].includes(to);
}

export function isTerminalCase(status: CaseStatus): boolean {
  return status === "CLOSED";
}

export type CaseKind = "STANDARD" | "COMPLAINT";

export interface CaseState {
  caseId: string;
  tenantId: string;
  caseType: string;
  status: CaseStatus;
  priority: CasePriority;
  summary: string;
  /** Identity-provider subject of the assignee, or null when unassigned. */
  assigneeSubject: string | null;
  /** The team whose list it waits in (W5.2). Kept when a person has it. */
  teamId: string | null;
  /** When it was last escalated. */
  escalatedAt: string | null;
  /** CBA-side customer reference, never authoritative (Data_Ownership_Model §3). */
  customerReference: string | null;
  /** Required while RESOLVED or CLOSED; cleared when the case leaves resolution. */
  resolutionNote: string | null;
  /** Authenticated subject that opened the case. */
  openedBySubject: string;
  openedAt: string;
  updatedAt: string;
  /** The deadline now, or null for none. */
  slaDueAt: string | null;
  /** The first deadline. Never changes, so moving one cannot hide a late case. */
  firstDueAt: string | null;
  /** Copied from the case type when opened, like `pauseAllowed`. */
  warningHours: number | null;
  /** Whether the deadline waits while the case waits for outside input. */
  pauseAllowed: boolean;
  /** When the deadline stopped, while it is stopped. */
  pausedAt: string | null;
  resolvedAt: string | null;
  closedAt: string | null;
  /** Copied from the case type when opened (W5.1). */
  kind: CaseKind;
  /** Seen only by the assigned person, the assigned team and holders of case.view_restricted. */
  restricted: boolean;
  /** Null for a case opened before the institution had branches. */
  branchCode: string | null;
  /** Closing rules (W5.4), copied from the case type when opened. */
  secondPersonCloses: boolean;
  evidenceRequired: boolean;
  acknowledgementRequired: boolean;
  /** Whoever resolved it last. Kept after reopening. */
  resolvedBySubject: string | null;
  firstResolvedAt: string | null;
  firstClosedAt: string | null;
  reopenCount: number;
  /** Optimistic lock. Every successful command increments this by exactly one. */
  version: number;
}

export interface CreateCaseInput {
  caseId: string;
  tenantId: string;
  caseType: string;
  summary: string;
  priority?: CasePriority;
  customerReference?: string | null;
  /** Policy-supplied. The platform never defaults a due time. */
  slaDueAt?: string | null;
  warningHours?: number | null;
  pauseAllowed?: boolean;
  openedBySubject: string;
  kind?: CaseKind;
  restricted?: boolean;
  branchCode?: string | null;
  secondPersonCloses?: boolean;
  evidenceRequired?: boolean;
  acknowledgementRequired?: boolean;
  at: string;
}

/**
 * A new case. The boundary validates field shapes; this function enforces the
 * invariants without which the state would be internally inconsistent. It throws
 * rather than returning an error because a caller that reaches here with a
 * malformed value has a defect, not a user error.
 */
export function createCase(input: CreateCaseInput): CaseState {
  if (!isCaseType(input.caseType)) {
    throw new RangeError("caseType must be an uppercase code such as CUSTOMER_COMPLAINT");
  }
  if (input.summary.trim() === "") {
    throw new RangeError("summary must not be blank");
  }
  if (input.priority !== undefined && !isCasePriority(input.priority)) {
    throw new RangeError(`priority must be one of: ${CASE_PRIORITIES.join(", ")}`);
  }
  if (input.slaDueAt != null && !isIsoTimestamp(input.slaDueAt)) {
    throw new RangeError("slaDueAt must be an ISO-8601 UTC timestamp");
  }
  if (!isIsoTimestamp(input.at)) {
    throw new RangeError("at must be an ISO-8601 UTC timestamp");
  }

  return {
    caseId: input.caseId,
    tenantId: input.tenantId,
    caseType: input.caseType,
    status: "NEW",
    priority: input.priority ?? "NORMAL",
    summary: input.summary,
    assigneeSubject: null,
    teamId: null,
    escalatedAt: null,
    customerReference: input.customerReference ?? null,
    resolutionNote: null,
    openedBySubject: input.openedBySubject,
    openedAt: input.at,
    updatedAt: input.at,
    slaDueAt: input.slaDueAt ?? null,
    firstDueAt: input.slaDueAt ?? null,
    warningHours: input.warningHours ?? null,
    pauseAllowed: input.pauseAllowed ?? false,
    pausedAt: null,
    resolvedAt: null,
    closedAt: null,
    kind: input.kind ?? "STANDARD",
    restricted: input.restricted ?? false,
    branchCode: input.branchCode ?? null,
    secondPersonCloses: input.secondPersonCloses ?? false,
    evidenceRequired: input.evidenceRequired ?? false,
    acknowledgementRequired: input.acknowledgementRequired ?? false,
    resolvedBySubject: null,
    firstResolvedAt: null,
    firstClosedAt: null,
    reopenCount: 0,
    version: 0
  };
}

export interface AssignCaseCommand {
  type: "assign";
  actor: string;
  assigneeSubject: string;
  expectedVersion: number;
  at: string;
}

/** Puts the case in a team's list, with nobody on it yet. */
export interface AssignCaseTeamCommand {
  type: "assign_team";
  actor: string;
  teamId: string;
  expectedVersion: number;
  at: string;
}

/** The caller takes a case that nobody has. */
export interface TakeCaseCommand {
  type: "take";
  actor: string;
  expectedVersion: number;
  at: string;
}

export interface ChangeCasePriorityCommand {
  type: "priority";
  actor: string;
  priority: CasePriority;
  expectedVersion: number;
  at: string;
}

export interface EscalateCaseCommand {
  type: "escalate";
  actor: string;
  /** Kept as an internal comment, like the reason for moving branch. */
  reason: string;
  /** From the case type. The store always sets it; a caller's value is ignored. */
  escalationTeamId?: string | null;
  expectedVersion: number;
  at: string;
}

export interface TransitionCaseCommand {
  type: "transition";
  actor: string;
  targetStatus: CaseStatus;
  expectedVersion: number;
  at: string;
  /** Required when targetStatus is RESOLVED; ignored otherwise. */
  note?: string;
  /** Required to send a resolved case back or reopen a closed one, and refused otherwise. */
  reason?: string;
  /** Required to resolve a complaint, and refused otherwise. */
  resolutionCategory?: string;
  /** Only for closing a complaint that got no final answer. */
  noAnswerReason?: string;
}

export const CASE_REASON_MAX_LENGTH = 1000;

export interface MoveCaseBranchCommand {
  type: "move_branch";
  actor: string;
  branchCode: string;
  /** Kept as an internal comment. The audit trail records only that one was given. */
  reason: string;
  expectedVersion: number;
  at: string;
}

export interface MoveCaseDeadlineCommand {
  type: "deadline";
  actor: string;
  dueAt: string;
  /** Kept as an internal comment, like the reason for moving branch. */
  reason: string;
  expectedVersion: number;
  at: string;
}

export type CaseCommand =
  | MoveCaseDeadlineCommand
  | AssignCaseCommand
  | AssignCaseTeamCommand
  | TakeCaseCommand
  | ChangeCasePriorityCommand
  | EscalateCaseCommand
  | TransitionCaseCommand
  | MoveCaseBranchCommand;
export type CaseAction = CaseCommand["type"];

export type CaseErrorCode =
  // authorization (checked first, so a denial never leaks state)
  | "missing_permission"
  | "tenant_mismatch"
  | "out_of_scope_branch"
  // state rules
  | "version_conflict"
  | "invalid_transition"
  | "resolution_note_required"
  | "assignee_required"
  | "branch_unchanged"
  | "already_taken"
  | "priority_unchanged"
  | "deadline_fixed"
  | "deadline_in_past"
  | "deadline_unchanged"
  | "reason_required"
  | "field_invalid"
  | "already_closed";

export interface CaseError {
  code: CaseErrorCode;
  message: string;
  /** The body field at fault, for `field_invalid`. */
  field?: string;
}

/**
 * Error codes a caller that has to *find* the case first, or resolve an identity,
 * can produce outside the pure rules. Kept separate so this module's contract
 * stays narrow (the same split as the request workflow's service errors).
 */
export type CaseServiceErrorCode =
  | CaseErrorCode
  | "not_found"
  | "unknown_actor"
  | "unknown_assignee"
  | "link_target_not_found"
  // W5.1 branches and case types
  | "case_type_unknown"
  | "branch_required"
  | "branch_not_allowed"
  | "branch_unknown"
  // W5.2 teams
  | "team_unknown"
  | "not_your_team"
  // W5.3 deadlines, tasks and links
  | "deadline_set_by_policy"
  | "request_already_linked"
  | "case_resolved"
  | "task_title_invalid"
  | "task_due_in_past"
  | "task_assignee_not_on_case"
  | "task_limit"
  | "task_not_found"
  | "task_finished"
  | "task_reason_not_used"
  | "link_reference_invalid"
  | "link_case_not_found"
  | "link_to_itself"
  | "link_exists"
  | "link_limit"
  | "link_not_found"
  // W5.4 complaints and closing
  | "close_blocked"
  | "not_a_complaint"
  // B25b annotations (internal comments and evidence references)
  | "case_closed"
  | "comment_body_invalid"
  | "evidence_reference_invalid"
  | "evidence_title_invalid"
  | "evidence_note_invalid"
  | "evidence_duplicate"
  | "evidence_document_not_found"
  | "evidence_document_not_ready"
  | "evidence_link_denied"
  // API idempotency outcomes (docs/06-API/05-Idempotency.md §9, §12, §16, §21)
  | "idempotency_conflict"
  | "idempotency_in_progress"
  | "idempotency_expired"
  | "unknown_outcome";

export interface CaseServiceError {
  code: CaseServiceErrorCode;
  message: string;
  /** The body field at fault, for `field_invalid`. */
  field?: string;
  /** Every unmet rule, for `close_blocked`. */
  blockers?: ClosingBlocker[];
}

export type CaseApplyResult = { ok: true; state: CaseState } | { ok: false; error: CaseError };
export type CaseServiceResult = { ok: true; state: CaseState } | { ok: false; error: CaseServiceError };

/**
 * Capability per command. Closing and reopening are governed by `case.close`
 * (BANKOS-CASE-120/230/240); every other transition and reassignment is
 * `case.update`/`case.assign`. A reopen is recognised by the *current* status
 * being CLOSED, because its target (IN_PROGRESS) is an ordinary transition.
 */
function permissionFor(state: CaseState, command: CaseCommand): Permission {
  switch (command.type) {
    case "assign":
    case "assign_team":
    case "move_branch":
      return "case.assign";
    case "take":
      return "case.take";
    case "deadline":
      return "case.deadline";
    case "priority":
    case "escalate":
      return "case.update";
    default:
  }
  if (state.status === "CLOSED" || command.targetStatus === "CLOSED") return "case.close";
  return "case.update";
}

/** May this principal open a case in this tenant? */
export function authorizeCaseCreate(principal: Principal, tenantId: string): AuthorizationDecision {
  return authorize(principal, { permission: "case.create", tenantId });
}

/** May this principal act on this case at all? */
export function authorizeCaseAction(
  principal: Principal,
  state: CaseState,
  command: CaseCommand
): AuthorizationDecision {
  return authorize(principal, { permission: permissionFor(state, command), tenantId: state.tenantId });
}

const DENIAL_MESSAGE: Record<string, string> = {
  missing_permission: "You do not have permission to perform this action.",
  tenant_mismatch: "The requested resource belongs to another tenant.",
  out_of_scope_branch: "The requested resource is outside your branch scope."
};

/** Authorization first, so a denial is a denial and not a state disclosure. */
export function handleCaseCommand(
  principal: Principal,
  state: CaseState,
  command: CaseCommand
): CaseApplyResult {
  const decision = authorizeCaseAction(principal, state, command);
  if (!decision.allowed) {
    return {
      ok: false,
      error: { code: decision.reason, message: DENIAL_MESSAGE[decision.reason] ?? "Not authorized." }
    };
  }
  return applyCaseCommand(state, command);
}

function isBlank(value: string | undefined): boolean {
  return value === undefined || value.trim() === "";
}

/**
 * Apply a command. Ordering is deliberate:
 *   1. optimistic lock, 2. assignment rules, 3. transition rules.
 * A stale command therefore fails on the lock even if it would also be illegal.
 * The exception is taking a case a colleague already has: "it is taken" is the
 * useful answer, and reloading would only lead to it.
 */
export function applyCaseCommand(state: CaseState, command: CaseCommand): CaseApplyResult {
  if (command.type === "take" && state.assigneeSubject !== null) {
    return { ok: false, error: alreadyTaken(state, command.actor) };
  }

  if (command.expectedVersion !== state.version) {
    return {
      ok: false,
      error: {
        code: "version_conflict",
        message: `Case ${state.caseId} has moved on (expected version ${command.expectedVersion}, current ${state.version}).`
      }
    };
  }

  switch (command.type) {
    case "assign":
      return applyAssign(state, command);
    case "assign_team":
      return whileOpen(state, command, "be given to a team", { teamId: command.teamId, assigneeSubject: null });
    case "take":
      return whileOpen(state, command, "be taken", {
        assigneeSubject: command.actor,
        status: state.status === "NEW" ? "ASSIGNED" : state.status
      });
    case "priority":
      if (state.priority === command.priority) {
        return { ok: false, error: { code: "priority_unchanged", message: "The case already has that priority." } };
      }
      return whileOpen(state, command, "change priority", { priority: command.priority });
    case "escalate":
      return applyEscalate(state, command);
    case "deadline":
      return applyDeadline(state, command);
    case "move_branch":
      return applyMoveBranch(state, command);
    default:
      return applyTransition(state, command);
  }
}

export function alreadyTaken(state: CaseState, actor: string): CaseError {
  return {
    code: "already_taken",
    message: state.assigneeSubject === actor ? "You already have this case." : "A colleague already has this case."
  };
}

/** Changes that only make sense while there is still work to do. */
function whileOpen(state: CaseState, command: CaseCommand, what: string, change: Partial<CaseState>): CaseApplyResult {
  if (state.status === "RESOLVED" || state.status === "CLOSED") {
    return { ok: false, error: { code: "invalid_transition", message: `A ${state.status} case cannot ${what}.` } };
  }
  return { ok: true, state: { ...state, ...change, version: state.version + 1, updatedAt: command.at } };
}

/**
 * Can be done again. Moving to another team clears the person, as giving it to a
 * team does; without a move the person keeps it.
 */
function applyEscalate(state: CaseState, command: EscalateCaseCommand): CaseApplyResult {
  if (isBlank(command.reason)) {
    return { ok: false, error: { code: "reason_required", message: "Say why the case is being escalated." } };
  }
  const team = command.escalationTeamId ?? null;
  return whileOpen(state, command, "be escalated", {
    priority: "HIGH",
    escalatedAt: command.at,
    ...(team === null || team === state.teamId ? {} : { teamId: team, assigneeSubject: null })
  });
}

function applyAssign(state: CaseState, command: AssignCaseCommand): CaseApplyResult {
  if (isBlank(command.assigneeSubject)) {
    return { ok: false, error: { code: "assignee_required", message: "An assignee is required." } };
  }
  // Assignment is a pre-resolution activity. Reassigning a resolved or closed
  // case would suggest work is expected on it, which the lifecycle denies.
  if (state.status === "RESOLVED" || state.status === "CLOSED") {
    return {
      ok: false,
      error: {
        code: "invalid_transition",
        message: `A ${state.status} case cannot be reassigned.`
      }
    };
  }
  return {
    ok: true,
    state: {
      ...state,
      assigneeSubject: command.assigneeSubject,
      // A new case becomes ASSIGNED; an in-flight case keeps its status.
      status: state.status === "NEW" ? "ASSIGNED" : state.status,
      version: state.version + 1,
      updatedAt: command.at
    }
  };
}

function applyDeadline(state: CaseState, command: MoveCaseDeadlineCommand): CaseApplyResult {
  const refuse = (code: CaseErrorCode, message: string): CaseApplyResult => ({ ok: false, error: { code, message } });
  if (isBlank(command.reason)) return refuse("reason_required", "Say why the deadline is moving.");
  if (state.pausedAt !== null) return refuse("deadline_fixed", "The deadline is paused while the case waits for outside input.");
  if (state.status === "RESOLVED" || state.status === "CLOSED") {
    return refuse("deadline_fixed", `The deadline of a ${state.status} case cannot be moved.`);
  }
  if (Date.parse(command.dueAt) <= Date.parse(command.at)) return refuse("deadline_in_past", "Choose a deadline in the future.");
  if (state.slaDueAt !== null && Date.parse(state.slaDueAt) === Date.parse(command.dueAt)) {
    return refuse("deadline_unchanged", "That is already the deadline.");
  }
  const dueAt = new Date(command.dueAt).toISOString();
  return {
    ok: true,
    state: { ...state, slaDueAt: dueAt, firstDueAt: state.firstDueAt ?? dueAt, version: state.version + 1, updatedAt: command.at }
  };
}

/**
 * The deadline stops while the case waits for outside input, if its type allows
 * that, and moves by the time waited when the wait ends. A case that is already
 * late does not stop and stays late.
 */
function pauseFor(state: CaseState, target: CaseStatus, at: string): Pick<CaseState, "slaDueAt" | "pausedAt"> {
  const { slaDueAt, pausedAt } = state;
  if (slaDueAt === null) return { slaDueAt, pausedAt: null };
  if (pausedAt !== null) {
    const waited = Math.max(0, Date.parse(at) - Date.parse(pausedAt));
    return { slaDueAt: new Date(Date.parse(slaDueAt) + waited).toISOString(), pausedAt: null };
  }
  const stops = target === "PENDING_EXTERNAL_INPUT" && state.pauseAllowed && Date.parse(at) < Date.parse(slaDueAt);
  return { slaDueAt, pausedAt: stops ? at : null };
}

/**
 * Allowed in every status, so that older cases can be given a branch. The person
 * and team are cleared because their profiles may not reach the new branch.
 */
function applyMoveBranch(state: CaseState, command: MoveCaseBranchCommand): CaseApplyResult {
  if (isBlank(command.reason)) {
    return { ok: false, error: { code: "reason_required", message: "Say why the case is moving." } };
  }
  if (state.branchCode === command.branchCode) {
    return { ok: false, error: { code: "branch_unchanged", message: "The case is already in that branch." } };
  }
  return {
    ok: true,
    state: { ...state, branchCode: command.branchCode, assigneeSubject: null, teamId: null, version: state.version + 1, updatedAt: command.at }
  };
}

function applyTransition(state: CaseState, command: TransitionCaseCommand): CaseApplyResult {
  if (!isCaseStatus(command.targetStatus)) {
    return {
      ok: false,
      error: { code: "invalid_transition", message: "targetStatus is not a known case status." }
    };
  }

  if (!canTransition(state.status, command.targetStatus)) {
    // A reopen of an already-open case is the most common mistake, so it gets a
    // clearer message than a generic illegal transition.
    if (state.status !== "CLOSED" && command.targetStatus === state.status) {
      return {
        ok: false,
        error: { code: "invalid_transition", message: `Case is already ${state.status}.` }
      };
    }
    return {
      ok: false,
      error: {
        code: "invalid_transition",
        message: `A ${state.status} case cannot move to ${command.targetStatus}.`
      }
    };
  }

  if (command.targetStatus === "RESOLVED" && isBlank(command.note)) {
    return {
      ok: false,
      error: { code: "resolution_note_required", message: "A resolution note is required to resolve a case." }
    };
  }

  const target = command.targetStatus;
  const resolving = target === "RESOLVED";
  const closing = target === "CLOSED";
  const reopening = state.status === "CLOSED";
  const complaint = state.kind === "COMPLAINT";

  const invalid = (field: string, message: string): CaseApplyResult => ({ ok: false, error: { code: "field_invalid", field, message } });
  if (reopening || (state.status === "RESOLVED" && !closing)) {
    if (isBlank(command.reason)) {
      return { ok: false, error: { code: "reason_required", message: `Say why the case is being ${reopening ? "reopened" : "sent back"}.` } };
    }
  } else if (command.reason !== undefined) {
    return invalid("reason", "A reason is only for sending a case back or reopening it.");
  }
  if (resolving && complaint) {
    if (isBlank(command.resolutionCategory)) return invalid("resolution_category", "Say how the complaint ended.");
  } else if (command.resolutionCategory !== undefined) {
    return invalid("resolution_category", "This is only for resolving a complaint.");
  }
  if (command.noAnswerReason !== undefined && !(closing && complaint && !isBlank(command.noAnswerReason))) {
    return invalid("no_answer_reason", "This is only for closing a complaint that got no final answer.");
  }

  return {
    ok: true,
    state: {
      ...state,
      ...pauseFor(state, target, command.at),
      status: target,
      version: state.version + 1,
      updatedAt: command.at,
      // The timestamps follow the status exactly, so they cannot drift from it
      // (the migration enforces the same invariant in the database).
      resolvedAt: resolving || closing ? state.resolvedAt ?? command.at : null,
      closedAt: closing ? command.at : null,
      resolutionNote: resolving ? (command.note as string) : closing ? state.resolutionNote : null,
      resolvedBySubject: resolving ? command.actor : state.resolvedBySubject,
      // For a case resolved before W5.4, the earliest time still known.
      firstResolvedAt: state.firstResolvedAt ?? state.resolvedAt ?? (resolving ? command.at : null),
      firstClosedAt: state.firstClosedAt ?? state.closedAt ?? (closing ? command.at : null),
      reopenCount: state.reopenCount + (reopening ? 1 : 0)
    }
  };
}

/**
 * BANKOS-CASE-151, worked out when read so it is never out of date. Null when the
 * case has no deadline. Informational only: a late case is shown as late, and
 * nothing is reassigned or sent by itself (owner's decision 3).
 */
export function caseSlaState(state: CaseState, now: string): CaseSlaState | null {
  if (state.slaDueAt === null) return null;
  if (state.status === "RESOLVED" || state.status === "CLOSED") return "COMPLETED";
  if (state.pausedAt) return "PAUSED";
  const left = Date.parse(state.slaDueAt) - Date.parse(now);
  if (left <= 0) return "BREACHED";
  return state.warningHours && left <= state.warningHours * 3_600_000 ? "WARNING" : "ON_TRACK";
}

/** Whether a resolved case was resolved at or after its deadline. Null while open, or without a deadline. */
export function completedLate(state: CaseState): boolean | null {
  if (state.slaDueAt === null || state.resolvedAt === null) return null;
  return Date.parse(state.resolvedAt) >= Date.parse(state.slaDueAt);
}

/** Milliseconds since the case was opened. Never negative on a sane clock. */
export function caseAgeMs(state: CaseState, now: string): number {
  return Date.parse(now) - Date.parse(state.openedAt);
}

// ── List cursors (§44: keyset pagination, never offset) ──────────────────────

export const CASE_ORDERS = ["newest", "deadline"] as const;
export type CaseOrder = (typeof CASE_ORDERS)[number];

/** The sort key of the last row. It fits only the order it came from. */
export type CaseCursor = { openedAt: string; id: string } | { dueAt: string | null; id: string };

export function cursorOrder(cursor: CaseCursor): CaseOrder {
  return "dueAt" in cursor ? "deadline" : "newest";
}

/**
 * Cursors are opaque to clients and carry no secret — just the sort key of the
 * last row. They are not signed: forging one can only move a caller within the
 * tenant-scoped result set it is already authorized to read.
 */
export function encodeCaseCursor(cursor: CaseCursor): string {
  return Buffer.from(JSON.stringify("dueAt" in cursor ? { d: cursor.dueAt, i: cursor.id } : { t: cursor.openedAt, i: cursor.id }), "utf8").toString("base64url");
}

const CURSOR_RAW = /^[A-Za-z0-9_-]{1,1024}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function decodeCaseCursor(raw: string): CaseCursor | null {
  if (!CURSOR_RAW.test(raw)) return null;

  let parsed: unknown;
  try {
    parsed = JSON.parse(Buffer.from(raw, "base64url").toString("utf8"));
  } catch {
    return null;
  }

  if (parsed === null || typeof parsed !== "object") return null;
  const { t, d, i } = parsed as { t?: unknown; d?: unknown; i?: unknown };
  if (typeof i !== "string" || !UUID.test(i)) return null;
  if (d !== undefined) {
    if (t !== undefined || (d !== null && (typeof d !== "string" || !isIsoTimestamp(d)))) return null;
    return { dueAt: d as string | null, id: i };
  }
  if (typeof t !== "string" || !isIsoTimestamp(t)) return null;

  return { openedAt: t, id: i };
}

export const CASE_PAGE_LIMIT_DEFAULT = 50;
export const CASE_PAGE_LIMIT_MAX = 200;

export interface CaseQuery {
  tenantId: string;
  branchCode?: string;
  status?: CaseStatus;
  caseType?: string;
  assigneeSubject?: string;
  customerReference?: string;
  /** A team's ID, or "mine" for every team the caller is in. */
  teamId?: string;
  unassigned?: boolean;
  priority?: CasePriority;
  kind?: CaseKind;
  /** Exactly these references, linked to the case now. */
  linkedTo?: { type: ReferenceType; reference: string };
  /** Past its deadline, still open and not paused. */
  late?: boolean;
  escalated?: boolean;
  /** Opened at or after. */
  openedFrom?: string;
  /** Opened before. */
  openedTo?: string;
  /**
   * `deadline` is soonest first, then cases without one, and leaves out resolved
   * and closed cases: otherwise years of finished work would come first.
   */
  order?: CaseOrder;
  limit: number;
  cursor?: CaseCursor | null;
}

export interface CasePage {
  cases: CaseState[];
  /** The raw sort key of the last returned row, or null on the last page. */
  nextCursor: CaseCursor | null;
}

// ── Service seam ─────────────────────────────────────────────────────────────
// The HTTP route depends on this interface, not on PostgreSQL, so the boundary
// can be tested with a fake exactly as the audit route is. The durable
// implementation lives in persistence/case-store.ts.

export interface CreateCaseRequest {
  caseType: string;
  summary: string;
  priority?: CasePriority;
  customerReference?: string | null;
  /** Policy-supplied. The platform never defaults a due time. */
  slaDueAt?: string | null;
  /**
   * Optional TOVARYN request to link at creation (PRD §8 / LMD §25). The link is
   * stored on `operational_request.case_id`, which already exists, rather than a
   * new association table; a general association model is deferred.
   */
  requestId?: string | null;
  /** Needed only when the caller can work in more than one branch. */
  branchCode?: string | null;
  /** Required for a complaint type, and refused for any other. */
  complaint?: NewComplaint;
}

/** A case plus the derived references the API returns with it. */
export interface CaseView {
  state: CaseState;
  linkedRequestIds: string[];
  /** Only when one case is read, not in a list: null unless it is a complaint. */
  complaint?: Complaint | null;
  /** Only when one case is read: what stops the reader closing it. */
  closingBlockers?: ClosingBlocker[];
}

export interface CaseViewPage {
  cases: CaseView[];
  nextCursor: CaseCursor | null;
}

/** What a caller gets after a change to a case they cannot see: enough to refer to it. */
export interface CaseReceipt {
  caseId: string;
  caseType?: string;
  openedAt?: string;
}

export type CaseViewOutcome =
  | { ok: true; view: null; receipt: CaseReceipt; replayed?: boolean }
  | {
      ok: true;
      view: CaseView;
      /**
       * True when this response is the replay of an earlier keyed request. The
       * effect was not applied again; the view is the case as it stands now.
       */
      replayed?: boolean;
    }
  | { ok: false; error: CaseServiceError };

/**
 * The caller-supplied part of an idempotency claim. The store derives the tenant,
 * the §7 scope (the authenticated client) and the retention window, so a route
 * cannot accidentally widen or forget them.
 */
export interface CaseIdempotency {
  key: string;
  /** Stable operation name, e.g. `case.assign`. */
  operation: string;
  /** From `requestFingerprint()` over the tenant, target and payload. */
  fingerprint: string;
  /** Caller-supplied clock, so idempotency decisions are deterministic. */
  at: string;
  correlationId?: string | null;
}

export interface CaseService {
  create(
    _principal: Principal,
    _tenantId: string,
    _request: CreateCaseRequest,
    _idempotency?: CaseIdempotency
  ): Promise<CaseViewOutcome>;
  /** Null when missing or hidden from this person. Every read takes the person asking. */
  get(_principal: Principal, _tenantId: string, _caseId: string, _correlationId?: string | null): Promise<CaseView | null>;
  list(_principal: Principal, _query: CaseQuery): Promise<CaseViewPage>;
  command(
    _principal: Principal,
    _tenantId: string,
    _caseId: string,
    _command: CaseCommand,
    _idempotency?: CaseIdempotency
  ): Promise<CaseViewOutcome>;

  // B25b annotations. The types live in case-annotations.ts so the pure
  // annotation rules stay separate from the lifecycle rules; this import is
  // type-only, so there is no runtime cycle.
  addComment(
    _principal: Principal,
    _tenantId: string,
    _caseId: string,
    _request: AddCaseCommentRequest,
    _idempotency?: CaseIdempotency
  ): Promise<CaseCommentOutcome>;
  /** `null` when the case is missing or hidden from this person. */
  listComments(_principal: Principal, _query: AnnotationQuery): Promise<CaseCommentPage | null>;
  addEvidence(
    _principal: Principal,
    _tenantId: string,
    _caseId: string,
    _request: AddCaseEvidenceRequest,
    _idempotency?: CaseIdempotency
  ): Promise<CaseEvidenceOutcome>;
  /** `null` when the case is missing or hidden from this person. */
  listEvidence(_principal: Principal, _query: AnnotationQuery): Promise<CaseEvidencePage | null>;

  // W5.3. Each read is null when the case is missing or hidden from this person.
  addTask(_principal: Principal, _tenantId: string, _caseId: string, _request: AddCaseTaskRequest, _idempotency?: CaseIdempotency): Promise<CasePartOutcome<CaseTask>>;
  finishTask(_principal: Principal, _tenantId: string, _caseId: string, _taskId: string, _request: FinishCaseTaskRequest, _idempotency?: CaseIdempotency): Promise<CasePartOutcome<CaseTask>>;
  listTasks(_principal: Principal, _query: AnnotationQuery): Promise<CasePart<CaseTask> | null>;
  addLink(_principal: Principal, _tenantId: string, _caseId: string, _request: AddCaseLinkRequest, _idempotency?: CaseIdempotency): Promise<CasePartOutcome<CaseLink>>;
  /** Gives back the link that was removed. */
  removeLink(_principal: Principal, _tenantId: string, _caseId: string, _linkId: string, _idempotency?: CaseIdempotency): Promise<CasePartOutcome<{ linkId: string }>>;
  listLinks(_principal: Principal, _query: AnnotationQuery): Promise<CasePart<CaseLink> | null>;
  // W5.4.
  recordContact(_principal: Principal, _tenantId: string, _caseId: string, _request: RecordContactRequest, _idempotency?: CaseIdempotency): Promise<CasePartOutcome<CaseContact>>;
  listContacts(_principal: Principal, _query: AnnotationQuery): Promise<CasePart<CaseContact> | null>;
  summary(_principal: Principal, _query: SummaryQuery): Promise<CaseSummary>;
  /** Newest first. */
  listHistory(_principal: Principal, _query: AnnotationQuery): Promise<CasePart<CaseHistoryEntry> | null>;
}
