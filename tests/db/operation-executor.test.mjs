// Approval→execution against a real PostgreSQL (issue #126).
//
// The properties under test are the ones a fake cannot prove: approval and its
// operation commit together, a claim commits before the adapter is called, two
// workers never execute the same operation, an abandoned claim becomes UNKNOWN
// without a second adapter call, and no stored personal data leaks into audit
// or outbox evidence.
//
// The adapter is a synthetic in-process fake; no core banking system is called.
// Requires DATABASE_URL; run with `npm run test:db`.

import { after, before, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";

import { executePendingOperations } from "../../apps/api/src/persistence/operation-executor.ts";
import { createRequestCommandService } from "../../apps/api/src/persistence/request-command-service.ts";
import {
  onboardingClientPayload,
  savingsApplicationPayload
} from "../../apps/api/src/domain/operation-execution.ts";
import {
  applyMigrations,
  createScratchDatabase,
  dropScratchDatabase,
  hasDatabase,
  truncateAll
} from "./harness.mjs";

const DB = "tovaryn_executor_test";
const TENANT = "11111111-1111-1111-1111-111111111111";
const OTHER_TENANT = "99999999-9999-9999-9999-999999999999";
const MAKER = "user:maker";
const CHECKER = "user:checker";
const PHONE = "+2348000000001";
const SURNAME = "Syntheticson";

const T_CREATE = "2026-12-10T09:00:00.000Z";
const T_APPROVE = "2026-12-10T09:05:00.000Z";

function principal(subject, permissions) {
  return {
    subject,
    clientId: "tovaryn-web",
    tenantId: TENANT,
    branchIds: [],
    roles: [],
    permissions,
    expiresAt: 9_999_999_999,
    kind: "staff"
  };
}

let keyCounter = 0;
function idem(operation, at) {
  keyCounter += 1;
  return { key: `exec-key-${String(keyCounter).padStart(6, "0")}`, operation, fingerprint: `fp-${keyCounter}`, at };
}

/** Synthetic adapter: records calls, answers from a script. */
function fakeAdapter(script = {}) {
  const calls = [];
  const respond = async (method, params) => {
    calls.push({ method, params });
    const handler = script[method];
    if (handler === undefined) throw new Error(`unscripted adapter call ${method}`);
    return handler(params);
  };
  return {
    calls,
    adapter: {
      descriptor: { adapterId: "fineract", displayName: "Synthetic", capabilities: [] },
      changePhone: (params) => respond("changePhone", params),
      createClient: (params) => respond("createClient", params),
      createSavingsApplication: (params) => respond("createSavingsApplication", params)
    }
  };
}

const source = { system: "fineract", as_of: T_APPROVE, stale: false };

function adapterError(type) {
  return Object.assign(new Error(`synthetic ${type}`), { type });
}

describe("operation executor (PostgreSQL)", { skip: !hasDatabase }, () => {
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
      `idempotency_record, processed_event, audit_event, outbox_event, external_link, operation,
       operational_request, workflow_approval, workflow_task, workflow_instance, case_record, staff_user, tenant`
    );
    await pool.query(
      `INSERT INTO tenant (id, code, display_name) VALUES ($1, 'T1', 'Test Bank'), ($2, 'T2', 'Other Bank')`,
      [TENANT, OTHER_TENANT]
    );
    await pool.query(
      `INSERT INTO staff_user (id, tenant_id, external_subject, display_name) VALUES
         ('22222222-0000-0000-0000-000000000001', $1, $2, 'Maker'),
         ('22222222-0000-0000-0000-000000000002', $1, $3, 'Checker')`,
      [TENANT, MAKER, CHECKER]
    );
  });

  async function createAndApprove(input) {
    const created = await service.create(
      principal(MAKER, ["request.create"]),
      TENANT,
      { reasonCode: "SYNTHETIC", evidenceReference: "EVID-SYN-1", correlationId: null, ...input },
      idem("request.create", T_CREATE)
    );
    assert.equal(created.ok, true, JSON.stringify(created));
    const requestId = created.state.requestId;
    const approved = await service.approve(
      principal(CHECKER, ["workflow.approve"]),
      TENANT,
      requestId,
      { requestType: input.requestType, expectedVersion: 0, decisionNote: "Synthetic approval", correlationId: null },
      idem("request.approve", T_APPROVE)
    );
    assert.equal(approved.ok, true, JSON.stringify(approved));
    return { requestId, operationId: approved.operationId, approved };
  }

  const phoneChange = () =>
    createAndApprove({ customerId: "1001", newPhone: PHONE, requestType: "PHONE_CHANGE" });

  const onboarding = (lastname = SURNAME) =>
    createAndApprove({
      customerId: null,
      newPhone: null,
      requestType: "ONBOARDING_CLIENT",
      commandPayload: onboardingClientPayload({
        firstname: "Ada",
        lastname,
        active: true,
        officeId: 1,
        legalFormId: 1,
        dateFormat: "dd MM yyyy",
        activationDate: "10 12 2026",
        locale: "en"
      })
    });

  const savings = () =>
    createAndApprove({
      customerId: "1001",
      newPhone: null,
      requestType: "SAVINGS_APPLICATION",
      commandPayload: savingsApplicationPayload({
        clientId: 1001,
        productId: 201,
        dateFormat: "yyyy-MM-dd",
        locale: "en",
        submittedOnDate: "2026-12-10"
      })
    });

  const run = (adapter, overrides = {}) =>
    executePendingOperations(pool, adapter, {
      tenantId: TENANT,
      workerId: "worker-a",
      batchLimit: 10,
      leaseMs: 60_000,
      ...overrides
    });

  async function operationRow(operationId) {
    const { rows } = await pool.query(`SELECT * FROM operation WHERE id = $1`, [operationId]);
    return rows[0];
  }

  async function requestRow(requestId) {
    const { rows } = await pool.query(`SELECT * FROM operational_request WHERE id = $1`, [requestId]);
    return rows[0];
  }

  it("approval creates exactly one PENDING operation with evidence in the same transaction", async () => {
    const { requestId, operationId } = await phoneChange();
    assert.match(operationId, /^[0-9a-f-]{36}$/);
    assert.notEqual(operationId, requestId);

    const op = await operationRow(operationId);
    assert.equal(op.status, "PENDING");
    assert.equal(op.operation_type, "cba.client.change_phone");
    assert.equal(op.attempt_count, 0);
    assert.equal((await requestRow(requestId)).outcome_status, "PENDING");

    const audit = await pool.query(
      `SELECT count(*)::int AS n FROM audit_event WHERE action = 'operation.execution.created' AND resource_id = $1`,
      [operationId]
    );
    assert.equal(audit.rows[0].n, 1);
    const outbox = await pool.query(
      `SELECT count(*)::int AS n FROM outbox_event WHERE event_type = 'operation.execution.created' AND aggregate_id = $1`,
      [operationId]
    );
    assert.equal(outbox.rows[0].n, 1);
  });

  it("a second approval of the same request creates no second operation", async () => {
    const { requestId } = await phoneChange();
    const again = await service.approve(
      principal(CHECKER, ["workflow.approve"]),
      TENANT,
      requestId,
      { requestType: "PHONE_CHANGE", expectedVersion: 1, decisionNote: "Again", correlationId: null },
      idem("request.approve", T_APPROVE)
    );
    assert.equal(again.ok, false);
    const { rows } = await pool.query(`SELECT count(*)::int AS n FROM operation WHERE request_id = $1`, [requestId]);
    assert.equal(rows[0].n, 1);
  });

  it("a command sent as another request type changes nothing, even with a used key", async () => {
    const created = await service.create(
      principal(MAKER, ["request.create"]),
      TENANT,
      { customerId: "1001", newPhone: PHONE, requestType: "PHONE_CHANGE", reasonCode: "R", evidenceReference: "E" },
      idem("request.create", T_CREATE)
    );
    const requestId = created.state.requestId;
    const checker = principal(CHECKER, ["workflow.approve", "request.assign"]);
    const attempts = {
      approve: [checker, { decisionNote: "n" }],
      reject: [checker, { decisionNote: "n" }],
      assign: [checker, { assigneeSubject: CHECKER }],
      withdraw: [principal(MAKER, []), {}]
    };
    for (const requestType of ["SAVINGS_APPLICATION", "ONBOARDING_CLIENT", undefined]) {
      for (const [action, [who, extra]] of Object.entries(attempts)) {
        const refused = await service[action](
          who, TENANT, requestId, { requestType, expectedVersion: 0, ...extra }, idem(`request.${action}`, T_APPROVE)
        );
        assert.equal(refused.ok, false, `${action} as ${requestType}`);
        assert.equal(refused.error.error.code, "not_found");
      }
    }
    const { rows } = await pool.query(
      `SELECT status, version, (SELECT count(*)::int FROM operation WHERE request_id = $1) AS operations
         FROM operational_request WHERE id = $1`,
      [requestId]
    );
    assert.deepEqual(rows[0], { status: "PENDING_APPROVAL", version: 0, operations: 0 });

    const key = idem("request.approve", T_APPROVE);
    const input = { requestType: "PHONE_CHANGE", expectedVersion: 0, decisionNote: "ok", correlationId: null };
    assert.equal((await service.approve(checker, TENANT, requestId, input, key)).ok, true);
    const replay = await service.approve(checker, TENANT, requestId, { ...input, requestType: "SAVINGS_APPLICATION" }, key);
    assert.equal(replay.ok, false, "a replayed key must not get past the type check");
  });

  it("the database refuses a second live operation for one request", async () => {
    const { requestId } = await phoneChange();
    await assert.rejects(
      pool.query(
        `INSERT INTO operation (id, tenant_id, request_id, operation_type, status)
         VALUES ('44444444-0000-0000-0000-000000000001', $1, $2, 'cba.client.change_phone', 'PENDING')`,
        [TENANT, requestId]
      ),
      (error) => error.code === "23505" && error.constraint === "operation_one_live_per_request_key"
    );
  });

  it("a replayed approval returns the same operation id", async () => {
    const created = await service.create(
      principal(MAKER, ["request.create"]),
      TENANT,
      { customerId: "1001", newPhone: PHONE, requestType: "PHONE_CHANGE", reasonCode: "R", evidenceReference: "E" },
      idem("request.create", T_CREATE)
    );
    const key = idem("request.approve", T_APPROVE);
    const input = { requestType: "PHONE_CHANGE", expectedVersion: 0, decisionNote: "Synthetic approval", correlationId: null };
    const first = await service.approve(principal(CHECKER, ["workflow.approve"]), TENANT, created.state.requestId, input, key);
    const replay = await service.approve(principal(CHECKER, ["workflow.approve"]), TENANT, created.state.requestId, input, key);
    assert.equal(replay.ok, true);
    assert.equal(replay.replayed, true);
    assert.equal(replay.operationId, first.operationId);
  });

  it("executes an approved phone change once and records SUCCEEDED", async () => {
    const { requestId, operationId } = await phoneChange();
    const { adapter, calls } = fakeAdapter({
      changePhone: async (p) => ({ clientId: p.clientId, mobileNo: p.mobileNo, status: "SUCCEEDED", source })
    });

    const summary = await run(adapter);
    assert.deepEqual(summary, { recovered: 0, claimed: 1, succeeded: 1, failed: 0, unknown: 0, lostClaims: 0 });
    assert.equal(calls.length, 1);
    assert.deepEqual(calls[0].params, { tenantId: TENANT, clientId: "1001", mobileNo: PHONE });

    const op = await operationRow(operationId);
    assert.equal(op.status, "SUCCEEDED");
    assert.equal(op.attempt_count, 1);
    assert.equal(op.claimed_by, "worker-a");
    assert.equal(op.external_reference, "1001");
    assert.ok(op.completed_at);
    assert.equal((await requestRow(requestId)).outcome_status, "SUCCEEDED");

    // A second batch finds nothing to do.
    const again = await run(adapter);
    assert.equal(again.claimed, 0);
    assert.equal(calls.length, 1);
  });

  it("onboarding success links the confirmed client and sets the customer reference", async () => {
    const { requestId, operationId } = await onboarding();
    const { adapter, calls } = fakeAdapter({
      createClient: async () => ({ clientId: "5001", status: "SUCCEEDED", source })
    });

    await run(adapter);
    assert.equal(calls[0].params.lastname, SURNAME);
    assert.equal(calls[0].params.officeId, 1);

    assert.equal((await operationRow(operationId)).status, "SUCCEEDED");
    const request = await requestRow(requestId);
    assert.equal(request.customer_reference, "5001");
    const link = await pool.query(
      `SELECT source_system, source_entity_type, source_entity_id FROM external_link WHERE local_entity_id = $1`,
      [requestId]
    );
    assert.deepEqual(link.rows, [{ source_system: "fineract", source_entity_type: "client", source_entity_id: "5001" }]);
  });

  it("savings success links the confirmed savings application", async () => {
    const { requestId } = await savings();
    const { adapter, calls } = fakeAdapter({
      createSavingsApplication: async () => ({ savingsId: "7001", status: "SUCCEEDED", source })
    });

    await run(adapter);
    assert.deepEqual(calls[0].params, {
      tenantId: TENANT,
      clientId: 1001,
      productId: 201,
      dateFormat: "yyyy-MM-dd",
      locale: "en",
      submittedOnDate: "2026-12-10"
    });
    const link = await pool.query(
      `SELECT source_entity_type, source_entity_id FROM external_link WHERE local_entity_id = $1`,
      [requestId]
    );
    assert.deepEqual(link.rows, [{ source_entity_type: "savings_account", source_entity_id: "7001" }]);
  });

  it("a definite CBA rejection is FAILED with its neutral type", async () => {
    const { requestId, operationId } = await phoneChange();
    const { adapter } = fakeAdapter({
      changePhone: async () => {
        throw adapterError("validation");
      }
    });

    const summary = await run(adapter);
    assert.equal(summary.failed, 1);
    const op = await operationRow(operationId);
    assert.equal(op.status, "FAILED");
    assert.equal(op.failure_type, "validation");
    assert.equal((await requestRow(requestId)).outcome_status, "FAILED");
  });

  for (const type of ["transport_error", "server_error", "rate_limited", "unknown"]) {
    it(`an ambiguous ${type} is UNKNOWN and is never retried`, async () => {
      const { operationId } = await onboarding();
      const { adapter, calls } = fakeAdapter({
        createClient: async () => {
          throw adapterError(type);
        }
      });

      await run(adapter);
      await run(adapter);
      assert.equal(calls.length, 1);
      const op = await operationRow(operationId);
      assert.equal(op.status, "UNKNOWN");
      assert.equal(op.failure_type, type);
      const links = await pool.query(`SELECT count(*)::int AS n FROM external_link`);
      assert.equal(links.rows[0].n, 0);
    });
  }

  it("an adapter UNKNOWN or PENDING result is UNKNOWN for TOVARYN", async () => {
    const first = await phoneChange();
    const { adapter } = fakeAdapter({
      changePhone: async (p) => ({ clientId: p.clientId, mobileNo: p.mobileNo, status: "PENDING", source })
    });
    await run(adapter);
    const op = await operationRow(first.operationId);
    assert.equal(op.status, "UNKNOWN");
    assert.equal(op.failure_type, "pending_confirmation");
  });

  it("an abandoned claim becomes UNKNOWN after the lease without a second adapter call", async () => {
    const { requestId, operationId } = await phoneChange();
    // Simulate a worker that claimed and died before recording an outcome.
    await pool.query(
      `UPDATE operation SET status = 'RUNNING', attempt_count = 1, claimed_by = 'worker-dead',
              claimed_at = '2026-12-10T09:06:00Z', started_at = '2026-12-10T09:06:00Z'
        WHERE id = $1`,
      [operationId]
    );
    const { adapter, calls } = fakeAdapter({});

    const early = await run(adapter, { now: () => new Date("2026-12-10T09:06:30Z") });
    assert.equal(early.recovered, 0);
    assert.equal((await operationRow(operationId)).status, "RUNNING");

    const late = await run(adapter, { now: () => new Date("2026-12-10T09:07:01Z") });
    assert.equal(late.recovered, 1);
    assert.equal(calls.length, 0);
    const op = await operationRow(operationId);
    assert.equal(op.status, "UNKNOWN");
    assert.equal(op.failure_type, "lease_expired");
    assert.equal((await requestRow(requestId)).outcome_status, "UNKNOWN");
  });

  it("two concurrent workers execute one operation exactly once", async () => {
    const { operationId } = await savings();
    let release;
    const gate = new Promise((resolve) => {
      release = resolve;
    });
    const { adapter, calls } = fakeAdapter({
      createSavingsApplication: async () => {
        await gate;
        return { savingsId: "7002", status: "SUCCEEDED", source };
      }
    });

    const a = run(adapter, { workerId: "worker-a" });
    const b = run(adapter, { workerId: "worker-b" });
    await new Promise((resolve) => setTimeout(resolve, 200));
    release();
    const [sa, sb] = await Promise.all([a, b]);

    assert.equal(calls.length, 1);
    assert.equal(sa.claimed + sb.claimed, 1);
    assert.equal((await operationRow(operationId)).status, "SUCCEEDED");
  });

  it("a worker for another tenant does not execute this tenant's operations", async () => {
    const { operationId } = await phoneChange();
    const { adapter, calls } = fakeAdapter({});
    const summary = await run(adapter, { tenantId: OTHER_TENANT });
    assert.equal(summary.claimed, 0);
    assert.equal(calls.length, 0);
    assert.equal((await operationRow(operationId)).status, "PENDING");
  });

  it("a request with no stored command fails without calling the adapter", async () => {
    const { requestId, operationId } = await phoneChange();
    await pool.query(`UPDATE operational_request SET command_payload = NULL WHERE id = $1`, [requestId]);
    const { adapter, calls } = fakeAdapter({});

    await run(adapter);
    assert.equal(calls.length, 0);
    const op = await operationRow(operationId);
    assert.equal(op.status, "FAILED");
    assert.equal(op.failure_type, "missing_command");
  });

  it("does not overwrite an outcome when the claim was recovered during the call", async () => {
    const { operationId } = await phoneChange();
    const { adapter } = fakeAdapter({
      changePhone: async (p) => {
        // Another worker's recovery wins while this call is in flight.
        await pool.query(
          `UPDATE operation SET status = 'UNKNOWN', failure_type = 'lease_expired' WHERE id = $1`,
          [operationId]
        );
        return { clientId: p.clientId, mobileNo: p.mobileNo, status: "SUCCEEDED", source };
      }
    });

    const summary = await run(adapter);
    assert.equal(summary.lostClaims, 1);
    const op = await operationRow(operationId);
    assert.equal(op.status, "UNKNOWN");
    assert.equal(op.failure_type, "lease_expired");
  });

  it("a CBA client already linked to another request is UNKNOWN for operator review", async () => {
    const first = await onboarding("Alpha");
    const second = await onboarding("Beta");
    const { adapter } = fakeAdapter({
      createClient: async () => ({ clientId: "5005", status: "SUCCEEDED", source })
    });

    await run(adapter);
    // Both share a creation time, so either may execute first.
    const ops = [await operationRow(first.operationId), await operationRow(second.operationId)];
    const winner = ops.find((op) => op.status === "SUCCEEDED");
    const loser = ops.find((op) => op.status === "UNKNOWN");
    assert.ok(winner && loser, JSON.stringify(ops.map((op) => op.status)));
    assert.equal(loser.failure_type, "external_link_conflict");
    const links = await pool.query(`SELECT local_entity_id FROM external_link`);
    assert.deepEqual(links.rows, [{ local_entity_id: winner.request_id }]);
  });

  it("never copies the stored command into audit or outbox evidence", async () => {
    await phoneChange();
    await onboarding();
    const { adapter } = fakeAdapter({
      changePhone: async (p) => ({ clientId: p.clientId, mobileNo: p.mobileNo, status: "SUCCEEDED", source }),
      createClient: async () => ({ clientId: "5009", status: "SUCCEEDED", source })
    });
    await run(adapter);

    const audit = await pool.query(`SELECT before_state, after_state, metadata FROM audit_event`);
    const outbox = await pool.query(`SELECT payload FROM outbox_event`);
    const evidence = JSON.stringify([audit.rows, outbox.rows]);
    assert.ok(!evidence.includes(PHONE), "phone number leaked into evidence");
    assert.ok(!evidence.includes(SURNAME), "name leaked into evidence");
    assert.ok(!evidence.includes("mobile_no"), "command payload leaked into evidence");
  });

  // ── Execution-time authorization re-check (issue #153) ────────────────────

  const succeedingPhone = () =>
    fakeAdapter({
      changePhone: async (p) => ({ clientId: p.clientId, mobileNo: p.mobileNo, status: "SUCCEEDED", source })
    });

  async function expectRefused(operationId, requestId, adapterCalls, failureType) {
    const op = await operationRow(operationId);
    assert.equal(op.status, "FAILED");
    assert.equal(op.failure_type, failureType);
    assert.equal(op.attempt_count, 1, "claimed once, never retried");
    assert.equal(adapterCalls.length, 0, "nothing was sent to the CBA");
    assert.equal((await requestRow(requestId)).outcome_status, "FAILED");
    const audit = await pool.query(
      `SELECT after_state FROM audit_event WHERE resource_id = $1 AND action = 'operation.execution.failed'`,
      [operationId]
    );
    assert.equal(audit.rows[0]?.after_state?.failure_type, failureType);
  }

  /** An approval written straight to the tables, bypassing the API and its audit. */
  async function forgeApproval(deciderStaffId) {
    const created = await service.create(
      principal(MAKER, ["request.create"]),
      TENANT,
      { reasonCode: "SYNTHETIC", evidenceReference: "EVID-SYN-1", correlationId: null, customerId: "1001", newPhone: PHONE, requestType: "PHONE_CHANGE" },
      idem("request.create", T_CREATE)
    );
    assert.equal(created.ok, true);
    const requestId = created.state.requestId;
    await pool.query(
      `UPDATE operational_request SET status = 'APPROVED', decided_by = $2, decided_at = $3 WHERE id = $1`,
      [requestId, deciderStaffId, T_APPROVE]
    );
    const operationId = "33333333-0000-0000-0000-000000000001";
    await pool.query(
      `INSERT INTO operation (id, tenant_id, request_id, operation_type, status, attempt_count, created_at, updated_at)
       VALUES ($1, $2, $3, 'cba.client.change_phone', 'PENDING', 0, $4, $4)`,
      [operationId, TENANT, requestId, T_APPROVE]
    );
    return { requestId, operationId };
  }

  it("a checker disabled after approving stops the execution before any CBA call", async () => {
    const { requestId, operationId } = await phoneChange();
    await pool.query(`UPDATE staff_user SET status = 'DISABLED' WHERE external_subject = $1`, [CHECKER]);
    const { adapter, calls } = succeedingPhone();
    const summary = await run(adapter);
    assert.equal(summary.failed, 1);
    await expectRefused(operationId, requestId, calls, "authorization_actor_inactive");
  });

  it("a disabled maker stops the execution too", async () => {
    const { requestId, operationId } = await phoneChange();
    await pool.query(`UPDATE staff_user SET status = 'DISABLED' WHERE external_subject = $1`, [MAKER]);
    const { adapter, calls } = succeedingPhone();
    await run(adapter);
    await expectRefused(operationId, requestId, calls, "authorization_actor_inactive");
  });

  it("an approval written without the API's audit evidence is not executed", async () => {
    const { requestId, operationId } = await forgeApproval("22222222-0000-0000-0000-000000000002");
    const { adapter, calls } = succeedingPhone();
    await run(adapter);
    await expectRefused(operationId, requestId, calls, "authorization_evidence_missing");
  });

  it("a forged self-approval is not executed", async () => {
    const { requestId, operationId } = await forgeApproval("22222222-0000-0000-0000-000000000001");
    const { adapter, calls } = succeedingPhone();
    await run(adapter);
    await expectRefused(operationId, requestId, calls, "authorization_self_approval");
  });

  it("an approval with no recorded checker is not executed", async () => {
    const { requestId, operationId } = await forgeApproval(null);
    const { adapter, calls } = succeedingPhone();
    await run(adapter);
    await expectRefused(operationId, requestId, calls, "authorization_approval_missing");
  });

  it("an operation whose type no longer matches its request is not executed", async () => {
    const { requestId, operationId } = await phoneChange();
    await pool.query(`UPDATE operation SET operation_type = 'cba.client.create' WHERE id = $1`, [operationId]);
    const { adapter, calls } = fakeAdapter({});
    await run(adapter);
    await expectRefused(operationId, requestId, calls, "authorization_operation_type_mismatch");
  });

  it("a checker in another tenant with the same staff id does not count", async () => {
    const { requestId, operationId } = await phoneChange();
    // Move the checker row to the other tenant: the request's tenant no longer has it.
    await pool.query(`UPDATE staff_user SET tenant_id = $2 WHERE external_subject = $1`, [CHECKER, OTHER_TENANT]);
    const { adapter, calls } = succeedingPhone();
    await run(adapter);
    await expectRefused(operationId, requestId, calls, "authorization_approval_missing");
  });
});
