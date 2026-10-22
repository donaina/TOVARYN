// B13a — request/approval workflow state machine.
//
// These tests pin the *reviewed* pilot decision recorded in
// docs/06-API/14-Request_Workflow_State_Machine.md. Every denial path is tested,
// not just the happy path, because the denial paths are the safety properties.

import test from "node:test";
import assert from "node:assert/strict";

import {
  apply,
  authorizeWorkflowAction,
  createRequestWorkflow,
  handleWorkflowCommand,
  isOverdue,
  isTerminal,
  OUTCOME_STATUSES,
  REQUEST_WORKFLOW_STATUSES
} from "../../apps/api/src/domain/request-workflow.ts";
import { workflowErrorToApiError } from "../../apps/api/src/http/domain-error-mapping.ts";

const AT = "2026-10-18T09:00:00.000Z";
const LATER = "2026-10-18T10:00:00.000Z";
const MAKER = "user:maker-1";
const CHECKER = "user:checker-1";
const TENANT = "tenant_a";
const BRANCH = "branch_1";

function principal(overrides = {}) {
  return {
    subject: CHECKER,
    tenantId: TENANT,
    branchIds: [],
    roles: [],
    // `workflow.approve` decides, `request.assign` assigns a request.
    permissions: ["workflow.approve", "request.assign"],
    expiresAt: 9_999_999_999,
    kind: "staff",
    ...overrides
  };
}

function pending(overrides = {}) {
  return createRequestWorkflow({
    requestId: "req_1",
    tenantId: TENANT,
    makerSubject: MAKER,
    at: AT,
    slaDurationMs: 24 * 60 * 60 * 1000,
    ...overrides
  });
}

function expectFailure(result) {
  assert.equal(result.ok, false, "expected the command to be rejected");
  return result.error;
}

test("a new request starts PENDING_APPROVAL at version 0 with no outcome attempt", () => {
  const state = pending();
  assert.equal(state.status, "PENDING_APPROVAL");
  assert.equal(state.version, 0);
  assert.equal(state.outcomeStatus, "NOT_ATTEMPTED");
  assert.equal(state.decidedAt, null);
  assert.equal(state.decidedBy, null);
  assert.equal(state.decisionNote, null);
  assert.equal(state.makerSubject, MAKER);
  assert.equal(state.assigneeSubject, null);
  assert.equal(state.branchId, null);
});

test("the workflow status set is the reviewed decision", () => {
  assert.ok(REQUEST_WORKFLOW_STATUSES.includes(pending().status));
  assert.deepEqual(REQUEST_WORKFLOW_STATUSES, ["PENDING_APPROVAL", "APPROVED", "REJECTED", "CANCELLED"]);
});

test("outcome statuses match the OpenAPI outcome_status enum exactly", () => {
  assert.deepEqual(OUTCOME_STATUSES, ["NOT_ATTEMPTED", "PENDING", "SUCCEEDED", "FAILED", "UNKNOWN"]);
});

test("SLA due date is derived from the supplied duration", () => {
  const state = pending({ slaDurationMs: 60 * 60 * 1000 });
  assert.equal(state.slaDueAt, "2026-10-18T10:00:00.000Z");
});

test("a non-positive SLA duration is a programming error, not a silent default", () => {
  assert.throws(() => pending({ slaDurationMs: 0 }), RangeError);
  assert.throws(() => pending({ slaDurationMs: -1 }), RangeError);
  assert.throws(() => pending({ slaDurationMs: Number.NaN }), RangeError);
});

test("a different person may approve, and approval records the decision", () => {
  const result = apply(pending(), {
    type: "approve",
    actor: CHECKER,
    expectedVersion: 0,
    at: LATER,
    decisionNote: "Verified the customer in branch."
  });
  assert.equal(result.ok, true);
  assert.equal(result.state.status, "APPROVED");
  assert.equal(result.state.version, 1);
  assert.equal(result.state.decidedBy, CHECKER);
  assert.equal(result.state.decidedAt, LATER);
  assert.equal(result.state.decisionNote, "Verified the customer in branch.");
  assert.equal(result.state.updatedAt, LATER);
});

