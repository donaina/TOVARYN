// Case lifecycle (ticket B25a).
//
// The domain is pure: authorization, transitions, resolution rules, SLA and
// cursors are tested directly. Durability and the audit coupling are tested
// against PostgreSQL in tests/db.
//
//     npm test

import test from "node:test";
import assert from "node:assert/strict";

import {
  applyCaseCommand,
  caseAgeMs,
  caseSlaState,
  canTransition,
  createCase,
  decodeCaseCursor,
  encodeCaseCursor,
  handleCaseCommand,
  isTerminalCase
} from "../../apps/api/src/domain/case.ts";

const TENANT = "11111111-1111-1111-1111-111111111111";
const OTHER_TENANT = "99999999-9999-9999-9999-999999999999";
const CASE_ID = "33333333-0000-0000-0000-000000000003";
const AT = "2026-10-19T10:00:00.000Z";
const LATER = "2026-10-20T10:00:00.000Z";

function principal(overrides = {}) {
  return {
    subject: "staff-1",
    tenantId: TENANT,
    branchIds: [],
    roles: ["staff.operations_manager"],
    permissions: ["case.view", "case.create", "case.update", "case.assign", "case.close"],
    expiresAt: Math.floor(Date.now() / 1000) + 300,
    kind: "staff",
    ...overrides
  };
}

function newCase(overrides = {}) {
  return createCase({
    caseId: CASE_ID,
    tenantId: TENANT,
    caseType: "CUSTOMER_COMPLAINT",
    summary: "Customer reports a duplicate debit",
    openedBySubject: "staff-1",
    at: AT,
    ...overrides
  });
}

// ── Creation ─────────────────────────────────────────────────────────────────

test("creates a NEW case with an optimistic-lock version and no derived times", () => {
  const state = newCase();

  assert.equal(state.status, "NEW");
  assert.equal(state.version, 0);
  assert.equal(state.priority, "NORMAL");
  assert.equal(state.assigneeSubject, null);
  assert.equal(state.customerReference, null);
  assert.equal(state.resolutionNote, null);
  assert.equal(state.resolvedAt, null);
  assert.equal(state.closedAt, null);
});

test("a case type is a governed code, not free text", () => {
  assert.throws(() => newCase({ caseType: "customer complaint" }), /caseType/);
  assert.throws(() => newCase({ caseType: "" }), /caseType/);
});

test("a blank summary is refused at the domain boundary too", () => {
  assert.throws(() => newCase({ summary: "   " }), /summary/);
});

test("an unknown priority or a malformed SLA timestamp is refused", () => {
  assert.throws(() => newCase({ priority: "URGENT" }), /priority/);
  assert.throws(() => newCase({ slaDueAt: "2026-12-31" }), /slaDueAt/);
});

// ── Transitions ──────────────────────────────────────────────────────────────

test("the transition graph is explicit: arbitrary status writes are impossible", () => {
  assert.equal(canTransition("NEW", "IN_PROGRESS"), true);
  assert.equal(canTransition("IN_PROGRESS", "RESOLVED"), true);
  assert.equal(canTransition("RESOLVED", "CLOSED"), true);
  assert.equal(canTransition("CLOSED", "IN_PROGRESS"), true);
  // Not edges.
  assert.equal(canTransition("NEW", "CLOSED"), false);
  assert.equal(canTransition("NEW", "PENDING_EXTERNAL_INPUT"), false);
  assert.equal(canTransition("CLOSED", "RESOLVED"), false);
  assert.equal(canTransition("PENDING_EXTERNAL_INPUT", "CLOSED"), false);
});

test("a stale command fails on the version before the transition rules", () => {
  const state = newCase();
  const result = applyCaseCommand(state, {
    type: "transition",
    actor: "staff-1",
    targetStatus: "CLOSED",
    expectedVersion: 7,
    at: LATER
  });

  assert.equal(result.ok, false);
  assert.equal(result.error.code, "version_conflict");
});

test("an illegal transition names the states and changes nothing", () => {
  const state = newCase();
  const result = applyCaseCommand(state, {
    type: "transition",
    actor: "staff-1",
    targetStatus: "CLOSED",
    expectedVersion: 0,
    at: LATER
  });

  assert.equal(result.ok, false);
  assert.equal(result.error.code, "invalid_transition");
  assert.match(result.error.message, /NEW.*CLOSED/);
});

