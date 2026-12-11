// Durable, idempotent operator enquiry and resolution (ticket B17).
//
// Requires DATABASE_URL and a disposable PostgreSQL:
//
//     DATABASE_URL=... npm run test:db
//
// These tests prove the property the route cannot prove on its own: the state
// change, audit event, outbox event and idempotency record are one transaction.
// They also exercise the failure and dual-control paths that AGENTS.md requires.
//
// An operation left in UNKNOWN after a timed-out CBA write may be enquired into
// (evidence recorded, operation stays UNKNOWN) and then resolved (SUCCEEDED or
// FAILED, operational_request outcome_status synced). The resolver must not be
// the person who initiated the operation or the maker of the underlying request.
//
// Nothing here is production. Point DATABASE_URL at a disposable server only.

import { after, before, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";

import { requestFingerprint } from "../../apps/api/src/domain/idempotency.ts";
import { createOperationResolutionService } from "../../apps/api/src/persistence/operation-resolution-service.js";
import {
  applyMigrations,
  createScratchDatabase,
  dropScratchDatabase,
  hasDatabase,
  truncateAll
} from "./harness.mjs";

const DB = "tovaryn_operation_resolution_test";
const TENANT = "11111111-1111-1111-1111-111111111111";
const REQUEST_ID = "cccccccc-0000-0000-0000-000000000001";
const OPERATION_ID = "dddddddd-0000-0000-0000-000000000001";

const T1 = "2026-10-19T10:00:00.000Z";
const T2 = "2026-10-19T10:05:00.000Z";
const T3 = "2026-10-19T10:06:00.000Z";

const staff = {
  maker: "22222222-0000-0000-0000-000000000001",
  checker: "22222222-0000-0000-0000-000000000002",
  resolver: "22222222-0000-0000-0000-000000000003"
};

const MAKER_SUBJECT = "user:maker";
const CHECKER_SUBJECT = "user:checker"; // initiated / approved the request
const RESOLVER_SUBJECT = "user:resolver";

function principal(subject, overrides = {}) {
  return {
    subject,
    clientId: "tovaryn-web",
    tenantId: TENANT,
    branchIds: [],
    roles: ["staff.operations_manager"],
    permissions: ["operation.enquire", "operation.resolve"],
    expiresAt: 9_999_999_999,
    kind: "staff",
    ...overrides
  };
}

const resolver = principal(RESOLVER_SUBJECT);

function enquireClaim(key = "enquire-key-0001", at = T2, evidenceReference = "EVID-001") {
  return {
    key,
    operation: "operation.enquire",
    fingerprint: requestFingerprint({
      tenant_id: TENANT,
      operation_id: OPERATION_ID,
      evidence_reference: evidenceReference
    }),
    at
  };
}

function resolveClaim(key, at, resolution, evidenceReference, note) {
  return {
    key,
    operation: "operation.resolve",
    fingerprint: requestFingerprint({
      tenant_id: TENANT,
      operation_id: OPERATION_ID,
      resolution,
      evidence_reference: evidenceReference,
      note
    }),
    at
  };
}

async function seedOperation(pool, overrides = {}) {
  const {
    id = OPERATION_ID,
    requestId = REQUEST_ID,
    status = "UNKNOWN",
    externalReference = null,
    attemptCount = 1,
    resolvedAt = null,
    resolvedBy = null,
    resolutionNote = null,
    resolutionEvidenceReference = null,
    createdAt = T1,
    updatedAt = T1,
    makerExternalSubject = MAKER_SUBJECT,
    deciderExternalSubject = CHECKER_SUBJECT
  } = overrides;

  const makerId = makerExternalSubject === CHECKER_SUBJECT ? staff.checker : staff.maker;
  const deciderId =
    deciderExternalSubject === null ? null : deciderExternalSubject === CHECKER_SUBJECT ? staff.checker : staff.resolver;

  await pool.query(
    `INSERT INTO operational_request
       (id, tenant_id, request_type, status, outcome_status, version, created_by,
        created_at, updated_at, sla_due_at, decided_at, decided_by)
     VALUES ($1, $2, 'PHONE_CHANGE', 'APPROVED', 'NOT_ATTEMPTED', 0, $3, $4, $4, $5, $6, $7)`,
    [
      requestId,
      TENANT,
      makerId,
      createdAt,
      new Date(Date.parse(createdAt) + 24 * 60 * 60 * 1000).toISOString(),
      status !== "PENDING_APPROVAL" ? createdAt : null,
      deciderId
    ]
  );

  await pool.query(
    `INSERT INTO operation
       (id, tenant_id, request_id, operation_type, status, external_reference, attempt_count,
        resolved_at, resolved_by, resolution_note, resolution_evidence_reference, created_at, updated_at)
     VALUES ($1, $2, $3, 'PHONE_CHANGE', $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
    [
      id,
      TENANT,
      requestId,
      status,
      externalReference,
      attemptCount,
      resolvedAt === null ? null : new Date(resolvedAt),
      resolvedBy,
      resolutionNote,
      resolutionEvidenceReference,
      createdAt,
      updatedAt
    ]
  );
}

async function auditRows(pool) {
  const { rows } = await pool.query(
    `SELECT action, actor_id, resource_type, resource_id, correlation_id,
            before_state, after_state, reason, source_module, occurred_at, metadata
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

async function operationRow(pool, id = OPERATION_ID) {
  const { rows } = await pool.query(
    `SELECT status, resolved_at, resolved_by, resolution_note, resolution_evidence_reference,
            attempt_count, external_reference, updated_at
       FROM operation WHERE id = $1`,
    [id]
  );
  return rows[0];
}

async function requestRow(pool, id = REQUEST_ID) {
  const { rows } = await pool.query(
    `SELECT status, outcome_status, version, decided_by
       FROM operational_request WHERE id = $1`,
    [id]
  );
  return rows[0];
}

describe("operation resolution service (PostgreSQL)", { skip: !hasDatabase }, () => {
  let pool;
  let service;

  before(async () => {
    pool = await createScratchDatabase(DB);
    await applyMigrations(pool);
    service = createOperationResolutionService(pool);
  });

  after(async () => {
    if (pool) await pool.end();
    await dropScratchDatabase(DB);
  });

  beforeEach(async () => {
    await truncateAll(
      pool,
      `idempotency_record, processed_event, audit_event, outbox_event, operational_request, operation,
       workflow_approval, workflow_task, workflow_instance, case_record, staff_user, tenant`
    );
    await pool.query(
      `INSERT INTO tenant (id, code, display_name) VALUES ($1, 'T1', 'Test Bank')`,
      [TENANT]
    );
    await pool.query(
      `INSERT INTO staff_user (id, tenant_id, external_subject, display_name) VALUES
         ($1, $3, $4, 'Maker'),
         ($2, $3, $5, 'Checker'),
         ($6, $3, $7, 'Resolver')`,
      [staff.maker, staff.checker, TENANT, MAKER_SUBJECT, CHECKER_SUBJECT, staff.resolver, RESOLVER_SUBJECT]
    );
  });

  // ── Enquiry ─────────────────────────────────────────────────────────────────

  it("enquires into UNKNOWN: evidence recorded, operation stays UNKNOWN, one transaction", async () => {
    await seedOperation(pool, { status: "UNKNOWN" });

    const result = await service.enquire(
      resolver,
      TENANT,
      OPERATION_ID,
      { evidenceReference: "EVID-001", note: "Checked core banking; no change found.", correlationId: "corr_enquire-1" },
      enquireClaim("enquire-key-0001", T2)
    );

    assert.equal(result.ok, true);
    assert.equal(result.replayed, false);
    assert.equal(result.state.status, "UNKNOWN");
    assert.equal(result.state.resolvedAt, null);
    assert.equal(result.state.resolvedBy, null);

    // Operation row is untouched: still UNKNOWN, no resolution columns filled.
    const row = await operationRow(pool);
    assert.equal(row.status, "UNKNOWN");
    assert.equal(row.resolved_at, null);
    assert.equal(row.resolved_by, null);
    assert.equal(row.resolution_note, null);
    assert.equal(row.resolution_evidence_reference, null);

    const audits = await auditRows(pool);
    assert.equal(audits.length, 1);
    assert.equal(audits[0].action, "operation.enquired");
    assert.equal(audits[0].actor_id, RESOLVER_SUBJECT);
    assert.equal(audits[0].resource_type, "OPERATION");
    assert.equal(audits[0].resource_id, OPERATION_ID);
    assert.equal(audits[0].correlation_id, "corr_enquire-1");
    assert.equal(audits[0].reason, "Checked core banking; no change found.");
    assert.equal(audits[0].source_module, "tovaryn-api");
    assert.deepEqual(audits[0].before_state, { status: "UNKNOWN", resolved_at: null });
    assert.deepEqual(audits[0].after_state, { status: "UNKNOWN", resolved_at: null });
    assert.equal(audits[0].metadata.action, "enquire");
    assert.equal(audits[0].metadata.evidence_reference, "EVID-001");

    const events = await outboxRows(pool);
    assert.equal(events.length, 1);
    assert.equal(events[0].event_type, "operation.resolution.enquired");
    assert.equal(events[0].aggregate_type, "OPERATION");
    assert.equal(events[0].aggregate_id, OPERATION_ID);
    assert.equal(events[0].correlation_id, "corr_enquire-1");
    assert.equal(events[0].producer, "tovaryn-api");
    assert.equal(events[0].event_version, "1.0");
    assert.deepEqual(events[0].payload, {
      operation_id: OPERATION_ID,
      request_id: REQUEST_ID,
      status: "UNKNOWN",
      evidence_reference: "EVID-001",
      note: "Checked core banking; no change found."
    });

    const keys = await idempotencyRows(pool);
    assert.equal(keys.length, 1);
    assert.equal(keys[0].operation, "operation.enquire");
    assert.equal(keys[0].scope, "tovaryn-web");
    assert.equal(keys[0].status, "COMPLETED");
    assert.equal(keys[0].request_id, REQUEST_ID);
    assert.equal(keys[0].response_reference, OPERATION_ID);
    assert.equal(keys[0].expires_at, null);
  });

  it("enquire without a note still commits evidence (note is optional)", async () => {
    await seedOperation(pool, { status: "UNKNOWN" });

    const result = await service.enquire(
      resolver,
      TENANT,
      OPERATION_ID,
      { evidenceReference: "EVID-001", correlationId: "corr_enquire-2" },
      enquireClaim("enquire-key-0002", T2)
    );

    assert.equal(result.ok, true);
    assert.equal(result.state.status, "UNKNOWN");
    assert.equal((await auditRows(pool)).length, 1);
    assert.equal((await outboxRows(pool)).length, 1);
    assert.equal((await idempotencyRows(pool)).length, 1);
  });

  it("replays the same enquire key and payload without a second effect", async () => {
    await seedOperation(pool, { status: "UNKNOWN" });

    const first = await service.enquire(
      resolver,
      TENANT,
      OPERATION_ID,
      { evidenceReference: "EVID-001", correlationId: "corr_enquire-3" },
      enquireClaim("enquire-key-0003", T2)
    );
    assert.equal(first.ok, true);
    assert.equal(first.replayed, false);

    const replay = await service.enquire(
      resolver,
      TENANT,
      OPERATION_ID,
      { evidenceReference: "EVID-001", correlationId: "corr_enquire-4" },
      enquireClaim("enquire-key-0003", T3)
    );
    assert.equal(replay.ok, true);
    assert.equal(replay.replayed, true);
    assert.equal(replay.state.status, "UNKNOWN");

    assert.equal((await auditRows(pool)).length, 1);
    assert.equal((await outboxRows(pool)).length, 1);
    assert.equal((await idempotencyRows(pool)).length, 1);
  });

  it("rejects the same enquire key with a different payload and changes nothing", async () => {
    await seedOperation(pool, { status: "UNKNOWN" });

    await service.enquire(
      resolver,
      TENANT,
      OPERATION_ID,
      { evidenceReference: "EVID-001", correlationId: "corr_enquire-5" },
      enquireClaim("enquire-key-0004", T2)
    );

    const conflict = await service.enquire(
      resolver,
      TENANT,
      OPERATION_ID,
      { evidenceReference: "EVID-002", correlationId: "corr_enquire-5" },
      enquireClaim("enquire-key-0004", T3, "EVID-002")
    );

    assert.deepEqual(conflict, {
      ok: false,
      error: { kind: "idempotency", outcome: "conflict" }
    });

    assert.equal((await auditRows(pool)).length, 1);
    assert.equal((await outboxRows(pool)).length, 1);
    assert.equal((await idempotencyRows(pool)).length, 1);

    const row = await operationRow(pool);
    assert.equal(row.status, "UNKNOWN");
    assert.equal(row.resolved_at, null);
  });

  it("enquire refuses a resolved operation (invalid_transition, no evidence written)", async () => {
    await seedOperation(pool, { status: "SUCCEEDED", resolvedAt: T2, resolvedBy: staff.resolver });

    const result = await service.enquire(
      resolver,
      TENANT,
      OPERATION_ID,
      { evidenceReference: "EVID-001", correlationId: "corr_enquire-6" },
      enquireClaim("enquire-key-0005", T2)
    );

    assert.equal(result.ok, false);
    assert.equal(result.error.kind, "workflow");
    assert.equal(result.error.error.code, "invalid_transition");
    assert.equal((await auditRows(pool)).length, 0);
    assert.equal((await outboxRows(pool)).length, 0);
    assert.equal((await idempotencyRows(pool)).length, 0);
  });

  it("enquire refuses an unknown operation (not_found, no evidence written)", async () => {
    const ghost = "eeeeeeee-0000-0000-0000-000000000009";

    const result = await service.enquire(
      resolver,
      TENANT,
      ghost,
      { evidenceReference: "EVID-001", correlationId: "corr_enquire-7" },
      enquireClaim("enquire-key-0006", T2)
    );

    assert.equal(result.ok, false);
    assert.equal(result.error.kind, "workflow");
    assert.equal(result.error.error.code, "not_found");
    assert.equal((await auditRows(pool)).length, 0);
    assert.equal((await outboxRows(pool)).length, 0);
    assert.equal((await idempotencyRows(pool)).length, 0);
  });

  // ── Resolution ──────────────────────────────────────────────────────────────

  it("resolves SUCCEEDED: operation, request outcome, audit, outbox and key together", async () => {
    await seedOperation(pool, { status: "UNKNOWN" });

    const result = await service.resolve(
      resolver,
      TENANT,
      OPERATION_ID,
      {
        resolution: "SUCCEEDED",
        evidenceReference: "EVID-001",
        note: "Confirmed with core banking; the write applied.",
        correlationId: "corr_resolve-1"
      },
      resolveClaim("resolve-key-0001", T2, "SUCCEEDED", "EVID-001", "Confirmed with core banking; the write applied.")
    );

    assert.equal(result.ok, true);
    assert.equal(result.replayed, false);
    assert.equal(result.state.status, "SUCCEEDED");
    assert.equal(result.state.resolvedAt, T2);
    assert.equal(result.state.resolvedBy, RESOLVER_SUBJECT);
    assert.equal(result.state.resolutionNote, "Confirmed with core banking; the write applied.");
    assert.equal(result.state.resolutionEvidenceReference, "EVID-001");

    const row = await operationRow(pool);
    assert.equal(row.status, "SUCCEEDED");
    assert.ok(row.resolved_at instanceof Date);
    assert.equal(row.resolved_by, staff.resolver);
    assert.equal(row.resolution_note, "Confirmed with core banking; the write applied.");
    assert.equal(row.resolution_evidence_reference, "EVID-001");

    const req = await requestRow(pool);
    assert.equal(req.status, "APPROVED");
    assert.equal(req.outcome_status, "SUCCEEDED");
    assert.equal(req.version, 0);
    assert.equal(req.decided_by, staff.checker);

    const audits = await auditRows(pool);
    assert.equal(audits.length, 1);
    assert.equal(audits[0].action, "operation.resolved");
    assert.equal(audits[0].actor_id, RESOLVER_SUBJECT);
    assert.equal(audits[0].resource_type, "OPERATION");
    assert.equal(audits[0].resource_id, OPERATION_ID);
    assert.equal(audits[0].correlation_id, "corr_resolve-1");
    assert.equal(audits[0].reason, "Confirmed with core banking; the write applied.");
    assert.deepEqual(audits[0].before_state, { status: "UNKNOWN", resolved_at: null });
    assert.deepEqual(audits[0].after_state, {
      status: "SUCCEEDED",
      resolved_at: T2,
      resolved_by: RESOLVER_SUBJECT,
      resolution_note: "Confirmed with core banking; the write applied.",
      resolution_evidence_reference: "EVID-001"
    });

    const events = await outboxRows(pool);
    assert.equal(events.length, 1);
    assert.equal(events[0].event_type, "operation.resolution.resolved");
    assert.equal(events[0].aggregate_type, "OPERATION");
    assert.equal(events[0].aggregate_id, OPERATION_ID);
    assert.equal(events[0].correlation_id, "corr_resolve-1");
    assert.equal(events[0].producer, "tovaryn-api");
    assert.equal(events[0].event_version, "1.0");
    assert.deepEqual(events[0].payload, {
      operation_id: OPERATION_ID,
      request_id: REQUEST_ID,
      status: "SUCCEEDED",
      resolved_at: T2,
      resolved_by: RESOLVER_SUBJECT,
      resolution_note: "Confirmed with core banking; the write applied.",
      resolution_evidence_reference: "EVID-001"
    });

    const keys = await idempotencyRows(pool);
    assert.equal(keys.length, 1);
    assert.equal(keys[0].operation, "operation.resolve");
    assert.equal(keys[0].status, "COMPLETED");
    assert.equal(keys[0].request_id, REQUEST_ID);
    assert.equal(keys[0].response_reference, OPERATION_ID);
  });

  it("resolves FAILED: operation FAILED, request outcome_status FAILED", async () => {
    await seedOperation(pool, { status: "UNKNOWN" });

    const result = await service.resolve(
      resolver,
      TENANT,
      OPERATION_ID,
      {
        resolution: "FAILED",
        evidenceReference: "EVID-002",
        note: "Confirmed failed; core banking never received the write.",
        correlationId: "corr_resolve-2"
      },
      resolveClaim("resolve-key-0002", T2, "FAILED", "EVID-002", "Confirmed failed; core banking never received the write.")
    );

    assert.equal(result.ok, true);
    assert.equal(result.state.status, "FAILED");

    const row = await operationRow(pool);
    assert.equal(row.status, "FAILED");

    const req = await requestRow(pool);
    assert.equal(req.outcome_status, "FAILED");
  });

  it("replays the same resolve key and payload without a second effect", async () => {
    await seedOperation(pool, { status: "UNKNOWN" });

    const input = {
      resolution: "SUCCEEDED",
      evidenceReference: "EVID-001",
      note: "Confirmed with core banking.",
      correlationId: "corr_resolve-3"
    };
    const claim = resolveClaim("resolve-key-0003", T2, "SUCCEEDED", "EVID-001", "Confirmed with core banking.");

    const first = await service.resolve(resolver, TENANT, OPERATION_ID, input, claim);
    assert.equal(first.ok, true);
    assert.equal(first.replayed, false);

    const replay = await service.resolve(resolver, TENANT, OPERATION_ID, input, claim);
    assert.equal(replay.ok, true);
    assert.equal(replay.replayed, true);
    assert.equal(replay.state.status, "SUCCEEDED");
    assert.equal(replay.state.resolvedBy, RESOLVER_SUBJECT);

    assert.equal((await auditRows(pool)).length, 1);
    assert.equal((await outboxRows(pool)).length, 1);
    assert.equal((await idempotencyRows(pool)).length, 1);
  });

  it("rejects the same resolve key with a different payload and changes nothing", async () => {
    await seedOperation(pool, { status: "UNKNOWN" });

    const firstInput = {
      resolution: "SUCCEEDED",
      evidenceReference: "EVID-001",
      note: "Confirmed with core banking.",
      correlationId: "corr_resolve-4"
    };
    await service.resolve(
      resolver,
      TENANT,
      OPERATION_ID,
      firstInput,
      resolveClaim("resolve-key-0004", T2, "SUCCEEDED", "EVID-001", "Confirmed with core banking.")
    );

    const conflicting = await service.resolve(
      resolver,
      TENANT,
      OPERATION_ID,
      {
        resolution: "FAILED",
        evidenceReference: "EVID-009",
        note: "Actually failed.",
        correlationId: "corr_resolve-4"
      },
      resolveClaim("resolve-key-0004", T3, "FAILED", "EVID-009", "Actually failed.")
    );

    assert.deepEqual(conflicting, {
      ok: false,
      error: { kind: "idempotency", outcome: "conflict" }
    });

    assert.equal((await auditRows(pool)).length, 1);
    assert.equal((await outboxRows(pool)).length, 1);
    assert.equal((await idempotencyRows(pool)).length, 1);

    // The first resolve under this key committed; the conflicting reuse must
    // leave exactly that result in place.
    const row = await operationRow(pool);
    assert.equal(row.status, "SUCCEEDED");
    assert.equal(row.resolution_evidence_reference, "EVID-001");

    const req = await requestRow(pool);
    assert.equal(req.outcome_status, "SUCCEEDED");
  });

  it("resolve refuses an already-resolved operation (compare-and-swap, invalid_transition)", async () => {
    await seedOperation(pool, { status: "FAILED", resolvedAt: T2, resolvedBy: staff.resolver });

    const result = await service.resolve(
      resolver,
      TENANT,
      OPERATION_ID,
      {
        resolution: "SUCCEEDED",
        evidenceReference: "EVID-003",
        note: "Second attempt.",
        correlationId: "corr_resolve-5"
      },
      resolveClaim("resolve-key-0005", T2, "SUCCEEDED", "EVID-003", "Second attempt.")
    );

    assert.equal(result.ok, false);
    assert.equal(result.error.kind, "workflow");
    assert.equal(result.error.error.code, "invalid_transition");
    assert.equal((await auditRows(pool)).length, 0);
    assert.equal((await outboxRows(pool)).length, 0);
    assert.equal((await idempotencyRows(pool)).length, 0);

    const row = await operationRow(pool);
    assert.equal(row.status, "FAILED");
    assert.equal(row.resolved_at.toISOString(), T2);
    assert.equal(row.resolved_by, staff.resolver);
  });

  it("resolve refuses a not-found operation (not_found, nothing written)", async () => {
    const ghost = "eeeeeeee-0000-0000-0000-000000000009";

    const result = await service.resolve(
      resolver,
      TENANT,
      ghost,
      {
        resolution: "SUCCEEDED",
        evidenceReference: "EVID-001",
        note: "Never mind.",
        correlationId: "corr_resolve-6"
      },
      resolveClaim("resolve-key-0006", T2, "SUCCEEDED", "EVID-001", "Never mind.")
    );

    assert.equal(result.ok, false);
    assert.equal(result.error.kind, "workflow");
    assert.equal(result.error.error.code, "not_found");
    assert.equal((await auditRows(pool)).length, 0);
    assert.equal((await outboxRows(pool)).length, 0);
    assert.equal((await idempotencyRows(pool)).length, 0);
  });

  // ── Dual control ────────────────────────────────────────────────────────────

  it("refuses self-resolution by the person who initiated the operation", async () => {
    // The checker approved the request, so initiatedBySubject = CHECKER_SUBJECT.
    await seedOperation(pool, { status: "UNKNOWN", deciderExternalSubject: CHECKER_SUBJECT });

    const result = await service.resolve(
      principal(CHECKER_SUBJECT),
      TENANT,
      OPERATION_ID,
      {
        resolution: "SUCCEEDED",
        evidenceReference: "EVID-001",
        note: "Self-resolution.",
        correlationId: "corr_resolve-7"
      },
      resolveClaim("resolve-key-0007", T2, "SUCCEEDED", "EVID-001", "Self-resolution.")
    );

    assert.equal(result.ok, false);
    assert.equal(result.error.kind, "workflow");
    assert.equal(result.error.error.code, "self_resolution_forbidden");
    assert.equal((await auditRows(pool)).length, 0);
    assert.equal((await outboxRows(pool)).length, 0);
    assert.equal((await idempotencyRows(pool)).length, 0);

    const row = await operationRow(pool);
    assert.equal(row.status, "UNKNOWN");
    assert.equal(row.resolved_at, null);
  });

  it("refuses self-resolution by the maker of the underlying request", async () => {
    // The maker created the request, so makerSubject = MAKER_SUBJECT.
    await seedOperation(pool, { status: "UNKNOWN", deciderExternalSubject: CHECKER_SUBJECT });

    const result = await service.resolve(
      principal(MAKER_SUBJECT),
      TENANT,
      OPERATION_ID,
      {
        resolution: "SUCCEEDED",
        evidenceReference: "EVID-001",
        note: "Maker self-resolution.",
        correlationId: "corr_resolve-8"
      },
      resolveClaim("resolve-key-0008", T2, "SUCCEEDED", "EVID-001", "Maker self-resolution.")
    );

    assert.equal(result.ok, false);
    assert.equal(result.error.kind, "workflow");
    assert.equal(result.error.error.code, "self_resolution_forbidden");
    assert.equal((await auditRows(pool)).length, 0);
    assert.equal((await outboxRows(pool)).length, 0);
    assert.equal((await idempotencyRows(pool)).length, 0);
  });

  it("allows a third-party resolver who is neither initiator nor maker", async () => {
    await seedOperation(pool, { status: "UNKNOWN", deciderExternalSubject: CHECKER_SUBJECT });

    const result = await service.resolve(
      resolver, // RESOLVER_SUBJECT: neither maker nor checker
      TENANT,
      OPERATION_ID,
      {
        resolution: "FAILED",
        evidenceReference: "EVID-001",
        note: "Independent operator confirmation.",
        correlationId: "corr_resolve-9"
      },
      resolveClaim("resolve-key-0009", T2, "FAILED", "EVID-001", "Independent operator confirmation.")
    );

    assert.equal(result.ok, true);
    assert.equal(result.state.status, "FAILED");
    assert.equal(result.state.resolvedBy, RESOLVER_SUBJECT);
  });

  // ── Concurrency ─────────────────────────────────────────────────────────────

  it("serializes concurrent same-key resolve submissions into one effect", async () => {
    await seedOperation(pool, { status: "UNKNOWN" });

    const input = {
      resolution: "SUCCEEDED",
      evidenceReference: "EVID-001",
      note: "Concurrent confirmation.",
      correlationId: "corr_resolve-10"
    };
    const claim = resolveClaim("resolve-key-0010", T2, "SUCCEEDED", "EVID-001", "Concurrent confirmation.");

    const run = () => service.resolve(resolver, TENANT, OPERATION_ID, input, claim);
    const [first, second] = await Promise.all([run(), run()]);

    assert.equal(first.ok, true);
    assert.equal(second.ok, true);
    assert.equal([first.state.status, second.state.status].every((s) => s === "SUCCEEDED"), true);
    assert.equal([first, second].filter((result) => result.replayed === true).length, 1);

    assert.equal((await auditRows(pool)).length, 1);
    assert.equal((await outboxRows(pool)).length, 1);
    assert.equal((await idempotencyRows(pool)).length, 1);

    const row = await operationRow(pool);
    assert.equal(row.status, "SUCCEEDED");
    const req = await requestRow(pool);
    assert.equal(req.outcome_status, "SUCCEEDED");
  });
});
