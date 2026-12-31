// Staff directory, and assigning only to people who exist (issue #179).

import { after, before, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

import { createCaseService } from "../../apps/api/src/persistence/case-store.ts";
import { createRequestCommandService } from "../../apps/api/src/persistence/request-command-service.ts";
import { createRequestReadStore } from "../../apps/api/src/persistence/request-read-store.ts";
import { createStaffStore } from "../../apps/api/src/persistence/staff-store.ts";
import { applyMigrations, createScratchDatabase, dropScratchDatabase, hasDatabase, truncateAll } from "./harness.mjs";

const DB = "tovaryn_staff_test";
const TENANT = "11111111-1111-1111-1111-111111111111";
const OTHER = "99999999-9999-9999-9999-999999999999";
const AT = "2026-12-30T10:00:00.000Z";
const NOBODY = ["user:ghost", "user:gone", "user:elsewhere"];

const principal = (subject, permissions) => ({
  subject, clientId: "staff-web", tenantId: TENANT, branchIds: [], roles: [], permissions,
  expiresAt: Math.floor(Date.now() / 1000) + 300, kind: "staff"
});
const idem = (operation) => ({ key: randomUUID(), operation, fingerprint: randomUUID(), at: AT });

describe("staff directory (PostgreSQL)", { skip: !hasDatabase }, () => {
  let pool;

  before(async () => {
    pool = await createScratchDatabase(DB);
    await applyMigrations(pool);
  });
  after(async () => {
    if (pool) await pool.end();
    await dropScratchDatabase(DB);
  });
  beforeEach(async () => {
    await truncateAll(pool, `audit_event, outbox_event, idempotency_record, operational_request, operation, case_record, staff_user, tenant`);
    await pool.query(`INSERT INTO tenant (id, code, display_name) VALUES ($1, 'T1', 'Bank'), ($2, 'T2', 'Other')`, [TENANT, OTHER]);
    await pool.query(
      `INSERT INTO staff_user (id, tenant_id, external_subject, display_name, status) VALUES
         (gen_random_uuid(), $1, 'user:maker', 'Zainab', 'ACTIVE'), (gen_random_uuid(), $1, 'user:lead', 'Ada', 'ACTIVE'),
         (gen_random_uuid(), $1, 'user:gone', 'Left', 'DISABLED'), (gen_random_uuid(), $2, 'user:elsewhere', 'Elsewhere', 'ACTIVE')`,
      [TENANT, OTHER]
    );
  });

  it("lists active staff of this institution only, by name", async () => {
    const store = createStaffStore(pool);
    assert.deepEqual(await store.list(TENANT), [
      { subject: "user:lead", displayName: "Ada" },
      { subject: "user:maker", displayName: "Zainab" }
    ]);
    for (const subject of NOBODY) assert.equal(await store.get(TENANT, subject), null, subject);
  });

  async function newRequest(commands) {
    const created = await commands.create(
      principal("user:maker", ["request.create"]), TENANT,
      { requestType: "PHONE_CHANGE", customerId: "1001", newPhone: "+10000001234", evidenceReference: "EV-1", reasonCode: "customer_request", correlationId: null },
      idem("request.create")
    );
    assert.equal(created.ok, true);
    return created.state.requestId;
  }

  it("keeps the reason with the request", async () => {
    const id = await newRequest(createRequestCommandService(pool));
    const detail = await createRequestReadStore(pool).get(TENANT, id);
    assert.equal(detail.reasonCode, "customer_request");
    assert.equal(detail.assigneeSubject, null);
  });

  it("refuses to assign a request to someone unknown, disabled or elsewhere, and changes nothing", async () => {
    const commands = createRequestCommandService(pool);
    const id = await newRequest(commands);
    const assign = (assigneeSubject, permissions = ["request.assign"]) =>
      commands.assign(principal("user:lead", permissions), TENANT, id,
        { requestType: "PHONE_CHANGE", expectedVersion: 0, assigneeSubject, correlationId: null }, idem("request.assign"));
    for (const subject of NOBODY) {
      const result = await assign(subject);
      assert.equal(result.error?.error.code, "unknown_assignee", subject);
    }
    // Someone who may not assign is told that, not whether the person exists.
    assert.equal((await assign("user:ghost", [])).error.error.code, "missing_permission");
    const { rows } = await pool.query(
      `SELECT version, assignee_subject, (SELECT count(*)::int FROM audit_event WHERE action = 'request.assigned') AS audits FROM operational_request`
    );
    assert.deepEqual(rows, [{ version: 0, assignee_subject: null, audits: 0 }]);
    assert.equal((await assign("user:lead")).ok, true);
  });

  it("does the same for a case, and finds cases by customer", async () => {
    const cases = createCaseService(pool);
    const who = principal("user:lead", ["case.view", "case.create", "case.assign"]);
    const open = (customerReference) => cases.create(who, TENANT, { caseType: "FEE_DISPUTE", summary: "Fee", priority: "NORMAL", customerReference, slaDueAt: null, requestId: null, at: AT });
    const { view } = await open("1001");
    await open("1002");
    await open(null);
    const assign = (assigneeSubject) => cases.command(who, TENANT, view.state.caseId, { type: "assign", actor: who.subject, assigneeSubject, expectedVersion: 0, at: AT });
    for (const subject of NOBODY) assert.equal((await assign(subject)).error?.code, "unknown_assignee", subject);
    assert.equal((await assign("user:maker")).ok, true);

    const found = await cases.list(who, { tenantId: TENANT, limit: 10, customerReference: "1001" });
    assert.deepEqual(found.cases.map((c) => c.state.caseId), [view.state.caseId]);
    assert.equal((await cases.list({ ...who, tenantId: OTHER }, { tenantId: OTHER, limit: 10, customerReference: "1001" })).cases.length, 0);
  });

  it("0016 fills in the reason of older requests from their own creation event", async () => {
    const commands = createRequestCommandService(pool);
    const id = await newRequest(commands);
    // Put the table back as it was before 0016, then apply it to this data.
    await pool.query(`DROP INDEX case_record_customer_idx; ALTER TABLE operational_request DROP COLUMN reason_code`);
    await applyMigrations(pool, (file) => file.startsWith("0016"));
    assert.equal((await createRequestReadStore(pool).get(TENANT, id)).reasonCode, "customer_request");
  });
});
