// Durable case store (ticket B25a).
//
// The domain is pure, so it cannot stop two writers. These tests prove that the
// store enforces exclusivity with a compare-and-swap, and that every mutation's
// audit evidence is written in the same transaction — both against a real
// PostgreSQL. They also prove the B25 rule that closing a case cannot move a CBA
// operation out of UNKNOWN.
//
// Requires DATABASE_URL:
//
//     DATABASE_URL=... npm run test:db

import { after, before, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";

import { createCaseService } from "../../apps/api/src/persistence/case-store.ts";
import { applyMigrations, createScratchDatabase, dropScratchDatabase, hasDatabase, truncateAll } from "./harness.mjs";

const DB = "tovaryn_case_store_test";
const TENANT = "11111111-1111-1111-1111-111111111111";
const OTHER_TENANT = "99999999-9999-9999-9999-999999999999";
const REQUEST = "22222222-0000-0000-0000-000000000002";
const OPERATION = "44444444-0000-0000-0000-000000000004";

const staff = {
  opener: "22222222-0000-0000-0000-000000000001",
  assignee: "22222222-0000-0000-0000-000000000003",
  otherTenant: "22222222-0000-0000-0000-000000000004"
};

function principal(overrides = {}) {
  return {
    subject: "user:opener",
    tenantId: TENANT,
    branchIds: [],
    roles: ["staff.operations_manager"],
    permissions: ["case.view", "case.create", "case.update", "case.assign", "case.close", "request.view"],
    expiresAt: 9_999_999_999,
    kind: "staff",
    ...overrides
  };
}

const request = (overrides = {}) => ({
  caseType: "CUSTOMER_COMPLAINT",
  summary: "Customer reports a duplicate debit",
  ...overrides
});

async function auditRows(pool) {
  const { rows } = await pool.query(
    `SELECT action, resource_type, resource_id, outcome, actor_id, before_state, after_state, metadata
       FROM audit_event ORDER BY recorded_at, id`
  );
  return rows;
}

describe("case store (PostgreSQL)", { skip: !hasDatabase }, () => {
  let pool;
  let service;

  before(async () => {
    pool = await createScratchDatabase(DB);
    await applyMigrations(pool);
    service = createCaseService(pool);
  });

  after(async () => {
    if (pool) await pool.end();
    await dropScratchDatabase(DB);
  });

  beforeEach(async () => {
    await truncateAll(pool, "operational_request, operation, case_record, staff_user, tenant");
    await pool.query(
      `INSERT INTO tenant (id, code, display_name) VALUES ($1, 'T1', 'Test Bank'), ($2, 'T2', 'Other Bank')`,
      [TENANT, OTHER_TENANT]
    );
    await pool.query(
      `INSERT INTO staff_user (id, tenant_id, external_subject, display_name) VALUES
         ($1, $2, 'user:opener', 'Opener'),
         ($3, $2, 'user:assignee', 'Assignee'),
         ($4, $5, 'user:opener', 'Other-tenant opener')`,
      [staff.opener, TENANT, staff.assignee, staff.otherTenant, OTHER_TENANT]
    );
  });

  // ── Creation ────────────────────────────────────────────────────────────────

  it("creates a case and its evidence in one transaction", async () => {
    const result = await service.create(principal(), TENANT, request());
    assert.equal(result.ok, true);

    const { state } = result.view;
    assert.equal(state.status, "NEW");
    assert.equal(state.version, 0);
    assert.equal(state.openedBySubject, "user:opener");

    const stored = await pool.query(`SELECT status, version, priority FROM case_record WHERE id = $1`, [
      state.caseId
    ]);
    assert.deepEqual(stored.rows[0], { status: "NEW", version: 0, priority: "NORMAL" });

    const audit = await auditRows(pool);
    assert.equal(audit.length, 1);
    assert.equal(audit[0].action, "case.created");
    assert.equal(audit[0].resource_type, "CASE");
    assert.equal(audit[0].resource_id, state.caseId);
    assert.equal(audit[0].actor_id, "user:opener");
    assert.equal(audit[0].outcome, "SUCCEEDED");
  });

  it("links a request at creation and returns the link on read", async () => {
    await seedRequest(pool, REQUEST, "PENDING_APPROVAL");

    const result = await service.create(principal(), TENANT, request({ requestId: REQUEST }));
    assert.equal(result.ok, true, result.ok ? undefined : result.error.message);
    assert.deepEqual(result.view.linkedRequestIds, [REQUEST]);

    const linked = await pool.query(`SELECT case_id FROM operational_request WHERE id = $1`, [REQUEST]);
    assert.equal(linked.rows[0].case_id, result.view.state.caseId);

    const read = await service.get(principal(), TENANT, result.view.state.caseId);
    assert.deepEqual(read.linkedRequestIds, [REQUEST]);

    const audit = await auditRows(pool);
    assert.deepEqual(audit[0].metadata, { linked_request_id: REQUEST });
  });

  it("refuses to create for a subject with no staff row, and writes no evidence", async () => {
    const result = await service.create(principal({ subject: "user:missing" }), TENANT, request());
    assert.equal(result.ok, false);
    assert.equal(result.error.code, "unknown_actor");

    const cases = await pool.query(`SELECT count(*)::int AS n FROM case_record`);
    assert.equal(cases.rows[0].n, 0);
    assert.equal((await auditRows(pool)).length, 0);
  });

  it("rolls the case back when the request to link does not exist", async () => {
    const result = await service.create(
      principal(),
      TENANT,
      request({ requestId: "22222222-0000-0000-0000-00000000dead" })
    );
    assert.equal(result.ok, false);
    assert.equal(result.error.code, "link_target_not_found");

    const cases = await pool.query(`SELECT count(*)::int AS n FROM case_record`);
    assert.equal(cases.rows[0].n, 0);
    assert.equal((await auditRows(pool)).length, 0);
  });

  // ── Commands, CAS and evidence ──────────────────────────────────────────────

  it("applies a command, increments the version and records the transition", async () => {
    const created = await service.create(principal(), TENANT, request());
    const caseId = created.view.state.caseId;

    const assigned = await service.command(principal(), TENANT, caseId, {
      type: "assign",
      actor: "user:opener",
      assigneeSubject: "user:assignee",
      expectedVersion: 0,
      at: "2026-10-19T10:00:00.000Z"
    });
    assert.equal(assigned.ok, true);
    assert.equal(assigned.view.state.status, "ASSIGNED");
    assert.equal(assigned.view.state.version, 1);

    const audit = await auditRows(pool);
    assert.deepEqual(
      audit.map((row) => row.action),
      ["case.created", "case.assigned"]
    );
    assert.deepEqual(audit[1].before_state, { status: "NEW", assignee_subject: null });
    assert.deepEqual(audit[1].after_state, { status: "ASSIGNED", assignee_subject: "user:assignee" });
  });

  it("lets exactly one of two concurrent writers win; the other gets a version conflict and leaves no evidence", async () => {
    const created = await service.create(principal(), TENANT, request());
    const caseId = created.view.state.caseId;

    const assign = (assigneeSubject) => ({
      type: "assign",
      actor: "user:opener",
      assigneeSubject,
      expectedVersion: 0,
      at: "2026-10-19T10:00:00.000Z"
    });

    const [a, b] = await Promise.all([
      service.command(principal(), TENANT, caseId, assign("user:assignee")),
      service.command(principal(), TENANT, caseId, assign("user:assignee"))
    ]);

    const wins = [a, b].filter((result) => result.ok);
    const losses = [a, b].filter((result) => !result.ok);
    assert.equal(wins.length, 1);
    assert.equal(losses.length, 1);
    assert.equal(losses[0].error.code, "version_conflict");

    // One successful assignment means one assignment event, not two.
    const audit = await auditRows(pool);
    assert.deepEqual(
      audit.map((row) => row.action),
      ["case.created", "case.assigned"]
    );
  });

  it("records resolution, closure and reopen as distinct evidence", async () => {
    const created = await service.create(principal(), TENANT, request({ slaDueAt: "2026-10-20T10:00:00.000Z" }));
    const caseId = created.view.state.caseId;

    const at = "2026-10-19T10:00:00.000Z";
    const progress = await service.command(principal(), TENANT, caseId, {
      type: "transition",
      actor: "user:opener",
      targetStatus: "IN_PROGRESS",
      expectedVersion: 0,
      at
    });
    assert.equal(progress.ok, true);

    const resolved = await service.command(principal(), TENANT, caseId, {
      type: "transition",
      actor: "user:opener",
      targetStatus: "RESOLVED",
      expectedVersion: 1,
      at,
      note: "Reversal raised; customer informed."
    });
    assert.equal(resolved.ok, true);
    assert.equal(resolved.view.state.resolutionNote, "Reversal raised; customer informed.");
    assert.equal(resolved.view.state.resolvedAt, at);

    const closed = await service.command(principal(), TENANT, caseId, {
      type: "transition",
      actor: "user:opener",
      targetStatus: "CLOSED",
      expectedVersion: 2,
      at: "2026-10-20T10:00:00.000Z"
    });
    assert.equal(closed.ok, true);

    const reopened = await service.command(principal(), TENANT, caseId, {
      type: "transition",
      actor: "user:opener",
      targetStatus: "IN_PROGRESS",
      expectedVersion: 3,
      at: "2026-10-21T10:00:00.000Z",
      reason: "Customer disagrees."
    });
    assert.equal(reopened.ok, true);
    assert.equal(reopened.view.state.closedAt, null);

    const audit = await auditRows(pool);
    assert.deepEqual(
      audit.map((row) => row.action),
      ["case.created", "case.status_changed", "case.resolved", "case.closed", "case.reopened"]
    );
    // The original closure remains visible in evidence after the reopen (§241).
    const closedEvent = audit.find((row) => row.action === "case.closed");
    assert.deepEqual(closedEvent.after_state, { status: "CLOSED", assignee_subject: null });
  });

  it("a denial is reported before the state rules and writes no evidence", async () => {
    const created = await service.create(principal(), TENANT, request());
    const caseId = created.view.state.caseId;

    const denied = await service.command(
      principal({ permissions: ["case.view"] }),
      TENANT,
      caseId,
      {
        type: "assign",
        actor: "user:opener",
        assigneeSubject: "user:assignee",
        expectedVersion: 0,
        at: "2026-10-19T10:00:00.000Z"
      }
    );
    assert.equal(denied.ok, false);
    assert.equal(denied.error.code, "missing_permission");

    const audit = await auditRows(pool);
    assert.deepEqual(
      audit.map((row) => row.action),
      ["case.created"]
    );
  });

  it("does not find a case through another tenant", async () => {
    const created = await service.create(principal(), TENANT, request());

    const missed = await service.command(principal(), OTHER_TENANT, created.view.state.caseId, {
      type: "assign",
      actor: "user:opener",
      assigneeSubject: "user:assignee",
      expectedVersion: 0,
      at: "2026-10-19T10:00:00.000Z"
    });
    assert.equal(missed.ok, false);
    assert.equal(missed.error.code, "not_found");

    assert.equal(await service.get(principal({ tenantId: OTHER_TENANT }), OTHER_TENANT, created.view.state.caseId), null);
  });

  // ── The B25 invariant: closure never touches a CBA operation ---------------

  it("closing a case cannot change a CBA operation's UNKNOWN", async () => {
    await seedUnknownOperation(pool);

    const created = await service.create(principal(), TENANT, request({ requestId: REQUEST }));
    const caseId = created.view.state.caseId;

    const resolved = await service.command(principal(), TENANT, caseId, {
      type: "transition",
      actor: "user:opener",
      targetStatus: "RESOLVED",
      expectedVersion: 0,
      at: "2026-10-19T10:00:00.000Z",
      note: "Resolved operationally; CBA outcome still unknown."
    });
    assert.equal(resolved.ok, true);

    const closed = await service.command(principal(), TENANT, caseId, {
      type: "transition",
      actor: "user:opener",
      targetStatus: "CLOSED",
      expectedVersion: 1,
      at: "2026-10-20T10:00:00.000Z"
    });
    assert.equal(closed.ok, true);

    const operation = await pool.query(`SELECT status FROM operation WHERE id = $1`, [OPERATION]);
    const outcome = await pool.query(`SELECT outcome_status FROM operational_request WHERE id = $1`, [REQUEST]);
    assert.equal(operation.rows[0].status, "UNKNOWN");
    assert.equal(outcome.rows[0].outcome_status, "UNKNOWN");
  });

  // ── Idempotency ─────────────────────────────────────────────────────────────

  it("replays a keyed create without a second case or a second event", async () => {
    const key = "idem-create-0001";
    const first = await service.create(
      principal(),
      TENANT,
      request(),
      idem(key, "case.create", "a".repeat(64))
    );
    assert.equal(first.ok, true);
    assert.equal(first.replayed, undefined);

    const second = await service.create(
      principal(),
      TENANT,
      request(),
      idem(key, "case.create", "a".repeat(64))
    );
    assert.equal(second.ok, true);
    assert.equal(second.replayed, true);
    assert.equal(second.view.state.caseId, first.view.state.caseId);

    const cases = await pool.query(`SELECT count(*)::int AS n FROM case_record`);
    assert.equal(cases.rows[0].n, 1);
    assert.deepEqual(
      (await auditRows(pool)).map((row) => row.action),
      ["case.created"]
    );

    const record = await pool.query(
      `SELECT status, expires_at, request_id, response_reference
         FROM idempotency_record WHERE idempotency_key = $1`,
      [key]
    );
    assert.equal(record.rows[0].status, "COMPLETED");
    // No institutional retention window has been agreed (D11/D15), so none is invented.
    assert.equal(record.rows[0].expires_at, null);
    // A case is not an operational request, so the generic reference carries it.
    assert.equal(record.rows[0].request_id, null);
    assert.equal(record.rows[0].response_reference, first.view.state.caseId);
  });

  it("refuses the same key with a different payload", async () => {
    const key = "idem-create-0002";
    const first = await service.create(
      principal(),
      TENANT,
      request(),
      idem(key, "case.create", "a".repeat(64))
    );
    assert.equal(first.ok, true);

    const second = await service.create(
      principal(),
      TENANT,
      request({ summary: "A materially different request" }),
      idem(key, "case.create", "b".repeat(64))
    );
    assert.equal(second.ok, false);
    assert.equal(second.error.code, "idempotency_conflict");

    const cases = await pool.query(`SELECT count(*)::int AS n FROM case_record`);
    assert.equal(cases.rows[0].n, 1);
  });

  it("a failed keyed request leaves no claim, so a corrected retry can succeed", async () => {
    const key = "idem-create-0003";
    const failed = await service.create(
      principal(),
      TENANT,
      request({ requestId: "22222222-0000-0000-0000-00000000dead" }),
      idem(key, "case.create", "a".repeat(64))
    );
    assert.equal(failed.ok, false);
    assert.equal(failed.error.code, "link_target_not_found");

    const records = await pool.query(
      `SELECT count(*)::int AS n FROM idempotency_record WHERE idempotency_key = $1`,
      [key]
    );
    assert.equal(records.rows[0].n, 0);

    const retried = await service.create(
      principal(),
      TENANT,
      request(),
      idem(key, "case.create", "a".repeat(64))
    );
    assert.equal(retried.ok, true);
    assert.equal(retried.replayed, undefined);
  });

  it("applies a keyed command once and replays the resulting case", async () => {
    const created = await service.create(principal(), TENANT, request());
    const caseId = created.view.state.caseId;
    const key = "idem-assign-0001";
    const fingerprint = "c".repeat(64);
    const cmd = {
      type: "assign",
      actor: "user:opener",
      assigneeSubject: "user:assignee",
      expectedVersion: 0,
      at: "2026-10-19T10:00:00.000Z"
    };

    const first = await service.command(
      principal(),
      TENANT,
      caseId,
      cmd,
      idem(key, "case.assign", fingerprint)
    );
    assert.equal(first.ok, true);
    assert.equal(first.view.state.version, 1);

    // The replay must not re-apply: doing so would be a version conflict.
    const second = await service.command(
      principal(),
      TENANT,
      caseId,
      cmd,
      idem(key, "case.assign", fingerprint)
    );
    assert.equal(second.ok, true);
    assert.equal(second.replayed, true);
    assert.equal(second.view.state.version, 1);

    assert.deepEqual(
      (await auditRows(pool)).map((row) => row.action),
      ["case.created", "case.assigned"]
    );
  });

  // ── List ────────────────────────────────────────────────────────────────────

  it("lists within the tenant, filters, and pages by keyset", async () => {
    await service.create(principal(), TENANT, request({ caseType: "CUSTOMER_COMPLAINT" }));
    const second = await service.create(principal(), TENANT, request({ caseType: "FRAUD_INVESTIGATION" }));

    const all = await service.list(principal(), { tenantId: TENANT, limit: 50, cursor: null });
    assert.equal(all.cases.length, 2);

    const onlyFraud = await service.list(principal(), {
      tenantId: TENANT,
      limit: 50,
      cursor: null,
      caseType: "FRAUD_INVESTIGATION"
    });
    assert.deepEqual(
      onlyFraud.cases.map((view) => view.state.caseId),
      [second.view.state.caseId]
    );

    const page = await service.list(principal(), { tenantId: TENANT, limit: 1, cursor: null });
    assert.equal(page.cases.length, 1);
    assert.notEqual(page.nextCursor, null);

    const next = await service.list(principal(), { tenantId: TENANT, limit: 1, cursor: page.nextCursor });
    assert.equal(next.cases.length, 1);
    assert.equal(next.nextCursor, null);
    assert.notEqual(next.cases[0].state.caseId, page.cases[0].state.caseId);

    const other = await service.list(principal({ tenantId: OTHER_TENANT }), { tenantId: OTHER_TENANT, limit: 50, cursor: null });
    assert.deepEqual(other.cases, []);
  });
});

// ── Fixtures ──────────────────────────────────────────────────────────────────

/** The caller-supplied part of a keyed request; the store derives the rest. */
function idem(key, operation, fingerprint) {
  return { key, operation, fingerprint, at: "2026-10-19T10:00:00.000Z" };
}

async function seedRequest(pool, id, status) {
  await pool.query(
    `INSERT INTO operational_request (id, tenant_id, request_type, status, created_by)
     VALUES ($1, $2, 'PHONE_CHANGE', $3, $4)`,
    [id, TENANT, status, staff.opener]
  );
}

async function seedUnknownOperation(pool) {
  await pool.query(
    `INSERT INTO operational_request (id, tenant_id, request_type, status, outcome_status, created_by)
     VALUES ($1, $2, 'PHONE_CHANGE', 'APPROVED', 'UNKNOWN', $3)`,
    [REQUEST, TENANT, staff.opener]
  );
  await pool.query(
    `INSERT INTO operation (id, tenant_id, request_id, operation_type, status)
     VALUES ($1, $2, $3, 'PHONE_CHANGE', 'UNKNOWN')`,
    [OPERATION, TENANT, REQUEST]
  );
}
