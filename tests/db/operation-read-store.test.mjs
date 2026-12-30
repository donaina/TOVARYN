// PostgreSQL read store for operation status (ticket B04a / #71).
//
// Requires DATABASE_URL and a disposable PostgreSQL:
//
//     DATABASE_URL=... npm run test:db
//
// The fixtures are synthetic. The tests focus on tenant isolation, null handling
// for external_reference, and exact field mapping. No CBA is contacted.

import { after, before, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";

import { createOperationReadStore } from "../../apps/api/src/persistence/operation-read-store.ts";
import { applyMigrations, createScratchDatabase, dropScratchDatabase, hasDatabase, truncateAll } from "./harness.mjs";

const DB = "tovaryn_op_read_test";
const TENANT = "11111111-1111-1111-1111-111111111111";
const OTHER_TENANT = "99999999-9999-9999-9999-999999999999";
const MAKER = "22222222-0000-0000-0000-000000000001";
const OTHER_MAKER = "22222222-0000-0000-0000-000000000003";

const REQ1 = "aaaaaaaa-1111-0000-0000-000000000001";
const REQ_OTHER = "aaaaaaaa-1111-0000-0000-000000000002";

const OP_PENDING = "bbbbbbbb-1111-0000-0000-000000000001";
const OP_SUCCEEDED = "bbbbbbbb-1111-0000-0000-000000000002";
const OP_OTHER = "bbbbbbbb-1111-0000-0000-000000000003";

const T1 = "2026-10-19T10:00:00.000Z";
const T2 = "2026-10-19T10:05:00.000Z";

describe("operation read store (PostgreSQL)", { skip: !hasDatabase }, () => {
  let pool;
  let store;

  before(async () => {
    pool = await createScratchDatabase(DB);
    await applyMigrations(pool);
    store = createOperationReadStore(pool);
  });

  after(async () => {
    if (pool) await pool.end();
    await dropScratchDatabase(DB);
  });

  beforeEach(async () => {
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
         ($1, $2, 'user:maker', 'Maker'),
         ($3, $4, 'user:other-maker', 'Other-tenant maker')`,
      [MAKER, TENANT, OTHER_MAKER, OTHER_TENANT]
    );
    await pool.query(
      `INSERT INTO operational_request
         (id, tenant_id, request_type, status, outcome_status, version, created_by, created_at, updated_at)
       VALUES
         ($1, $2, 'PHONE_CHANGE', 'APPROVED', 'PENDING', 1, $3, $4, $4),
         ($5, $6, 'PHONE_CHANGE', 'APPROVED', 'SUCCEEDED', 1, $7, $4, $4)`,
      [REQ1, TENANT, MAKER, T1, REQ_OTHER, OTHER_TENANT, OTHER_MAKER]
    );
    await pool.query(
      `INSERT INTO operation
         (id, tenant_id, request_id, operation_type, status, external_reference, attempt_count, created_at, updated_at)
       VALUES
         ($1, $2, $3, 'PHONE_CHANGE', 'PENDING', NULL, 0, $4, $4),
         ($5, $2, $3, 'PHONE_CHANGE', 'SUCCEEDED', 'CBA-EXT-12345', 1, $4, $6),
         ($7, $8, $9, 'PHONE_CHANGE', 'SUCCEEDED', 'CBA-OTHER-999', 1, $4, $6)`,
      [OP_PENDING, TENANT, REQ1, T1, OP_SUCCEEDED, T2, OP_OTHER, OTHER_TENANT, REQ_OTHER]
    );
  });

  it("returns operation detail with null externalReference when not yet confirmed", async () => {
    const res = await store.get(TENANT, OP_PENDING);
    assert.deepEqual(res, {
      id: OP_PENDING,
      tenantId: TENANT,
      requestId: REQ1,
      operationType: "PHONE_CHANGE",
      status: "PENDING",
      externalReference: null,
      attemptCount: 0,
      createdAt: T1,
      updatedAt: T1,
      makerSubject: "user:maker",
      initiatedBySubject: null,
      resolution: null,
      enquiries: []
    });
  });

  it("returns operation detail with externalReference when set", async () => {
    const res = await store.get(TENANT, OP_SUCCEEDED);
    assert.deepEqual(res, {
      id: OP_SUCCEEDED,
      tenantId: TENANT,
      requestId: REQ1,
      operationType: "PHONE_CHANGE",
      status: "SUCCEEDED",
      externalReference: "CBA-EXT-12345",
      attemptCount: 1,
      createdAt: T1,
      updatedAt: T2,
      makerSubject: "user:maker",
      initiatedBySubject: null,
      resolution: null,
      enquiries: []
    });
  });

  it("enforces tenant isolation and returns null when queried under the wrong tenant", async () => {
    // OP_OTHER exists in OTHER_TENANT, querying under TENANT returns null
    const res = await store.get(TENANT, OP_OTHER);
    assert.equal(res, null);
  });

  it("returns null for a non-existent operation id", async () => {
    const nonExistentId = "ffffffff-ffff-ffff-ffff-ffffffffffff";
    const res = await store.get(TENANT, nonExistentId);
    assert.equal(res, null);
  });

  it("returns the checks and the result a colleague recorded", async () => {
    const enquiry = (id, at, tenant, note) => pool.query(
      `INSERT INTO audit_event (id, scope, tenant_id, event_type, action, outcome, actor_type, actor_id, resource_type, resource_id, source_module, occurred_at, reason, metadata)
       VALUES ($1, 'TENANT', $2, 'BUSINESS_CONTROL', 'operation.enquired', 'SUCCEEDED', 'USER', 'user:maker', 'OPERATION', $3, 'tovaryn-api', $4, $5, '{"evidence_reference":"EV-7"}')`,
      [id, tenant, OP_PENDING, at, note]
    );
    await enquiry("cccccccc-0000-0000-0000-000000000002", T2, TENANT, "Second look");
    await enquiry("cccccccc-0000-0000-0000-000000000001", T1, TENANT, null);
    await enquiry("cccccccc-0000-0000-0000-000000000003", T1, OTHER_TENANT, "Not ours");
    await pool.query(
      `UPDATE operation SET resolved_at = $2, resolved_by = $3, resolution_note = 'Number is there', resolution_evidence_reference = 'EV-8' WHERE id = $1`,
      [OP_PENDING, T2, MAKER]
    );
    const res = await store.get(TENANT, OP_PENDING);
    assert.deepEqual(res.enquiries, [
      { at: T1, by: "user:maker", note: null, evidenceReference: "EV-7" },
      { at: T2, by: "user:maker", note: "Second look", evidenceReference: "EV-7" }
    ]);
    assert.deepEqual(res.resolution, { at: T2, by: "user:maker", note: "Number is there", evidenceReference: "EV-8" });
  });
});
