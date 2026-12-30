// Durable, idempotent maker withdrawal (ticket B04a.2).
//
// Requires DATABASE_URL and a disposable PostgreSQL:
//
//     DATABASE_URL=... npm run test:db
//
// These tests prove the property the route cannot prove on its own: the state
// change, audit event, outbox event and idempotency record are one transaction.
// They also exercise the failure and concurrency paths, because a withdrawal is
// a decision record even though it moves no money.

import { after, before, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";

import { requestFingerprint } from "../../apps/api/src/domain/idempotency.ts";
import { createRequestReasonStore } from "../../apps/api/src/persistence/request-reason-store.ts";
import { createRequestCommandService } from "../../apps/api/src/persistence/request-command-service.ts";
import {
  applyMigrations,
  createScratchDatabase,
  dropScratchDatabase,
  hasDatabase,
  truncateAll
} from "./harness.mjs";

const DB = "tovaryn_command_test";
const TENANT = "11111111-1111-1111-1111-111111111111";
const MAKER_SUBJECT = "user:maker";
const CHECKER_SUBJECT = "user:checker";

const REQ = "cccccccc-1111-0000-0000-000000000001";
const REQ_RETRY = "cccccccc-1111-0000-0000-000000000002";
const REQ_STALE = "cccccccc-1111-0000-0000-000000000003";
const REQ_TERMINAL = "cccccccc-1111-0000-0000-000000000004";
const REQ_CONCURRENT = "cccccccc-1111-0000-0000-000000000005";
const REQ_UNPROVISIONED = "cccccccc-1111-0000-0000-000000000006";

const T1 = "2026-10-19T10:00:00.000Z";
const T2 = "2026-10-19T10:05:00.000Z";
const T3 = "2026-10-19T10:06:00.000Z";
const KEY = "withdraw-key-0001";

const staff = {
  maker: "22222222-0000-0000-0000-000000000001",
  checker: "22222222-0000-0000-0000-000000000002"
};

function principal(overrides = {}) {
  return {
    subject: MAKER_SUBJECT,
    clientId: "tovaryn-web",
    tenantId: TENANT,
    branchIds: [],
    roles: [],
    // Withdrawal has no static permission by contract.
    permissions: [],
    expiresAt: 9_999_999_999,
    kind: "staff",
    ...overrides
  };
}

function idem(
  key,
  requestId = REQ,
  expectedVersion = 0,
  reason = null,
  at = T2
) {
  return {
    key,
    operation: "request.withdraw",
    fingerprint: requestFingerprint({
      tenant_id: TENANT,
      request_id: requestId,
      expected_version: expectedVersion,
      reason
    }),
    at
  };
}

function idemAssign(
  key,
  requestId = REQ,
  expectedVersion = 0,
  assigneeSubject = CHECKER_SUBJECT,
  at = T2
) {
  return {
    key,
    operation: "request.assign",
    fingerprint: requestFingerprint({
      tenant_id: TENANT,
      request_id: requestId,
      expected_version: expectedVersion,
      assignee_subject: assigneeSubject
    }),
    at
  };
}

function idemReject(
  key,
  requestId = REQ,
  expectedVersion = 0,
  decisionNote = "Does not meet policy",
  at = T2
) {
  return {
    key,
    operation: "request.reject",
    fingerprint: requestFingerprint({
      tenant_id: TENANT,
      request_id: requestId,
      expected_version: expectedVersion,
      decision_note: decisionNote
    }),
    at
  };
}

function idemCreate(
  key,
  customerId = "cust-1",
  newPhone = "+2348000000000",
  reasonCode = "LOST_PHONE",
  evidenceReference = "EVID-001",
  at = T2
) {
  return {
    key,
    operation: "request.create",
    fingerprint: requestFingerprint({
      tenant_id: TENANT,
      customer_id: customerId,
      new_phone: newPhone,
      reason_code: reasonCode,
      evidence_reference: evidenceReference
    }),
    at
  };
}

async function requestRow(pool, id) {
  const { rows } = await pool.query(
    `SELECT status, version, decided_by, decision_note, outcome_status, command_payload
       FROM operational_request WHERE id = $1`,
    [id]
  );
  return rows[0];
}

async function insertRequest(
  pool,
  {
    id,
    status = "PENDING_APPROVAL",
    version = 0,
    makerSubject = MAKER_SUBJECT,
    createdAt = T1,
    decisionNote = null
  }
) {
  const makerId = makerSubject === CHECKER_SUBJECT ? staff.checker : staff.maker;
  const terminal = status !== "PENDING_APPROVAL";

  await pool.query(
    `INSERT INTO operational_request
       (id, tenant_id, request_type, status, outcome_status, version, created_by,
        created_at, updated_at, sla_due_at, decided_at, decided_by, decision_note)
     VALUES ($1, $2, 'PHONE_CHANGE', $3, 'NOT_ATTEMPTED', $4, $5, $6, $6, $7, $8, $9, $10)`,
    [
      id,
      TENANT,
      status,
      version,
      makerId,
      createdAt,
      new Date(Date.parse(createdAt) + 24 * 60 * 60 * 1000).toISOString(),
      terminal ? createdAt : null,
      terminal ? makerId : null,
      decisionNote
    ]
  );
}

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

async function idempotencyRows(pool) {
  const { rows } = await pool.query(
    `SELECT operation, scope, status, request_id, response_reference, expires_at
       FROM idempotency_record
      ORDER BY created_at, id`
  );
  return rows;
}

describe("request command service (PostgreSQL)", { skip: !hasDatabase }, () => {
  let pool;
  let service;

  before(async () => {
    pool = await createScratchDatabase(DB);
    await applyMigrations(pool);
    service = createRequestCommandService(pool);
  });

  after(async () => {
    if (pool) await pool.end();
    await dropScratchDatabase(DB);
  });

  beforeEach(async () => {
    await truncateAll(
      pool,
      `request_reason, idempotency_record, processed_event, audit_event, outbox_event, operational_request, operation,
       workflow_approval, workflow_task, workflow_instance, case_record, staff_user, tenant`
    );
    await pool.query(
      `INSERT INTO tenant (id, code, display_name) VALUES ($1, 'T1', 'Test Bank')`,
      [TENANT]
    );
    await pool.query(
      `INSERT INTO staff_user (id, tenant_id, external_subject, display_name) VALUES
         ($1, $3, $4, 'Maker'),
         ($2, $3, $5, 'Checker')`,
      [staff.maker, staff.checker, TENANT, MAKER_SUBJECT, CHECKER_SUBJECT]
    );
  });

  it("accepts only the institution's active reasons once it keeps a list", async () => {
    const OTHER = "99999999-9999-9999-9999-999999999999";
    const create = (reasonCode, key, requestType = "PHONE_CHANGE") => service.create(
      principal({ subject: MAKER_SUBJECT, permissions: ["request.create"] }), TENANT,
      { customerId: "1001", newPhone: "+10000001234", reasonCode, evidenceReference: "EV-1", requestType },
      { key, operation: "phone_change.create", fingerprint: key, at: new Date().toISOString() }
    );
    await pool.query("INSERT INTO tenant (id, code, display_name) VALUES ($1, 'T2', 'Other Bank')", [OTHER]);
    await pool.query("INSERT INTO request_reason (tenant_id, request_type, code, label) VALUES ($1, 'PHONE_CHANGE', 'their_reason', 'Theirs')", [OTHER]);
    assert.equal((await create("anything typed", "reason-key-1")).ok, true, "another institution's list changes nothing here");

    await pool.query(
      `INSERT INTO request_reason (tenant_id, request_type, code, label, position, status) VALUES
         ($1, 'PHONE_CHANGE', 'lost_phone', 'Lost phone', 2, 'ACTIVE'),
         ($1, 'PHONE_CHANGE', 'customer_request', 'Customer asked', 1, 'ACTIVE'),
         ($1, 'PHONE_CHANGE', 'old_reason', 'Old', 3, 'RETIRED')`,
      [TENANT]
    );
    for (const [i, code] of ["anything typed", "old_reason", "their_reason"].entries()) {
      const refused = await create(code, `reason-key-2${i}`);
      assert.equal(refused.error?.error?.code, "unknown_reason", code);
    }
    assert.equal((await create("lost_phone", "reason-key-3")).ok, true);
    // A refusal leaves nothing behind, and a replay is not judged by a later list.
    assert.equal((await pool.query("SELECT count(*)::int AS n FROM operational_request")).rows[0].n, 2);
    assert.equal((await create("anything typed", "reason-key-1")).replayed, true);

    const list = await createRequestReasonStore(pool).list(TENANT, "PHONE_CHANGE");
    assert.deepEqual(list.map((r) => [r.code, r.active]), [["customer_request", true], ["lost_phone", true], ["old_reason", false]]);
    assert.deepEqual(await createRequestReasonStore(pool).list(TENANT, "ONBOARDING_CLIENT"), []);
  });

  it("withdraws, persists CANCELLED and writes state, audit, outbox and key together", async () => {
    await insertRequest(pool, { id: REQ });

    const result = await service.withdraw(
      principal(),
      TENANT,
      REQ,
      { requestType: "PHONE_CHANGE", expectedVersion: 0, reason: "changed my mind", correlationId: "corr_withdraw-1" },
      idem(KEY, REQ, 0, "changed my mind")
    );

    assert.equal(result.ok, true);
    assert.equal(result.replayed, false);
    assert.equal(result.state.status, "CANCELLED");
    assert.equal(result.state.version, 1);
    assert.equal(result.state.decidedBy, MAKER_SUBJECT);
    assert.equal(result.state.decisionNote, "changed my mind");
    assert.equal(result.state.outcomeStatus, "NOT_ATTEMPTED");

    const { rows: requestRows } = await pool.query(
      `SELECT r.status, r.version, r.outcome_status, r.decision_note,
              d.external_subject AS decided_by
         FROM operational_request r
         LEFT JOIN staff_user d ON d.id = r.decided_by
        WHERE r.id = $1`,
      [REQ]
    );
    assert.deepEqual(requestRows[0], {
      status: "CANCELLED",
      version: 1,
      outcome_status: "NOT_ATTEMPTED",
      decision_note: "changed my mind",
      decided_by: MAKER_SUBJECT
    });

    const audits = await auditRows(pool);
    assert.equal(audits.length, 1);
    assert.equal(audits[0].action, "request.withdrawn");
    assert.equal(audits[0].actor_id, MAKER_SUBJECT);
    assert.equal(audits[0].resource_type, "OPERATIONAL_REQUEST");
    assert.equal(audits[0].resource_id, REQ);
    assert.equal(audits[0].correlation_id, "corr_withdraw-1");
    assert.equal(audits[0].reason, "changed my mind");
    assert.equal(audits[0].source_module, "tovaryn-api");
    assert.deepEqual(audits[0].before_state, {
      status: "PENDING_APPROVAL",
      version: 0,
      assignee_subject: null,
      outcome_status: "NOT_ATTEMPTED"
    });
    assert.deepEqual(audits[0].after_state, {
      status: "CANCELLED",
      version: 1,
      assignee_subject: null,
      outcome_status: "NOT_ATTEMPTED"
    });

    const events = await outboxRows(pool);
    assert.equal(events.length, 1);
    assert.equal(events[0].event_type, "workflow.instance.withdrawn");
    assert.equal(events[0].aggregate_type, "OPERATIONAL_REQUEST");
    assert.equal(events[0].aggregate_id, REQ);
    assert.equal(events[0].correlation_id, "corr_withdraw-1");
    assert.equal(events[0].producer, "tovaryn-api");
    assert.equal(events[0].event_version, "1.0");
    assert.deepEqual(events[0].payload, {
      request_id: REQ,
      status: "CANCELLED",
      version: 1,
      outcome_status: "NOT_ATTEMPTED"
    });
    assert.equal(JSON.stringify(events[0].payload).includes("changed my mind"), false);

    const keys = await idempotencyRows(pool);
    assert.equal(keys.length, 1);
    assert.equal(keys[0].operation, "request.withdraw");
    assert.equal(keys[0].scope, "tovaryn-web");
    assert.equal(keys[0].status, "COMPLETED");
    assert.equal(keys[0].request_id, REQ);
    assert.equal(keys[0].response_reference, REQ);
    assert.equal(keys[0].expires_at, null);

    const { rows: operations } = await pool.query(`SELECT id FROM operation`);
    assert.equal(operations.length, 0);
  });

  it("replays the same key and payload without a second effect", async () => {
    await insertRequest(pool, { id: REQ });

    const first = await service.withdraw(
      principal(),
      TENANT,
      REQ,
      { requestType: "PHONE_CHANGE", expectedVersion: 0, reason: null, correlationId: "corr_withdraw-1" },
      idem(KEY, REQ, 0, null)
    );
    assert.equal(first.ok, true);
    assert.equal(first.replayed, false);

    const replay = await service.withdraw(
      principal(),
      TENANT,
      REQ,
      { requestType: "PHONE_CHANGE", expectedVersion: 0, reason: null, correlationId: "corr_withdraw-2" },
      idem(KEY, REQ, 0, null, T3)
    );

    assert.equal(replay.ok, true);
    assert.equal(replay.replayed, true);
    assert.equal(replay.state.status, "CANCELLED");
    assert.equal(replay.state.version, 1);

    assert.equal((await auditRows(pool)).length, 1);
    assert.equal((await outboxRows(pool)).length, 1);
    assert.equal((await idempotencyRows(pool)).length, 1);
  });

  it("rejects the same key with a different payload and changes nothing", async () => {
    await insertRequest(pool, { id: REQ });

    await service.withdraw(
      principal(),
      TENANT,
      REQ,
      { requestType: "PHONE_CHANGE", expectedVersion: 0, reason: "first reason", correlationId: null },
      idem(KEY, REQ, 0, "first reason")
    );

    const conflict = await service.withdraw(
      principal(),
      TENANT,
      REQ,
      { requestType: "PHONE_CHANGE", expectedVersion: 0, reason: "different reason", correlationId: null },
      idem(KEY, REQ, 0, "different reason")
    );

    assert.deepEqual(conflict, {
      ok: false,
      error: { kind: "idempotency", outcome: "conflict" }
    });

    assert.equal((await auditRows(pool)).length, 1);
    assert.equal((await outboxRows(pool)).length, 1);
    assert.equal((await idempotencyRows(pool)).length, 1);

    const { rows } = await pool.query(`SELECT status, version FROM operational_request WHERE id = $1`, [REQ]);
    assert.deepEqual(rows[0], { status: "CANCELLED", version: 1 });
  });

  it("rolls back a failed attempt, leaving the key free for a corrected retry", async () => {
    await insertRequest(pool, { id: REQ_RETRY });

    const failed = await service.withdraw(
      principal(),
      TENANT,
      REQ_RETRY,
      { requestType: "PHONE_CHANGE", expectedVersion: 99, reason: null, correlationId: null },
      idem(KEY, REQ_RETRY, 99, null)
    );

    assert.equal(failed.ok, false);
    assert.equal(failed.error.kind, "workflow");
    assert.equal(failed.error.error.code, "version_conflict");
    assert.equal((await idempotencyRows(pool)).length, 0);
    assert.equal((await auditRows(pool)).length, 0);
    assert.equal((await outboxRows(pool)).length, 0);

    const retry = await service.withdraw(
      principal(),
      TENANT,
      REQ_RETRY,
      { requestType: "PHONE_CHANGE", expectedVersion: 0, reason: null, correlationId: null },
      idem(KEY, REQ_RETRY, 0, null, T3)
    );

    assert.equal(retry.ok, true);
    assert.equal(retry.replayed, false);
    assert.equal((await idempotencyRows(pool)).length, 1);
    assert.equal((await auditRows(pool)).length, 1);
  });

  it("refuses a non-maker and leaves no idempotency record", async () => {
    await insertRequest(pool, { id: REQ });

    const result = await service.withdraw(
      principal({ subject: CHECKER_SUBJECT }),
      TENANT,
      REQ,
      { requestType: "PHONE_CHANGE", expectedVersion: 0, reason: null, correlationId: null },
      idem(KEY, REQ, 0, null)
    );

    assert.equal(result.ok, false);
    assert.equal(result.error.kind, "workflow");
    assert.equal(result.error.error.code, "not_the_maker");
    assert.equal((await idempotencyRows(pool)).length, 0);
    assert.equal((await auditRows(pool)).length, 0);

    const { rows } = await pool.query(`SELECT status, version FROM operational_request WHERE id = $1`, [REQ]);
    assert.deepEqual(rows[0], { status: "PENDING_APPROVAL", version: 0 });
  });

  it("refuses an unprovisioned subject before any evidence", async () => {
    await insertRequest(pool, { id: REQ_UNPROVISIONED });

    // The maker is provisioned by construction (the load joins staff_user), so a
    // subject with no staff row cannot also be the maker. It is denied by the
    // maker rule before the store's unknown-actor guard is reachable.
    const result = await service.withdraw(
      principal({ subject: "user:ghost" }),
      TENANT,
      REQ_UNPROVISIONED,
      { requestType: "PHONE_CHANGE", expectedVersion: 0, reason: null, correlationId: null },
      idem(KEY, REQ_UNPROVISIONED, 0, null)
    );

    assert.equal(result.ok, false);
    assert.equal(result.error.kind, "workflow");
    assert.equal(result.error.error.code, "not_the_maker");
    assert.equal((await idempotencyRows(pool)).length, 0);
    assert.equal((await auditRows(pool)).length, 0);
    assert.equal((await outboxRows(pool)).length, 0);
  });

  it("refuses a stale version without evidence", async () => {
    await insertRequest(pool, { id: REQ_STALE });

    const result = await service.withdraw(
      principal(),
      TENANT,
      REQ_STALE,
      { requestType: "PHONE_CHANGE", expectedVersion: 1, reason: null, correlationId: null },
      idem(KEY, REQ_STALE, 1, null)
    );

    assert.equal(result.ok, false);
    assert.equal(result.error.kind, "workflow");
    assert.equal(result.error.error.code, "version_conflict");
    assert.equal((await idempotencyRows(pool)).length, 0);
    assert.equal((await auditRows(pool)).length, 0);
    assert.equal((await outboxRows(pool)).length, 0);
  });

  it("refuses a terminal request with a new key", async () => {
    await insertRequest(pool, {
      id: REQ_TERMINAL,
      status: "CANCELLED",
      version: 1,
      decisionNote: "already withdrawn"
    });

    const result = await service.withdraw(
      principal(),
      TENANT,
      REQ_TERMINAL,
      { requestType: "PHONE_CHANGE", expectedVersion: 1, reason: null, correlationId: null },
      idem(KEY, REQ_TERMINAL, 1, null)
    );

    assert.equal(result.ok, false);
    assert.equal(result.error.kind, "workflow");
    assert.equal(result.error.error.code, "invalid_transition");
    assert.equal((await idempotencyRows(pool)).length, 0);
    assert.equal((await outboxRows(pool)).length, 0);
  });

  it("serializes concurrent same-key submissions into one effect", async () => {
    await insertRequest(pool, { id: REQ_CONCURRENT });

    const run = () =>
      service.withdraw(
        principal(),
        TENANT,
        REQ_CONCURRENT,
        { requestType: "PHONE_CHANGE", expectedVersion: 0, reason: null, correlationId: null },
        idem(KEY, REQ_CONCURRENT, 0, null)
      );

    const [first, second] = await Promise.all([run(), run()]);

    assert.equal(first.ok, true);
    assert.equal(second.ok, true);
    assert.deepEqual(
      [first.state.version, second.state.version],
      [1, 1]
    );
    assert.equal([first, second].filter((result) => result.replayed === true).length, 1);

    assert.equal((await auditRows(pool)).length, 1);
    assert.equal((await outboxRows(pool)).length, 1);
    assert.equal((await idempotencyRows(pool)).length, 1);

    const { rows } = await pool.query(`SELECT status, version FROM operational_request WHERE id = $1`, [
      REQ_CONCURRENT
    ]);
    assert.deepEqual(rows[0], { status: "CANCELLED", version: 1 });
  });

  // ── Assignment (ticket B04a.3) ─────────────────────────────────────────────

  it("assigns, persists assignee_subject, increments version, and writes state, audit, outbox and key together", async () => {
    await insertRequest(pool, { id: REQ });

    const result = await service.assign(
      principal({ permissions: ["request.assign"] }),
      TENANT,
      REQ,
      { requestType: "PHONE_CHANGE", expectedVersion: 0, assigneeSubject: CHECKER_SUBJECT, correlationId: "corr_assign-1" },
      idemAssign(KEY, REQ, 0, CHECKER_SUBJECT)
    );

    assert.equal(result.ok, true);
    assert.equal(result.replayed, false);
    assert.equal(result.state.status, "PENDING_APPROVAL");
    assert.equal(result.state.version, 1);
    assert.equal(result.state.assigneeSubject, CHECKER_SUBJECT);

    const { rows: requestRows } = await pool.query(
      `SELECT status, version, assignee_subject, outcome_status
         FROM operational_request
        WHERE id = $1`,
      [REQ]
    );
    assert.deepEqual(requestRows[0], {
      status: "PENDING_APPROVAL",
      version: 1,
      assignee_subject: CHECKER_SUBJECT,
      outcome_status: "NOT_ATTEMPTED"
    });

    const audits = await auditRows(pool);
    assert.equal(audits.length, 1);
    assert.equal(audits[0].action, "request.assigned");
    assert.equal(audits[0].actor_id, MAKER_SUBJECT);
    assert.equal(audits[0].resource_type, "OPERATIONAL_REQUEST");
    assert.equal(audits[0].resource_id, REQ);
    assert.equal(audits[0].correlation_id, "corr_assign-1");
    assert.equal(audits[0].reason, null);
    assert.deepEqual(audits[0].before_state, {
      status: "PENDING_APPROVAL",
      version: 0,
      assignee_subject: null,
      outcome_status: "NOT_ATTEMPTED"
    });
    assert.deepEqual(audits[0].after_state, {
      status: "PENDING_APPROVAL",
      version: 1,
      assignee_subject: CHECKER_SUBJECT,
      outcome_status: "NOT_ATTEMPTED"
    });

    const events = await outboxRows(pool);
    assert.equal(events.length, 1);
    assert.equal(events[0].event_type, "workflow.instance.assigned");
    assert.equal(events[0].aggregate_type, "OPERATIONAL_REQUEST");
    assert.equal(events[0].aggregate_id, REQ);
    assert.equal(events[0].correlation_id, "corr_assign-1");
    assert.deepEqual(events[0].payload, {
      request_id: REQ,
      status: "PENDING_APPROVAL",
      version: 1,
      outcome_status: "NOT_ATTEMPTED"
    });

    const keys = await idempotencyRows(pool);
    assert.equal(keys.length, 1);
    assert.equal(keys[0].operation, "request.assign");
    assert.equal(keys[0].status, "COMPLETED");
    assert.equal(keys[0].request_id, REQ);
    assert.equal(keys[0].response_reference, REQ);
  });

  it("replays the same assign key and payload without a second effect", async () => {
    await insertRequest(pool, { id: REQ });

    const p = principal({ permissions: ["request.assign"] });
    const input = { requestType: "PHONE_CHANGE", expectedVersion: 0, assigneeSubject: CHECKER_SUBJECT, correlationId: "corr_assign-2" };
    const claim = idemAssign(KEY, REQ, 0, CHECKER_SUBJECT);

    const first = await service.assign(p, TENANT, REQ, input, claim);
    assert.equal(first.ok, true);
    assert.equal(first.replayed, false);

    const second = await service.assign(p, TENANT, REQ, input, claim);
    assert.equal(second.ok, true);
    assert.equal(second.replayed, true);
    assert.equal(second.state.version, 1);
    assert.equal(second.state.assigneeSubject, CHECKER_SUBJECT);

    assert.equal((await auditRows(pool)).length, 1);
    assert.equal((await outboxRows(pool)).length, 1);
    assert.equal((await idempotencyRows(pool)).length, 1);
  });

  it("rejects the same assign key with a different payload", async () => {
    await insertRequest(pool, { id: REQ });

    const p = principal({ permissions: ["request.assign"] });
    await service.assign(
      p,
      TENANT,
      REQ,
      { requestType: "PHONE_CHANGE", expectedVersion: 0, assigneeSubject: CHECKER_SUBJECT, correlationId: "corr_assign-3" },
      idemAssign(KEY, REQ, 0, CHECKER_SUBJECT)
    );

    const conflicting = await service.assign(
      p,
      TENANT,
      REQ,
      { requestType: "PHONE_CHANGE", expectedVersion: 0, assigneeSubject: "user:other-checker", correlationId: "corr_assign-3" },
      idemAssign(KEY, REQ, 0, "user:other-checker")
    );

    assert.deepEqual(conflicting, {
      ok: false,
      error: { kind: "idempotency", outcome: "conflict" }
    });

    const { rows } = await pool.query(
      `SELECT version, assignee_subject FROM operational_request WHERE id = $1`,
      [REQ]
    );
    assert.deepEqual(rows[0], { version: 1, assignee_subject: CHECKER_SUBJECT });
  });

  it("refuses assign when caller lacks request.assign", async () => {
    await insertRequest(pool, { id: REQ });

    const result = await service.assign(
      principal({ permissions: [] }),
      TENANT,
      REQ,
      { requestType: "PHONE_CHANGE", expectedVersion: 0, assigneeSubject: CHECKER_SUBJECT },
      idemAssign(KEY, REQ, 0, CHECKER_SUBJECT)
    );

    assert.equal(result.ok, false);
    assert.equal(result.error.kind, "workflow");
    assert.equal(result.error.error.code, "missing_permission");

    assert.equal((await auditRows(pool)).length, 0);
    assert.equal((await outboxRows(pool)).length, 0);
    assert.equal((await idempotencyRows(pool)).length, 0);
  });

  it("refuses assign on stale version conflict", async () => {
    await insertRequest(pool, { id: REQ, version: 1 });

    const result = await service.assign(
      principal({ permissions: ["request.assign"] }),
      TENANT,
      REQ,
      { requestType: "PHONE_CHANGE", expectedVersion: 0, assigneeSubject: CHECKER_SUBJECT },
      idemAssign(KEY, REQ, 0, CHECKER_SUBJECT)
    );

    assert.equal(result.ok, false);
    assert.equal(result.error.kind, "workflow");
    assert.equal(result.error.error.code, "version_conflict");

    assert.equal((await auditRows(pool)).length, 0);
    assert.equal((await outboxRows(pool)).length, 0);
    assert.equal((await idempotencyRows(pool)).length, 0);
  });

  // ── Rejection (B04a.4) ────────────────────────────────────────────────────

  it("rejects, persists REJECTED, and writes state, audit, outbox and key together", async () => {
    await insertRequest(pool, { id: REQ });

    const result = await service.reject(
      principal({ subject: CHECKER_SUBJECT, permissions: ["workflow.approve"] }),
      TENANT,
      REQ,
      { requestType: "PHONE_CHANGE", expectedVersion: 0, decisionNote: "Policy violation", correlationId: "corr_reject-1" },
      idemReject(KEY, REQ, 0, "Policy violation")
    );

    assert.equal(result.ok, true);
    assert.equal(result.replayed, false);
    assert.equal(result.state.status, "REJECTED");
    assert.equal(result.state.version, 1);
    assert.equal(result.state.decidedBy, CHECKER_SUBJECT);
    assert.equal(result.state.decisionNote, "Policy violation");

    // Request row in DB is updated
    const req = await requestRow(pool, REQ);
    assert.equal(req.status, "REJECTED");
    assert.equal(req.version, 1);
    assert.equal(req.decided_by, staff.checker);
    assert.equal(req.decision_note, "Policy violation");

    // Audit event is written
    const audits = await auditRows(pool);
    assert.equal(audits.length, 1);
    assert.equal(audits[0].action, "request.rejected");
    assert.equal(audits[0].actor_id, CHECKER_SUBJECT);
    assert.equal(audits[0].correlation_id, "corr_reject-1");

    // Outbox event is written
    const outbox = await outboxRows(pool);
    assert.equal(outbox.length, 1);
    assert.equal(outbox[0].event_type, "workflow.instance.rejected");
    assert.equal(outbox[0].correlation_id, "corr_reject-1");

    // Idempotency record is completed
    const idem = await idempotencyRows(pool);
    assert.equal(idem.length, 1);
    assert.equal(idem[0].operation, "request.reject");
    assert.equal(idem[0].status, "COMPLETED");
  });

  it("replays the same reject key and payload without a second effect", async () => {
    await insertRequest(pool, { id: REQ });

    const p = principal({ subject: CHECKER_SUBJECT, permissions: ["workflow.approve"] });
    const input = { requestType: "PHONE_CHANGE", expectedVersion: 0, decisionNote: "Policy violation", correlationId: "corr_reject-2" };
    const claim = idemReject(KEY, REQ, 0, "Policy violation");

    const first = await service.reject(p, TENANT, REQ, input, claim);
    assert.equal(first.ok, true);
    assert.equal(first.replayed, false);

    const second = await service.reject(p, TENANT, REQ, input, claim);
    assert.equal(second.ok, true);
    assert.equal(second.replayed, true);
    assert.equal(second.state.status, "REJECTED");
    assert.equal(second.state.version, 1);

    assert.equal((await auditRows(pool)).length, 1);
    assert.equal((await outboxRows(pool)).length, 1);
    assert.equal((await idempotencyRows(pool)).length, 1);
  });

  it("rejects the same reject key with a different payload", async () => {
    await insertRequest(pool, { id: REQ });

    const p = principal({ subject: CHECKER_SUBJECT, permissions: ["workflow.approve"] });
    await service.reject(
      p,
      TENANT,
      REQ,
      { requestType: "PHONE_CHANGE", expectedVersion: 0, decisionNote: "Policy violation", correlationId: "corr_reject-3" },
      idemReject(KEY, REQ, 0, "Policy violation")
    );

    const conflicting = await service.reject(
      p,
      TENANT,
      REQ,
      { requestType: "PHONE_CHANGE", expectedVersion: 0, decisionNote: "Different reason", correlationId: "corr_reject-3" },
      idemReject(KEY, REQ, 0, "Different reason")
    );

    assert.deepEqual(conflicting, {
      ok: false,
      error: { kind: "idempotency", outcome: "conflict" }
    });
  });

  it("refuses self-rejection (maker cannot decide)", async () => {
    await insertRequest(pool, { id: REQ });

    const result = await service.reject(
      principal({ subject: MAKER_SUBJECT, permissions: ["workflow.approve"] }),
      TENANT,
      REQ,
      { requestType: "PHONE_CHANGE", expectedVersion: 0, decisionNote: "Self-rejection" },
      idemReject(KEY, REQ, 0, "Self-rejection")
    );

    assert.equal(result.ok, false);
    assert.equal(result.error.kind, "workflow");
    assert.equal(result.error.error.code, "self_approval_forbidden");

    assert.equal((await auditRows(pool)).length, 0);
    assert.equal((await outboxRows(pool)).length, 0);
    assert.equal((await idempotencyRows(pool)).length, 0);
  });

  it("refuses reject on stale version conflict", async () => {
    await insertRequest(pool, { id: REQ, version: 1 });

    const result = await service.reject(
      principal({ subject: CHECKER_SUBJECT, permissions: ["workflow.approve"] }),
      TENANT,
      REQ,
      { requestType: "PHONE_CHANGE", expectedVersion: 0, decisionNote: "Policy violation" },
      idemReject(KEY, REQ, 0, "Policy violation")
    );

    assert.equal(result.ok, false);
    assert.equal(result.error.kind, "workflow");
    assert.equal(result.error.error.code, "version_conflict");

    assert.equal((await auditRows(pool)).length, 0);
    assert.equal((await outboxRows(pool)).length, 0);
    assert.equal((await idempotencyRows(pool)).length, 0);
  });

  // ── Request creation command (ticket B04a.5) ─────────────────────────────

  it("persists a created request, audit event, outbox event and idempotency record together", async () => {
    const p = principal({ permissions: ["request.create"] });
    const result = await service.create(
      p,
      TENANT,
      {
        customerId: "cust-1",
        requestType: "PHONE_CHANGE",
        newPhone: "+2348000000000",
        reasonCode: "LOST_PHONE",
        evidenceReference: "EVID-001",
        correlationId: "corr_create-1"
      },
      idemCreate(KEY, "cust-1", "+2348000000000", "LOST_PHONE", "EVID-001")
    );

    assert.equal(result.ok, true);
    assert.equal(result.replayed, false);
    assert.equal(result.state.status, "PENDING_APPROVAL");
    assert.match(result.state.requestId, /^[0-9a-f-]{36}$/);

    const { rows: reqRows } = await pool.query(
      `SELECT status, outcome_status, version, customer_reference, evidence_reference, created_by
         FROM operational_request WHERE id = $1`,
      [result.state.requestId]
    );
    assert.equal(reqRows.length, 1);
    assert.deepEqual(reqRows[0], {
      status: "PENDING_APPROVAL",
      outcome_status: "NOT_ATTEMPTED",
      version: 0,
      customer_reference: "cust-1",
      evidence_reference: "EVID-001",
      created_by: staff.maker
    });

    const audits = await auditRows(pool);
    assert.equal(audits.length, 1);
    assert.equal(audits[0].action, "request.created");
    assert.equal(audits[0].resource_type, "OPERATIONAL_REQUEST");
    assert.equal(audits[0].resource_id, result.state.requestId);
    assert.equal(audits[0].reason, "LOST_PHONE");
    assert.deepEqual(audits[0].after_state, {
      status: "PENDING_APPROVAL",
      version: 0,
      customer_reference: "cust-1",
      request_type: "PHONE_CHANGE"
    });

    const outbox = await outboxRows(pool);
    assert.equal(outbox.length, 1);
    assert.equal(outbox[0].event_type, "workflow.instance.created");
    assert.equal(outbox[0].aggregate_id, result.state.requestId);
    assert.equal(outbox[0].payload.customer_reference, "cust-1");

    const idemList = await idempotencyRows(pool);
    assert.equal(idemList.length, 1);
    assert.equal(idemList[0].operation, "request.create");
    assert.equal(idemList[0].status, "COMPLETED");
    assert.equal(idemList[0].response_reference, result.state.requestId);
  });

  it("replays a created request under the same key without a second effect", async () => {
    const p = principal({ permissions: ["request.create"] });
    const first = await service.create(
      p,
      TENANT,
      {
        customerId: "cust-1",
        requestType: "PHONE_CHANGE",
        newPhone: "+2348000000000",
        reasonCode: "LOST_PHONE",
        evidenceReference: "EVID-001",
        correlationId: "corr_create-2"
      },
      idemCreate(KEY, "cust-1", "+2348000000000", "LOST_PHONE", "EVID-001")
    );
    assert.equal(first.ok, true);
    assert.equal(first.replayed, false);

    const second = await service.create(
      p,
      TENANT,
      {
        customerId: "cust-1",
        requestType: "PHONE_CHANGE",
        newPhone: "+2348000000000",
        reasonCode: "LOST_PHONE",
        evidenceReference: "EVID-001",
        correlationId: "corr_create-2"
      },
      idemCreate(KEY, "cust-1", "+2348000000000", "LOST_PHONE", "EVID-001")
    );
    assert.equal(second.ok, true);
    assert.equal(second.replayed, true);
    assert.equal(second.state.requestId, first.state.requestId);

    const { rows } = await pool.query(`SELECT count(*)::int AS count FROM operational_request`);
    assert.equal(rows[0].count, 1);
    assert.equal((await auditRows(pool)).length, 1);
    assert.equal((await outboxRows(pool)).length, 1);
    assert.equal((await idempotencyRows(pool)).length, 1);
  });

  it("rejects the same create key with a different payload", async () => {
    const p = principal({ permissions: ["request.create"] });
    await service.create(
      p,
      TENANT,
      {
        customerId: "cust-1",
        requestType: "PHONE_CHANGE",
        newPhone: "+2348000000000",
        reasonCode: "LOST_PHONE",
        evidenceReference: "EVID-001",
        correlationId: "corr_create-3"
      },
      idemCreate(KEY, "cust-1", "+2348000000000", "LOST_PHONE", "EVID-001")
    );

    const conflicting = await service.create(
      p,
      TENANT,
      {
        customerId: "cust-1",
        requestType: "PHONE_CHANGE",
        newPhone: "+2348111111111",
        reasonCode: "LOST_PHONE",
        evidenceReference: "EVID-001",
        correlationId: "corr_create-3"
      },
      idemCreate(KEY, "cust-1", "+2348111111111", "LOST_PHONE", "EVID-001")
    );

    assert.deepEqual(conflicting, {
      ok: false,
      error: { kind: "idempotency", outcome: "conflict" }
    });
  });

  it("refuses create if the actor has no staff record", async () => {
    const p = principal({ subject: "unprovisioned-user", permissions: ["request.create"] });
    const result = await service.create(
      p,
      TENANT,
      {
        customerId: "cust-1",
        requestType: "PHONE_CHANGE",
        newPhone: "+2348000000000",
        reasonCode: "LOST_PHONE",
        evidenceReference: "EVID-001"
      },
      idemCreate(KEY, "cust-1", "+2348000000000", "LOST_PHONE", "EVID-001")
    );

    assert.equal(result.ok, false);
    assert.equal(result.error.kind, "workflow");
    assert.equal(result.error.error.code, "unknown_actor");

    const { rows } = await pool.query(`SELECT count(*)::int AS count FROM operational_request`);
    assert.equal(rows[0].count, 0);
    assert.equal((await auditRows(pool)).length, 0);
    assert.equal((await outboxRows(pool)).length, 0);
    assert.equal((await idempotencyRows(pool)).length, 0);
  });
});