test("approval MUST NOT advance the outcome status (approval is not execution)", () => {
  const result = apply(pending(), {
    type: "approve",
    actor: CHECKER,
    expectedVersion: 0,
    at: LATER,
    decisionNote: "ok"
  });
  assert.equal(result.ok, true);
  assert.equal(result.state.outcomeStatus, "NOT_ATTEMPTED");
});

test("a different person may reject, and rejection records the reason", () => {
  const result = apply(pending(), {
    type: "reject",
    actor: CHECKER,
    expectedVersion: 0,
    at: LATER,
    decisionNote: "Customer did not present identification."
  });
  assert.equal(result.ok, true);
  assert.equal(result.state.status, "REJECTED");
  assert.equal(result.state.version, 1);
  assert.equal(result.state.decidedBy, CHECKER);
  assert.equal(result.state.decisionNote, "Customer did not present identification.");
  assert.equal(result.state.outcomeStatus, "NOT_ATTEMPTED");
});

test("the maker cannot approve their own request", () => {
  const result = apply(pending(), {
    type: "approve",
    actor: MAKER,
    expectedVersion: 0,
    at: LATER,
    decisionNote: "self"
  });
  assert.equal(expectFailure(result).code, "self_approval_forbidden");
});

test("the maker cannot reject their own request either", () => {
  const result = apply(pending(), {
    type: "reject",
    actor: MAKER,
    expectedVersion: 0,
    at: LATER,
    decisionNote: "self"
  });
  assert.equal(expectFailure(result).code, "self_approval_forbidden");
});

test("a blank decision note is rejected", () => {
  for (const note of ["", "   ", "\t\n"]) {
    const result = apply(pending(), {
      type: "approve",
      actor: CHECKER,
      expectedVersion: 0,
      at: LATER,
      decisionNote: note
    });
    assert.equal(expectFailure(result).code, "decision_note_required");
  }
});

test("a rejected command leaves the original state untouched", () => {
  const before = pending();
  const snapshot = structuredClone(before);
  apply(before, { type: "approve", actor: MAKER, expectedVersion: 0, at: LATER, decisionNote: "x" });
  apply(before, { type: "approve", actor: CHECKER, expectedVersion: 9, at: LATER, decisionNote: "x" });
  assert.deepEqual(before, snapshot);
});

test("a stale version is rejected with version_conflict", () => {
  const result = apply(pending(), {
    type: "approve",
    actor: CHECKER,
    expectedVersion: 7,
    at: LATER,
    decisionNote: "ok"
  });
  assert.equal(expectFailure(result).code, "version_conflict");
});

test("the lock is checked BEFORE self-approval, so a stale self-approval reports the lock", () => {
  const result = apply(pending(), {
    type: "approve",
    actor: MAKER,
    expectedVersion: 3,
    at: LATER,
    decisionNote: "ok"
  });
  assert.equal(expectFailure(result).code, "version_conflict");
});

test("two concurrent checkers: the second is rejected once the request has advanced", () => {
  // Both checkers read version 0. The first decision persists and moves the
  // request to version 1. The second checker is still holding version 0, so the
  // otherwise-valid decision is refused purely on the optimistic lock.
  const readByBothCheckers = pending();
  const first = apply(readByBothCheckers, {
    type: "approve",
    actor: CHECKER,
    expectedVersion: 0,
    at: LATER,
    decisionNote: "ok"
  });
  assert.equal(first.ok, true);

  const second = apply(first.state, {
    type: "approve",
    actor: "user:checker-2",
    expectedVersion: 0,
    at: LATER,
    decisionNote: "also ok"
  });
  assert.equal(expectFailure(second).code, "version_conflict");
});

test("the state machine is pure, so it cannot enforce concurrency on its own", () => {
  // Documents the seam: apply() never mutates and never reads a clock. Two
  // applies against the same snapshot both succeed, which is why the durable
  // compare-and-swap is the repository's job (B13b) — the state machine supplies
  // the expectedVersion that makes that swap safe.
  const snapshot = pending();
  const a = apply(snapshot, { type: "approve", actor: CHECKER, expectedVersion: 0, at: LATER, decisionNote: "a" });
  const b = apply(snapshot, { type: "approve", actor: CHECKER, expectedVersion: 0, at: LATER, decisionNote: "b" });
  assert.equal(a.ok, true);
  assert.equal(b.ok, true);
  assert.equal(snapshot.status, "PENDING_APPROVAL");
  assert.equal(snapshot.version, 0);
});