test("resolving requires a note and stamps resolved_at", () => {
  const started = applyCaseCommand(newCase(), {
    type: "transition",
    actor: "staff-1",
    targetStatus: "IN_PROGRESS",
    expectedVersion: 0,
    at: AT
  });
  assert.equal(started.ok, true);

  const refused = applyCaseCommand(started.state, {
    type: "transition",
    actor: "staff-1",
    targetStatus: "RESOLVED",
    expectedVersion: 1,
    at: LATER
  });
  assert.equal(refused.ok, false);
  assert.equal(refused.error.code, "resolution_note_required");

  const resolved = applyCaseCommand(started.state, {
    type: "transition",
    actor: "staff-1",
    targetStatus: "RESOLVED",
    expectedVersion: 1,
    at: LATER,
    note: "Reversal raised; customer informed."
  });
  assert.equal(resolved.ok, true);
  assert.equal(resolved.state.status, "RESOLVED");
  assert.equal(resolved.state.resolvedAt, LATER);
  assert.equal(resolved.state.resolutionNote, "Reversal raised; customer informed.");
  assert.equal(resolved.state.version, 2);
});

test("closing keeps the resolution and stamps closed_at", () => {
  const resolved = applyCaseCommand(newCase(), {
    type: "transition",
    actor: "staff-1",
    targetStatus: "RESOLVED",
    expectedVersion: 0,
    at: AT,
    note: "Resolved by phone."
  });
  assert.equal(resolved.ok, true);

  const closed = applyCaseCommand(resolved.state, {
    type: "transition",
    actor: "staff-1",
    targetStatus: "CLOSED",
    expectedVersion: 1,
    at: LATER
  });

  assert.equal(closed.ok, true);
  assert.equal(closed.state.status, "CLOSED");
  assert.equal(closed.state.resolvedAt, AT);
  assert.equal(closed.state.closedAt, LATER);
  assert.equal(closed.state.resolutionNote, "Resolved by phone.");
  assert.equal(isTerminalCase(closed.state.status), true);
});

test("reopening clears the closure times but the audit trail keeps the history", () => {
  const resolved = applyCaseCommand(newCase(), {
    type: "transition",
    actor: "staff-1",
    targetStatus: "RESOLVED",
    expectedVersion: 0,
    at: AT,
    note: "Resolved."
  });
  const closed = applyCaseCommand(resolved.state, {
    type: "transition",
    actor: "staff-1",
    targetStatus: "CLOSED",
    expectedVersion: 1,
    at: LATER
  });

  const reopened = applyCaseCommand(closed.state, {
    type: "transition",
    actor: "staff-1",
    targetStatus: "IN_PROGRESS",
    expectedVersion: 2,
    at: "2026-10-21T10:00:00.000Z",
    reason: "Customer disagrees."
  });

  assert.equal(reopened.ok, true);
  assert.equal(reopened.state.status, "IN_PROGRESS");
  assert.equal(reopened.state.resolvedAt, null);
  assert.equal(reopened.state.closedAt, null);
  assert.equal(reopened.state.resolutionNote, null);
});

// ── Assignment ───────────────────────────────────────────────────────────────

test("assigning a new case moves it to ASSIGNED; reassigning keeps its status", () => {
  const assigned = applyCaseCommand(newCase(), {
    type: "assign",
    actor: "staff-1",
    assigneeSubject: "staff-2",
    expectedVersion: 0,
    at: AT
  });
  assert.equal(assigned.ok, true);
  assert.equal(assigned.state.status, "ASSIGNED");
  assert.equal(assigned.state.assigneeSubject, "staff-2");

  const started = applyCaseCommand(assigned.state, {
    type: "transition",
    actor: "staff-1",
    targetStatus: "IN_PROGRESS",
    expectedVersion: 1,
    at: AT
  });
  assert.equal(started.ok, true);

  const reassigned = applyCaseCommand(started.state, {
    type: "assign",
    actor: "staff-1",
    assigneeSubject: "staff-3",
    expectedVersion: 2,
    at: LATER
  });
  assert.equal(reassigned.ok, true);
  assert.equal(reassigned.state.status, "IN_PROGRESS");
  assert.equal(reassigned.state.assigneeSubject, "staff-3");
});

test("a resolved or closed case cannot be assigned, and an empty assignee is refused", () => {
  const resolved = applyCaseCommand(newCase(), {
    type: "transition",
    actor: "staff-1",
    targetStatus: "RESOLVED",
    expectedVersion: 0,
    at: AT,
    note: "Done."
  });

  const refused = applyCaseCommand(resolved.state, {
    type: "assign",
    actor: "staff-1",
    assigneeSubject: "staff-2",
    expectedVersion: 1,
    at: LATER
  });
  assert.equal(refused.ok, false);
  assert.equal(refused.error.code, "invalid_transition");

  const blank = applyCaseCommand(newCase(), {
    type: "assign",
    actor: "staff-1",
    assigneeSubject: "  ",
    expectedVersion: 0,
    at: AT
  });
  assert.equal(blank.ok, false);
  assert.equal(blank.error.code, "assignee_required");
});

