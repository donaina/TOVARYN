// PostgreSQL read store for request detail and queue (ticket B04a.1).
//
// Requires DATABASE_URL and a disposable PostgreSQL:
//
//     DATABASE_URL=... npm run test:db
//
// The fixtures are synthetic. The tests focus on tenant isolation, deterministic
// oldest-first ordering, filters, the opaque cursor and the latest-operation
// join. No CBA is contacted.

import { after, before, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";

import { createRequestReadStore } from "../../apps/api/src/persistence/request-read-store.ts";
import { applyMigrations, createScratchDatabase, dropScratchDatabase, hasDatabase, truncateAll } from "./harness.mjs";

const DB = "tovaryn_read_test";
const TENANT = "11111111-1111-1111-1111-111111111111";
const OTHER_TENANT = "99999999-9999-9999-9999-999999999999";
const MAKER = "22222222-0000-0000-0000-000000000001";
const CHECKER = "22222222-0000-0000-0000-000000000002";
const OTHER_MAKER = "22222222-0000-0000-0000-000000000003";

const REQ1 = "aaaaaaaa-1111-0000-0000-000000000001";
const REQ2 = "aaaaaaaa-1111-0000-0000-000000000002";
const REQ3 = "aaaaaaaa-1111-0000-0000-000000000003";
const REQ_OTHER = "aaaaaaaa-1111-0000-0000-000000000004";
const OP1 = "bbbbbbbb-1111-0000-0000-000000000001";
const OP2 = "bbbbbbbb-1111-0000-0000-000000000002";

const T1 = "2026-10-19T10:00:00.000Z";
const T2 = "2026-10-19T10:01:00.000Z";
const T3 = "2026-10-19T10:02:00.000Z";
const SLA_DUE = "2026-10-20T10:00:00.000Z";

describe("request read store (PostgreSQL)", { skip: !hasDatabase }, () => {
  let pool;
  let store;

  before(async () => {
    pool = await createScratchDatabase(DB);
    await applyMigrations(pool);
    store = createRequestReadStore(pool);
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
         ($3, $2, 'user:checker', 'Checker'),
         ($4, $5, 'user:other-maker', 'Other-tenant maker')`,
      [MAKER, TENANT, CHECKER, OTHER_MAKER, OTHER_TENANT]
    );
    await pool.query(
      `INSERT INTO operational_request
         (id, tenant_id, request_type, status, outcome_status, version, assignee_subject,
          created_by, created_at, updated_at, sla_due_at, resolved_at, evidence_reference)
       VALUES
         ($1, $2, 'PHONE_CHANGE', 'PENDING_APPROVAL', 'NOT_ATTEMPTED', 0, NULL,
          $3, $6, $6, $9, NULL, NULL),
         ($4, $2, 'PHONE_CHANGE', 'APPROVED', 'SUCCEEDED', 1, $5,
          $3, $7, $7, NULL, $10, 'doc-ref-synthetic-2'),
         ($8, $2, 'CUSTOMER_UPDATE', 'REJECTED', 'NOT_ATTEMPTED', 2, NULL,
          $3, $11, $11, NULL, NULL, NULL)`,
      [REQ1, TENANT, MAKER, REQ2, "user:checker", T1, T2, REQ3, SLA_DUE, T3, T3]
    );
    await pool.query(
      `INSERT INTO operational_request
         (id, tenant_id, request_type, status, outcome_status, version, created_by, created_at, updated_at)
       VALUES ($1, $2, 'PHONE_CHANGE', 'PENDING_APPROVAL', 'NOT_ATTEMPTED', 0, $3, $4, $4)`,
      [REQ_OTHER, OTHER_TENANT, OTHER_MAKER, T1]
    );
    await pool.query(
      `INSERT INTO operation
         (id, tenant_id, request_id, operation_type, status, external_reference, attempt_count, created_at, updated_at)
       VALUES
         ($1, $3, $4, 'PHONE_CHANGE', 'SUCCEEDED', 'CBA-REF-OLD', 1, $5, $5),
         ($2, $3, $4, 'PHONE_CHANGE', 'SUCCEEDED', 'CBA-REF-NEW', 2, $6, $6)`,
      [OP1, OP2, TENANT, REQ2, T2, T3]
    );
  });

  it("returns the detail and the latest operation reference", async () => {
    assert.deepEqual(await store.get(TENANT, REQ2), {
      requestId: REQ2,
      requestType: "PHONE_CHANGE",
      version: 1,
      branchReference: null,
      makerSubject: "user:maker",
      makerName: "Maker",
      customerReference: null,
      command: null,
      status: "APPROVED",
      outcomeStatus: "SUCCEEDED",
      createdAt: T2,
      updatedAt: T2,
      resolvedAt: T3,
      evidenceReference: "doc-ref-synthetic-2",
      reasonCode: null,
      assigneeSubject: "user:checker",
      operationId: OP2,
      externalReference: "CBA-REF-NEW",
      settledByStaff: false
    });
  });

  it("omits operation fields when no operation exists", async () => {
    assert.deepEqual(await store.get(TENANT, REQ1), {
      requestId: REQ1,
      requestType: "PHONE_CHANGE",
      version: 0,
      branchReference: null,
      makerSubject: "user:maker",
      makerName: "Maker",
      customerReference: null,
      command: null,
      status: "PENDING_APPROVAL",
      outcomeStatus: "NOT_ATTEMPTED",
      createdAt: T1,
      updatedAt: T1,
      resolvedAt: null,
      evidenceReference: null,
      reasonCode: null,
      assigneeSubject: null,
      operationId: null,
      externalReference: null,
      settledByStaff: false
    });
  });

  it("reads the command masked, never the stored phone number", async () => {
    await pool.query(
      `UPDATE operational_request SET customer_reference = '1001', command_payload = $2 WHERE id = $1`,
      [REQ1, JSON.stringify({ mobile_no: "+2348000001234" })]
    );
    const detail = await store.get(TENANT, REQ1);
    assert.equal(detail.customerReference, "1001");
    assert.deepEqual(detail.command, { new_phone_masked: "*****1234" });
    assert.doesNotMatch(JSON.stringify(detail), /2348000001234/);
  });

  it("does not read a request from another tenant", async () => {
    assert.equal(await store.get(OTHER_TENANT, REQ2), null);
  });

  it("returns null for a missing request", async () => {
    assert.equal(await store.get(TENANT, "aaaaaaaa-ffff-0000-0000-00000000dead"), null);
  });

  it("lists the tenant queue oldest first with only queue fields", async () => {
    const page = await store.list({ tenantId: TENANT, limit: 25 });

    assert.deepEqual(
      page.items.map((item) => item.requestId),
      [REQ1, REQ2, REQ3]
    );
    assert.equal(page.nextCursor, null);

    const [first] = page.items;
    assert.deepEqual(Object.keys(first).sort(), [
      "applicantName",
      "assigneeSubject",
      "branchReference",
      "createdAt",
      "customerReference",
      "makerName",
      "makerSubject",
      "outcomeStatus",
      "requestId",
      "requestType",
      "slaDueAt",
      "status",
      "updatedAt",
      "version"
    ]);
    assert.equal(first.makerName, "Maker");
    assert.equal("externalReference" in first, false);
  });

  it("names the applicant on a new-customer request and nothing else from a command", async () => {
    await pool.query(
      `UPDATE operational_request SET request_type = 'ONBOARDING_CLIENT', command_payload = $2 WHERE id = $1`,
      [REQ1, JSON.stringify({
        firstname: "Amara", lastname: "Synthetic", active: true, office_id: 1, legal_form_id: 1,
        date_format: "yyyy-MM-dd", locale: "en", activation_date: "2026-10-19"
      })]
    );
    await pool.query(
      `UPDATE operational_request SET customer_reference = '1001', command_payload = $2 WHERE id = $1`,
      [REQ2, JSON.stringify({ mobile_no: "+2348000001234" })]
    );
    const { items } = await store.list({ tenantId: TENANT, limit: 25 });
    assert.deepEqual(items.map((i) => [i.customerReference, i.applicantName]), [
      [null, "Amara Synthetic"], ["1001", null], [null, null]
    ]);
    assert.doesNotMatch(JSON.stringify(items), /1234/);
  });

  it("filters by outcome, customer and branch", async () => {
    await pool.query(
      `UPDATE operational_request SET customer_reference = '1001', branch_reference = $2 WHERE id = $1`,
      [REQ1, "branch-1"]
    );
    await pool.query(`UPDATE operational_request SET customer_reference = '1001' WHERE id = ANY($1::uuid[])`, [[REQ2, REQ_OTHER]]);
    const ids = async (query) =>
      (await store.list({ tenantId: TENANT, limit: 25, ...query })).items.map((i) => i.requestId);

    assert.deepEqual(await ids({ outcomeStatus: "SUCCEEDED" }), [REQ2]);
    assert.deepEqual(await ids({ customerReference: "1001" }), [REQ1, REQ2]);
    assert.deepEqual(await ids({ customerReference: "1001", branchReferences: ["branch-2"] }), [REQ2]);
    assert.deepEqual(await ids({ customerReference: "1001", branchReferences: ["branch-1"] }), [REQ1, REQ2]);
  });

  it("filters by status, request type and assignee", async () => {
    const approved = await store.list({ tenantId: TENANT, limit: 25, status: "APPROVED" });
    assert.deepEqual(approved.items.map((item) => item.requestId), [REQ2]);

    const customerUpdate = await store.list({
      tenantId: TENANT,
      limit: 25,
      requestType: "CUSTOMER_UPDATE"
    });
    assert.deepEqual(customerUpdate.items.map((item) => item.requestId), [REQ3]);

    const assigned = await store.list({
      tenantId: TENANT,
      limit: 25,
      assigneeSubject: "user:checker"
    });
    assert.deepEqual(assigned.items.map((item) => item.requestId), [REQ2]);
  });

  it("paginates deterministically with the opaque cursor", async () => {
    const first = await store.list({ tenantId: TENANT, limit: 2 });
    assert.deepEqual(first.items.map((item) => item.requestId), [REQ1, REQ2]);
    assert.deepEqual(first.nextCursor, { createdAt: T2, id: REQ2 });

    const second = await store.list({ tenantId: TENANT, limit: 2, cursor: first.nextCursor });
    assert.deepEqual(second.items.map((item) => item.requestId), [REQ3]);
    assert.equal(second.nextCursor, null);
  });

  it("keeps tenants separate in the queue", async () => {
    const page = await store.list({ tenantId: OTHER_TENANT, limit: 25 });
    assert.deepEqual(page.items.map((item) => item.requestId), [REQ_OTHER]);
  });

  it("rejects an out-of-contract limit at the store boundary", async () => {
    await assert.rejects(store.list({ tenantId: TENANT, limit: 0 }), /between 1 and 100/);
    await assert.rejects(store.list({ tenantId: TENANT, limit: 101 }), /between 1 and 100/);
  });
});