test("a decided request is terminal: a further decision is an invalid transition", () => {
  const approved = apply(pending(), {
    type: "approve",
    actor: CHECKER,
    expectedVersion: 0,
    at: LATER,
    decisionNote: "ok"
  });
  const again = apply(approved.state, {
    type: "reject",
    actor: "user:checker-2",
    expectedVersion: 1,
    at: LATER,
    decisionNote: "changed my mind"
  });
  assert.equal(expectFailure(again).code, "invalid_transition");
});

test("every decided state is terminal", () => {
  assert.equal(isTerminal("APPROVED"), true);
  assert.equal(isTerminal("REJECTED"), true);
  assert.equal(isTerminal("CANCELLED"), true);
  assert.equal(isTerminal("PENDING_APPROVAL"), false);
});

test("assignment records an assignee and bumps the version without deciding", () => {
  const result = apply(pending(), {
    type: "assign",
    actor: "user:supervisor-1",
    assigneeSubject: CHECKER,
    expectedVersion: 0,
    at: LATER
  });
  assert.equal(result.ok, true);
  assert.equal(result.state.assigneeSubject, CHECKER);
  assert.equal(result.state.status, "PENDING_APPROVAL");
  assert.equal(result.state.version, 1);
  assert.equal(result.state.decidedBy, null);
  assert.equal(result.state.decisionNote, null);
});

test("assignment is not possible once a request is decided", () => {
  const approved = apply(pending(), {
    type: "approve",
    actor: CHECKER,
    expectedVersion: 0,
    at: LATER,
    decisionNote: "ok"
  });
  const result = apply(approved.state, {
    type: "assign",
    actor: "user:supervisor-1",
    assigneeSubject: "user:checker-2",
    expectedVersion: 1,
    at: LATER
  });
  assert.equal(expectFailure(result).code, "invalid_transition");
});

test("an approver may be the assignee, but never the maker", () => {
  const assigned = apply(pending(), {
    type: "assign",
    actor: "user:supervisor-1",
    assigneeSubject: CHECKER,
    expectedVersion: 0,
    at: LATER
  });
  const decided = apply(assigned.state, {
    type: "approve",
    actor: CHECKER,
    expectedVersion: 1,
    at: LATER,
    decisionNote: "ok"
  });
  assert.equal(decided.ok, true);
});

test("overdue is reported only while a request is undecided", () => {
  const state = pending();
  assert.equal(isOverdue(state, "2026-10-19T08:59:59.000Z"), false);
  assert.equal(isOverdue(state, "2026-10-19T09:00:01.000Z"), true);

  const decided = apply(state, {
    type: "approve",
    actor: CHECKER,
    expectedVersion: 0,
    at: LATER,
    decisionNote: "ok"
  });
  assert.equal(isOverdue(decided.state, "2030-01-01T00:00:00.000Z"), false);
});

test("a request with no SLA policy has no due time and is never overdue", () => {
  // A row stored before any SLA policy existed loads with slaDueAt = null, and
  // must not be reported as a breach.
  const state = { ...pending(), slaDueAt: null };
  assert.equal(isOverdue(state, "2030-01-01T00:00:00.000Z"), false);
});

// --- withdrawal (reviewed decision Q2) -------------------------------------

test("the maker may withdraw an undecided request, which cancels it", () => {
  const result = apply(pending(), {
    type: "withdraw",
    actor: MAKER,
    expectedVersion: 0,
    at: LATER,
    reason: "Wrong customer selected."
  });
  assert.equal(result.ok, true);
  assert.equal(result.state.status, "CANCELLED");
  assert.equal(result.state.version, 1);
  assert.equal(result.state.decidedBy, MAKER);
  assert.equal(result.state.decidedAt, LATER);
  assert.equal(result.state.decisionNote, "Wrong customer selected.");
  assert.equal(result.state.outcomeStatus, "NOT_ATTEMPTED");
});