// ── Authorization ────────────────────────────────────────────────────────────

test("authorization is evaluated before state rules", () => {
  const denied = handleCaseCommand(principal({ permissions: ["case.view"] }), newCase(), {
    type: "transition",
    actor: "staff-1",
    targetStatus: "CLOSED",
    expectedVersion: 99,
    at: AT
  });

  // A version conflict would also be true; the denial is reported instead so the
  // response does not leak the case's state.
  assert.equal(denied.ok, false);
  assert.equal(denied.error.code, "missing_permission");
});

test("assign, update, close and reopen require their own capabilities", () => {
  const state = newCase();

  const assign = handleCaseCommand(principal({ permissions: ["case.update"] }), state, {
    type: "assign",
    actor: "staff-1",
    assigneeSubject: "staff-2",
    expectedVersion: 0,
    at: AT
  });
  assert.equal(assign.error.code, "missing_permission");

  const update = handleCaseCommand(principal({ permissions: ["case.close"] }), state, {
    type: "transition",
    actor: "staff-1",
    targetStatus: "IN_PROGRESS",
    expectedVersion: 0,
    at: AT
  });
  assert.equal(update.error.code, "missing_permission");

  const close = handleCaseCommand(principal({ permissions: ["case.update"] }), state, {
    type: "transition",
    actor: "staff-1",
    targetStatus: "RESOLVED",
    expectedVersion: 0,
    at: AT,
    note: "x"
  });
  // RESOLVED is an ordinary update, not a closure.
  assert.equal(close.ok, true);

  // A reopen is a closure action even though its target is IN_PROGRESS.
  let closed = applyCaseCommand(state, {
    type: "transition",
    actor: "staff-1",
    targetStatus: "RESOLVED",
    expectedVersion: 0,
    at: AT,
    note: "x"
  });
  closed = applyCaseCommand(closed.state, {
    type: "transition",
    actor: "staff-1",
    targetStatus: "CLOSED",
    expectedVersion: 1,
    at: LATER
  });

  const reopen = handleCaseCommand(principal({ permissions: ["case.update"] }), closed.state, {
    type: "transition",
    actor: "staff-1",
    targetStatus: "IN_PROGRESS",
    expectedVersion: 2,
    at: LATER
  });
  assert.equal(reopen.error.code, "missing_permission");
});

test("a case in another tenant cannot be acted on", () => {
  const denied = handleCaseCommand(principal(), newCase({ tenantId: OTHER_TENANT }), {
    type: "assign",
    actor: "staff-1",
    assigneeSubject: "staff-2",
    expectedVersion: 0,
    at: AT
  });

  assert.equal(denied.ok, false);
  assert.equal(denied.error.code, "tenant_mismatch");
});

// ── SLA and age ──────────────────────────────────────────────────────────────

test("SLA state is null without a policy, on track before due, breached after, completed when resolved", () => {
  assert.equal(caseSlaState(newCase(), AT), null);

  const withSla = newCase({ slaDueAt: "2026-10-20T10:00:00.000Z" });
  assert.equal(caseSlaState(withSla, "2026-10-20T09:59:59.000Z"), "ON_TRACK");
  assert.equal(caseSlaState(withSla, "2026-10-20T10:00:00.000Z"), "BREACHED");

  const resolved = applyCaseCommand(withSla, {
    type: "transition",
    actor: "staff-1",
    targetStatus: "RESOLVED",
    expectedVersion: 0,
    at: AT,
    note: "Done."
  });
  // A resolved case is completed even if the clock is past due.
  assert.equal(caseSlaState(resolved.state, "2026-10-25T00:00:00.000Z"), "COMPLETED");
});

test("age is measured from opened_at", () => {
  assert.equal(caseAgeMs(newCase(), "2026-10-20T10:00:00.000Z"), 24 * 60 * 60 * 1000);
});

// ── Cursors ──────────────────────────────────────────────────────────────────

test("case cursors round-trip and are opaque", () => {
  const cursor = { openedAt: AT, id: CASE_ID };
  const encoded = encodeCaseCursor(cursor);

  assert.doesNotMatch(encoded, /2026-10-19/);
  assert.deepEqual(decodeCaseCursor(encoded), cursor);
});

test("a malformed or foreign cursor is refused rather than restarting page one", () => {
  assert.equal(decodeCaseCursor("not-a-cursor"), null);
  assert.equal(decodeCaseCursor(Buffer.from(JSON.stringify({ t: "2026-10-19" })).toString("base64url")), null);
  assert.equal(
    decodeCaseCursor(Buffer.from(JSON.stringify({ t: AT, i: "not-a-uuid" })).toString("base64url")),
    null
  );
});
