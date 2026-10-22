// Durability and exclusivity for the request workflow (ticket B13b).
//
// The state machine is pure and therefore cannot enforce concurrency: two
// `apply()` calls over the same snapshot both succeed (asserted in
// tests/api/request-workflow.test.mjs). These tests prove that the *store* does
// enforce it, against a real PostgreSQL. Requires DATABASE_URL:
//
//     DATABASE_URL=... npm run test:db

import { after, before, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";

import {
  applyDurably,
  createRequestWorkflowRepository,
  UnknownActorError
} from "../../apps/api/src/persistence/request-workflow-store.ts";
import { applyMigrations, createScratchDatabase, dropScratchDatabase, hasDatabase, truncateAll } from "./harness.mjs";

const DB = "tovaryn_store_test";
const TENANT = "11111111-1111-1111-1111-111111111111";
const OTHER_TENANT = "99999999-9999-9999-9999-999999999999";
const BRANCH = "branch_1";
const MAKER_SUBJECT = "user:maker";
const CHECKER_SUBJECT = "user:checker";
const CHECKER2_SUBJECT = "user:checker2";
const REQ = "aaaaaaaa-1111-0000-0000-000000000001";
const REQ_BRANCHED = "aaaaaaaa-1111-0000-0000-000000000002";
const SLA_DUE = "2026-10-19T09:00:00.000Z";

const staff = {
  maker: "22222222-0000-0000-0000-000000000001",
  checker: "22222222-0000-0000-0000-000000000002",
  checker2: "22222222-0000-0000-0000-000000000004",
  otherTenant: "22222222-0000-0000-0000-000000000003"
};

function principal(overrides = {}) {
  return {
    subject: CHECKER_SUBJECT,
    tenantId: TENANT,
    branchIds: [],
    roles: [],
    permissions: ["workflow.approve", "request.assign"],
    expiresAt: 9_999_999_999,
    kind: "staff",
    ...overrides
  };
}

const approve = (overrides = {}) => ({
  type: "approve",
  actor: CHECKER_SUBJECT,
  expectedVersion: 0,
  at: "2026-10-18T10:00:00.000Z",
  decisionNote: "Verified with the customer.",
  ...overrides
});

const reject = (overrides = {}) => ({
  type: "reject",
  actor: CHECKER_SUBJECT,
  expectedVersion: 0,
  at: "2026-10-18T10:00:00.000Z",
  decisionNote: "The evidence does not match the request.",
  ...overrides
});

const assign = (overrides = {}) => ({
  type: "assign",
  actor: CHECKER_SUBJECT,
  assigneeSubject: CHECKER2_SUBJECT,
  expectedVersion: 0,
  at: "2026-10-18T10:00:00.000Z",
  ...overrides
});

async function auditRows(pool) {
  const { rows } = await pool.query(
    `SELECT action, actor_id, resource_type, resource_id, correlation_id,
            before_state, after_state, reason, source_module
       FROM audit_event
      ORDER BY occurred_at, id`
  );
  return rows;
}

async function outboxRows(pool) {
  const { rows } = await pool.query(
    `SELECT event_type, aggregate_type, aggregate_id, correlation_id, producer,
            event_version, payload
       FROM outbox_event
      ORDER BY occurred_at, id`
  );
  return rows;
}

describe("request workflow store (PostgreSQL)", { skip: !hasDatabase }, () => {
  let pool;
  let repository;

  before(async () => {
    pool = await createScratchDatabase(DB);
    await applyMigrations(pool);
    repository = createRequestWorkflowRepository(pool);
  });

  after(async () => {
    if (pool) await pool.end();
    await dropScratchDatabase(DB);
  });

  beforeEach(async () => {
    // Fresh synthetic fixtures per test; never real data.
    await truncateAll(
      pool,
      `audit_event, outbox_event, operational_request, operation, workflow_approval, workflow_task,
       workflow_instance, case_record, staff_user, tenant`
    );
    await pool.query(
      `INSERT INTO tenant (id, code, display_name) VALUES ($1, 'T1', 'Test Bank'), ($2, 'T2', 'Other Bank')`,
      [TENANT, OTHER_TENANT]
    );
    await pool.query(
      `INSERT INTO staff_user (id, tenant_id, external_subject, display_name) VALUES
         ($1, $2, $5, 'Maker'),
         ($3, $2, $6, 'Checker'),
         ($8, $2, $9, 'Second checker'),
         ($4, $7, 'user:maker', 'Other-tenant maker')`,
      [
        staff.maker,
        TENANT,
        staff.checker,
        staff.otherTenant,
        MAKER_SUBJECT,
        CHECKER_SUBJECT,
        OTHER_TENANT,
        staff.checker2,
        CHECKER2_SUBJECT
      ]
    );
    await pool.query(
      `INSERT INTO operational_request
         (id, tenant_id, request_type, status, created_by, branch_reference, sla_due_at)
       VALUES ($1, $2, 'PHONE_CHANGE', 'PENDING_APPROVAL', $3, NULL, $5),
              ($4, $2, 'PHONE_CHANGE', 'PENDING_APPROVAL', $3, $6, $5)`,
      [REQ, TENANT, staff.maker, REQ_BRANCHED, SLA_DUE, BRANCH]
    );
  });

  // ── load ──────────────────────────────────────────────────────────────────

  it("loads a request and resolves the maker from their identity subject", async () => {
    const state = await repository.load(TENANT, REQ);
    assert.equal(state.status, "PENDING_APPROVAL");
    assert.equal(state.version, 0);
    assert.equal(state.makerSubject, MAKER_SUBJECT);
    assert.equal(state.decidedBy, null);
    assert.equal(state.outcomeStatus, "NOT_ATTEMPTED");
    assert.equal(state.slaDueAt, SLA_DUE);
    assert.equal(state.branchId, null);
  });

  it("does not load a request belonging to another tenant", async () => {
    assert.equal(await repository.load(OTHER_TENANT, REQ), null);
  });

  it("returns null for a request that does not exist", async () => {
    assert.equal(await repository.load(TENANT, "aaaaaaaa-ffff-0000-0000-00000000dead"), null);
  });

  // ── the happy path, persisted ─────────────────────────────────────────────

  it("approves a request, persists it, and bumps the version", async () => {
    const result = await applyDurably(repository, principal(), TENANT, REQ, approve());
    assert.equal(result.ok, true);
    assert.equal(result.state.status, "APPROVED");
    assert.equal(result.state.version, 1);

    const { rows } = await pool.query(
      `SELECT r.status, r.version, r.outcome_status, d.external_subject AS decided_by
         FROM operational_request r
         LEFT JOIN staff_user d ON d.id = r.decided_by
        WHERE r.id = $1`,
      [REQ]
    );
    assert.deepEqual(rows[0], {
      status: "APPROVED",
      version: 1,
      outcome_status: "NOT_ATTEMPTED",
      decided_by: CHECKER_SUBJECT
    });

    const audits = await auditRows(pool);
    assert.equal(audits.length, 1);
    assert.equal(audits[0].action, "request.approved");
    assert.equal(audits[0].actor_id, CHECKER_SUBJECT);
    assert.equal(audits[0].resource_type, "OPERATIONAL_REQUEST");
    assert.equal(audits[0].resource_id, REQ);
    assert.equal(audits[0].correlation_id, REQ);
    assert.equal(audits[0].source_module, "tovaryn-api");
    assert.deepEqual(audits[0].before_state, {
      status: "PENDING_APPROVAL",
      version: 0,
      assignee_subject: null,
      outcome_status: "NOT_ATTEMPTED"
    });
    assert.deepEqual(audits[0].after_state, {
      status: "APPROVED",
      version: 1,
      assignee_subject: null,
      outcome_status: "NOT_ATTEMPTED"
    });
    assert.equal(audits[0].reason, "Verified with the customer.");

    const events = await outboxRows(pool);
    assert.equal(events.length, 1);
    assert.equal(events[0].event_type, "workflow.instance.approved");
    assert.equal(events[0].aggregate_type, "OPERATIONAL_REQUEST");
    assert.equal(events[0].aggregate_id, REQ);
    assert.equal(events[0].correlation_id, REQ);
    assert.equal(events[0].producer, "tovaryn-api");
    assert.equal(events[0].event_version, "1.0");
    assert.deepEqual(events[0].payload, {
      request_id: REQ,
      status: "APPROVED",
      version: 1,
      outcome_status: "NOT_ATTEMPTED"
    });
    assert.equal(JSON.stringify(events[0].payload).includes("Verified with the customer."), false);
  });

  it("persists a withdrawal as CANCELLED", async () => {
    const result = await applyDurably(repository, principal({ subject: MAKER_SUBJECT, permissions: [] }), TENANT, REQ, {
      type: "withdraw",
      actor: MAKER_SUBJECT,
      expectedVersion: 0,
      at: "2026-10-18T10:00:00.000Z",
      reason: "Wrong customer."
    });
    assert.equal(result.ok, true);
    assert.equal(result.state.status, "CANCELLED");

    const { rows } = await pool.query(
      `SELECT status, decision_note, version FROM operational_request WHERE id = $1`,
      [REQ]
    );
    assert.deepEqual(rows[0], { status: "CANCELLED", decision_note: "Wrong customer.", version: 1 });

    const audits = await auditRows(pool);
    assert.equal(audits.length, 1);
    assert.equal(audits[0].action, "request.withdrawn");
    assert.equal(audits[0].actor_id, MAKER_SUBJECT);
    assert.equal(audits[0].reason, "Wrong customer.");
    assert.equal(audits[0].after_state.status, "CANCELLED");

    const events = await outboxRows(pool);
    assert.equal(events.length, 1);
    assert.equal(events[0].event_type, "workflow.instance.withdrawn");
    assert.deepEqual(events[0].payload, {
      request_id: REQ,
      status: "CANCELLED",
      version: 1,
      outcome_status: "NOT_ATTEMPTED"
    });
  });

  it("records a rejection separately from an execution failure", async () => {
    const result = await applyDurably(repository, principal(), TENANT, REQ, reject());
    assert.equal(result.ok, true);
    assert.equal(result.state.status, "REJECTED");
    assert.equal(result.state.outcomeStatus, "NOT_ATTEMPTED");

    const audits = await auditRows(pool);
    assert.equal(audits.length, 1);
    assert.equal(audits[0].action, "request.rejected");
    assert.equal(audits[0].after_state.status, "REJECTED");
    assert.equal(audits[0].after_state.outcome_status, "NOT_ATTEMPTED");

    const events = await outboxRows(pool);
    assert.equal(events.length, 1);
    assert.equal(events[0].event_type, "workflow.instance.rejected");
    assert.deepEqual(events[0].payload, {
      request_id: REQ,
      status: "REJECTED",
      version: 1,
      outcome_status: "NOT_ATTEMPTED"
    });
  });

  it("records an assignment without changing the workflow status", async () => {
    const result = await applyDurably(repository, principal(), TENANT, REQ, assign());
    assert.equal(result.ok, true);
    assert.equal(result.state.status, "PENDING_APPROVAL");
    assert.equal(result.state.assigneeSubject, CHECKER2_SUBJECT);
    assert.equal(result.state.version, 1);

    const audits = await auditRows(pool);
    assert.equal(audits.length, 1);
    assert.equal(audits[0].action, "request.assigned");
    assert.equal(audits[0].actor_id, CHECKER_SUBJECT);
    assert.equal(audits[0].before_state.assignee_subject, null);
    assert.equal(audits[0].after_state.assignee_subject, CHECKER2_SUBJECT);
    assert.equal(audits[0].reason, null);

    const events = await outboxRows(pool);
    assert.equal(events.length, 1);
    assert.equal(events[0].event_type, "workflow.instance.assigned");
    assert.deepEqual(events[0].payload, {
      request_id: REQ,
      status: "PENDING_APPROVAL",
      version: 1,
      outcome_status: "NOT_ATTEMPTED"
    });
  });

  it("uses a supplied correlation id in both evidence rows", async () => {
    const result = await applyDurably(
      repository,
      principal(),
      TENANT,
      REQ,
      approve({ correlationId: "corr-b13c-1" })
    );
    assert.equal(result.ok, true);

    const audits = await auditRows(pool);
    assert.equal(audits.length, 1);
    assert.equal(audits[0].correlation_id, "corr-b13c-1");

    const events = await outboxRows(pool);
    assert.equal(events.length, 1);
    assert.equal(events[0].correlation_id, "corr-b13c-1");
  });

  it("rolls back the state change when evidence cannot be written", async () => {
    const state = await repository.load(TENANT, REQ);
    await assert.rejects(
      repository.commit(
        {
          ...state,
          status: "APPROVED",
          version: 1,
          decidedAt: "2026-10-18T10:00:00.000Z",
          decidedBy: CHECKER_SUBJECT,
          decisionNote: "Verified with the customer.",
          updatedAt: "2026-10-18T10:00:00.000Z"
        },
        0,
        // Deliberate invalid action: forces audit validation to fail after the
        // UPDATE, proving the transaction does not persist a decision without
        // its evidence.
        { action: "not_a_command", actorSubject: CHECKER_SUBJECT }
      ),
      /action/
    );

    const { rows } = await pool.query(`SELECT status, version FROM operational_request WHERE id = $1`, [REQ]);
    assert.deepEqual(rows[0], { status: "PENDING_APPROVAL", version: 0 });
    assert.equal((await auditRows(pool)).length, 0);
    assert.equal((await outboxRows(pool)).length, 0);
  });

  // ── optimistic locking: the reason this module exists ─────────────────────

  it("rejects a second eligible checker who acted on a stale version, and changes nothing", async () => {
    const first = await applyDurably(repository, principal(), TENANT, REQ, approve());
    assert.equal(first.ok, true);

    // A different, fully eligible checker who still believes the request is at
    // version 0 must not be able to overwrite the decision already recorded.
    const second = await applyDurably(
      repository,
      principal({ subject: CHECKER2_SUBJECT }),
      TENANT,
      REQ,
      approve({ actor: CHECKER2_SUBJECT, expectedVersion: 0, decisionNote: "I disagree." })
    );
    assert.equal(second.ok, false);
    assert.equal(second.error.code, "version_conflict");

    const { rows } = await pool.query(
      `SELECT r.status, r.version, d.external_subject AS decided_by, r.decision_note
         FROM operational_request r
         LEFT JOIN staff_user d ON d.id = r.decided_by
        WHERE r.id = $1`,
      [REQ]
    );
    assert.deepEqual(rows[0], {
      status: "APPROVED",
      version: 1,
      decided_by: CHECKER_SUBJECT,
      decision_note: "Verified with the customer."
    });
    assert.equal((await auditRows(pool)).length, 1);
    assert.equal((await outboxRows(pool)).length, 1);
  });

  it("reports version_conflict for a stale expectedVersion", async () => {
    await applyDurably(repository, principal(), TENANT, REQ, approve());
    const stale = await applyDurably(repository, principal({ subject: CHECKER2_SUBJECT }), TENANT, REQ,
      approve({ actor: CHECKER2_SUBJECT, expectedVersion: 0 }));
    assert.equal(stale.ok, false);
    assert.equal(stale.error.code, "version_conflict");
  });

  it("lets exactly one of two concurrent approvals win", async () => {
    // Both callers load version 0 and pass the rules; the compare-and-swap
    // decides. This is the property the pure state machine cannot provide.
    const [a, b] = await Promise.all([
      applyDurably(repository, principal(), TENANT, REQ, approve()),
      applyDurably(repository, principal(), TENANT, REQ, approve())
    ]);

    const outcomes = [a, b];
    assert.equal(outcomes.filter((r) => r.ok).length, 1, "exactly one approval must win");
    const loser = outcomes.find((r) => !r.ok);
    assert.equal(loser.error.code, "version_conflict");

    const { rows } = await pool.query(
      `SELECT status, version, (SELECT count(*)::int FROM operational_request WHERE status = 'APPROVED') AS approved
         FROM operational_request WHERE id = $1`,
      [REQ]
    );
    assert.deepEqual(rows[0], { status: "APPROVED", version: 1, approved: 1 });
    assert.equal((await auditRows(pool)).length, 1);
    assert.equal((await outboxRows(pool)).length, 1);
  });

  it("commit() itself refuses a write against a stale version", async () => {
    const state = await repository.load(TENANT, REQ);
    const next = { ...state, status: "APPROVED", version: 1, decidedBy: CHECKER_SUBJECT };
    // Wrong expected version: someone else already moved it.
    const result = await repository.commit({ ...next, version: 1 }, 5, {
      action: "approve",
      actorSubject: CHECKER_SUBJECT
    });
    assert.deepEqual(result, { ok: false, reason: "version_conflict" });
    assert.equal((await auditRows(pool)).length, 0);
    assert.equal((await outboxRows(pool)).length, 0);
  });

  // ── authorization re-checked against the durable state ────────────────────

  it("refuses self-approval and leaves the row untouched", async () => {
    const result = await applyDurably(
      repository,
      principal({ subject: MAKER_SUBJECT }),
      TENANT,
      REQ,
      approve({ actor: MAKER_SUBJECT })
    );
    assert.equal(result.ok, false);
    assert.equal(result.error.code, "self_approval_forbidden");
    const { rows } = await pool.query(`SELECT status, version FROM operational_request WHERE id = $1`, [REQ]);
    assert.deepEqual(rows[0], { status: "PENDING_APPROVAL", version: 0 });
    assert.equal((await auditRows(pool)).length, 0);
    assert.equal((await outboxRows(pool)).length, 0);
  });

  it("refuses a caller from another tenant", async () => {
    const result = await applyDurably(
      repository,
      principal({ tenantId: OTHER_TENANT, subject: MAKER_SUBJECT }),
      TENANT,
      REQ,
      approve({ actor: MAKER_SUBJECT })
    );
    assert.equal(result.ok, false);
    assert.equal(result.error.code, "tenant_mismatch");
  });

  it("refuses a caller whose branch scope excludes the request", async () => {
    const result = await applyDurably(
      repository,
      principal({ branchIds: ["branch_other"] }),
      TENANT,
      REQ_BRANCHED,
      approve()
    );
    assert.equal(result.ok, false);
    assert.equal(result.error.code, "out_of_scope_branch");
  });

  it("allows a caller whose branch scope includes the request", async () => {
    const result = await applyDurably(
      repository,
      principal({ branchIds: [BRANCH] }),
      TENANT,
      REQ_BRANCHED,
      approve()
    );
    assert.equal(result.ok, true);
    assert.equal(result.state.status, "APPROVED");
  });

  it("refuses a caller without the approve capability", async () => {
    const result = await applyDurably(repository, principal({ permissions: [] }), TENANT, REQ, approve());
    assert.equal(result.ok, false);
    assert.equal(result.error.code, "missing_permission");
  });

  // ── failure surfaces ──────────────────────────────────────────────────────

  it("reports not_found instead of inventing a request", async () => {
    const result = await applyDurably(repository, principal(), TENANT, "aaaaaaaa-ffff-0000-0000-00000000dead", approve());
    assert.equal(result.ok, false);
    assert.equal(result.error.code, "not_found");
  });

  it("refuses to persist a decision whose actor has no staff record", async () => {
    // A valid token for a subject that was never provisioned. Silently writing
    // decided_by = NULL would destroy the audit trail of who decided.
    const unprovisioned = principal({ subject: "user:ghost" });
    const result = await applyDurably(
      repository,
      unprovisioned,
      TENANT,
      REQ,
      approve({ actor: "user:ghost" })
    );
    assert.equal(result.ok, false);
    assert.equal(result.error.code, "unknown_actor");

    const { rows } = await pool.query(`SELECT status, version FROM operational_request WHERE id = $1`, [REQ]);
    assert.deepEqual(rows[0], { status: "PENDING_APPROVAL", version: 0 });
    assert.equal((await auditRows(pool)).length, 0);
    assert.equal((await outboxRows(pool)).length, 0);
  });

  it("exposes UnknownActorError for direct commit callers", async () => {
    const state = await repository.load(TENANT, REQ);
    await assert.rejects(
      repository.commit({ ...state, status: "APPROVED", decidedBy: "user:ghost" }, 0, {
        action: "approve",
        actorSubject: "user:ghost"
      }),
      (error) => {
        assert.ok(error instanceof UnknownActorError);
        assert.equal(error.workflowError.code, "unknown_actor");
        return true;
      }
    );
    assert.equal((await auditRows(pool)).length, 0);
    assert.equal((await outboxRows(pool)).length, 0);
  });

  it("keeps the schema vocabulary as a backstop behind the domain rules", async () => {
    await assert.rejects(
      pool.query(`UPDATE operational_request SET status = 'APPROVED_PENDING' WHERE id = $1`, [REQ]),
      /operational_request_status_check/
    );
  });
});