test("withdrawing needs no justification, and records none when it is omitted", () => {
  for (const command of [
    { type: "withdraw", actor: MAKER, expectedVersion: 0, at: LATER },
    { type: "withdraw", actor: MAKER, expectedVersion: 0, at: LATER, reason: "   " }
  ]) {
    const result = apply(pending(), command);
    assert.equal(result.ok, true);
    assert.equal(result.state.status, "CANCELLED");
    assert.equal(result.state.decisionNote, null);
  }
});

test("someone who is not the maker cannot withdraw the request", () => {
  const result = apply(pending(), {
    type: "withdraw",
    actor: CHECKER,
    expectedVersion: 0,
    at: LATER
  });
  assert.equal(expectFailure(result).code, "not_the_maker");
});

test("an approved request cannot then be withdrawn", () => {
  const approved = apply(pending(), {
    type: "approve",
    actor: CHECKER,
    expectedVersion: 0,
    at: LATER,
    decisionNote: "ok"
  });
  const result = apply(approved.state, {
    type: "withdraw",
    actor: MAKER,
    expectedVersion: 1,
    at: LATER
  });
  assert.equal(expectFailure(result).code, "invalid_transition");
});

// --- authorization (reviewed decisions Q4 and Q5) --------------------------

test("handleWorkflowCommand enforces the approve permission", () => {
  const result = handleWorkflowCommand(
    principal({ permissions: ["case.view"] }),
    pending(),
    { type: "approve", actor: CHECKER, expectedVersion: 0, at: LATER, decisionNote: "ok" }
  );
  assert.equal(expectFailure(result).code, "missing_permission");
});

test("handleWorkflowCommand enforces tenant isolation", () => {
  const result = handleWorkflowCommand(
    principal({ tenantId: "tenant_b" }),
    pending(),
    { type: "approve", actor: CHECKER, expectedVersion: 0, at: LATER, decisionNote: "ok" }
  );
  assert.equal(expectFailure(result).code, "tenant_mismatch");
});

test("a platform principal may cross tenants only with the explicit capability", () => {
  const wildcard = principal({ tenantId: null, permissions: ["workflow.approve", "platform.cross_tenant"] });
  const allowed = handleWorkflowCommand(wildcard, pending(), {
    type: "approve",
    actor: CHECKER,
    expectedVersion: 0,
    at: LATER,
    decisionNote: "ok"
  });
  assert.equal(allowed.ok, true);

  const withoutCapability = principal({ tenantId: null, permissions: ["workflow.approve"] });
  const denied = handleWorkflowCommand(withoutCapability, pending(), {
    type: "approve",
    actor: CHECKER,
    expectedVersion: 0,
    at: LATER,
    decisionNote: "ok"
  });
  assert.equal(expectFailure(denied).code, "tenant_mismatch");
});

test("branch scope is enforced, and an empty scope means unrestricted", () => {
  const scoped = pending({ branchId: BRANCH });

  const outOfScope = handleWorkflowCommand(
    principal({ branchIds: ["branch_other"] }),
    scoped,
    { type: "approve", actor: CHECKER, expectedVersion: 0, at: LATER, decisionNote: "ok" }
  );
  assert.equal(expectFailure(outOfScope).code, "out_of_scope_branch");

  const inScope = handleWorkflowCommand(
    principal({ branchIds: [BRANCH] }),
    scoped,
    { type: "approve", actor: CHECKER, expectedVersion: 0, at: LATER, decisionNote: "ok" }
  );
  assert.equal(inScope.ok, true);

  const unrestricted = handleWorkflowCommand(
    principal({ branchIds: [] }),
    scoped,
    { type: "approve", actor: CHECKER, expectedVersion: 0, at: LATER, decisionNote: "ok" }
  );
  assert.equal(unrestricted.ok, true);
});

test("assignment needs the assignment capability", () => {
  const result = handleWorkflowCommand(
    principal({ permissions: ["workflow.approve"] }),
    pending(),
    { type: "assign", actor: CHECKER, assigneeSubject: CHECKER, expectedVersion: 0, at: LATER }
  );
  assert.equal(expectFailure(result).code, "missing_permission");
});

test("request assignment needs request.assign, not case.assign", () => {
  const requestAssigner = handleWorkflowCommand(
    principal({ permissions: ["request.assign"] }),
    pending(),
    { type: "assign", actor: CHECKER, assigneeSubject: CHECKER, expectedVersion: 0, at: LATER }
  );
  assert.equal(requestAssigner.ok, true);

  const caseAssigner = handleWorkflowCommand(
    principal({ permissions: ["case.assign"] }),
    pending(),
    { type: "assign", actor: CHECKER, assigneeSubject: CHECKER, expectedVersion: 0, at: LATER }
  );
  assert.equal(expectFailure(caseAssigner).code, "missing_permission");
});

test("withdrawal needs no capability beyond being the maker in scope", () => {
  const maker = principal({ subject: MAKER, permissions: [] });
  const result = handleWorkflowCommand(maker, pending(), {
    type: "withdraw",
    actor: MAKER,
    expectedVersion: 0,
    at: LATER
  });
  assert.equal(result.ok, true);
  assert.equal(result.state.status, "CANCELLED");
});

test("authorization is decided before the state rules, so denials do not leak state", () => {
  // Missing permission AND a stale version: the caller must learn nothing about
  // the request's version.
  const result = handleWorkflowCommand(
    principal({ permissions: [] }),
    pending(),
    { type: "approve", actor: CHECKER, expectedVersion: 42, at: LATER, decisionNote: "ok" }
  );
  assert.equal(expectFailure(result).code, "missing_permission");
});

test("authorizeWorkflowAction reports the reason directly", () => {
  const state = pending({ branchId: BRANCH });
  assert.deepEqual(authorizeWorkflowAction(principal(), state, "approve"), { allowed: true });
  assert.deepEqual(authorizeWorkflowAction(principal({ permissions: [] }), state, "approve"), {
    allowed: false,
    reason: "missing_permission"
  });
  assert.deepEqual(authorizeWorkflowAction(principal({ tenantId: "t2" }), state, "approve"), {
    allowed: false,
    reason: "tenant_mismatch"
  });
  assert.deepEqual(authorizeWorkflowAction(principal({ branchIds: ["b9"] }), state, "approve"), {
    allowed: false,
    reason: "out_of_scope_branch"
  });
});

// --- error mapping ---------------------------------------------------------

test("every domain failure maps onto a documented BANKOS_* error", () => {
  const cases = [
    ["missing_permission", "BANKOS_AUTH_PERMISSION_DENIED", "authorization", 403],
    ["tenant_mismatch", "BANKOS_AUTH_TENANT_MISMATCH", "authorization", 403],
    ["out_of_scope_branch", "BANKOS_AUTH_PERMISSION_DENIED", "authorization", 403],
    ["not_the_maker", "BANKOS_AUTH_PERMISSION_DENIED", "authorization", 403],
    ["version_conflict", "BANKOS_RESOURCE_VERSION_CONFLICT", "conflict", 409],
    ["invalid_transition", "BANKOS_INVALID_STATE", "business_rejection", 409],
    ["self_approval_forbidden", "BANKOS_WORKFLOW_SELF_APPROVAL_FORBIDDEN", "business_rejection", 409],
    ["decision_note_required", "BANKOS_VALIDATION_ERROR", "validation", 400],
    // Storage failures the pure rules cannot express.
    ["unknown_actor", "BANKOS_AUTH_PERMISSION_DENIED", "authorization", 403],
    ["not_found", "BANKOS_REQUEST_NOT_FOUND", "not_found", 404]
  ];
  for (const [code, apiCode, category, status] of cases) {
    const error = workflowErrorToApiError({ code, message: "m" });
    assert.equal(error.code, apiCode, code);
    assert.equal(error.category, category, code);
    assert.equal(error.status, status, code);
  }
});

test("a required decision note maps to a field-level validation detail", () => {
  const error = workflowErrorToApiError({ code: "decision_note_required", message: "A decision note is required." });
  assert.equal(error.details.length, 1);
  assert.equal(error.details[0].field, "decision_note");
});

test("branch and maker denials are distinguishable inside the shared 403 code", () => {
  assert.equal(workflowErrorToApiError({ code: "out_of_scope_branch", message: "m" }).details[0].code, "out_of_scope_branch");
  assert.equal(workflowErrorToApiError({ code: "not_the_maker", message: "m" }).details[0].code, "not_the_maker");
});
