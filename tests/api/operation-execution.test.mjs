// Pure approval→execution rules and worker configuration (issue #126).

import test from "node:test";
import assert from "node:assert/strict";

import {
  classifyAdapterError,
  classifyAdapterStatus,
  evaluateExecutionAuthorization,
  OPERATION_TYPE,
  onboardingClientPayload,
  parseStoredCommand,
  phoneChangePayload,
  savingsApplicationPayload
} from "../../apps/api/src/domain/operation-execution.ts";
import {
  OperationExecutionWorkerConfigError,
  parseOperationExecutionWorkerConfig
} from "../../apps/api/src/worker/operation-execution-worker-config.ts";

const TENANT = "11111111-1111-1111-1111-111111111111";

test("definite CBA rejections are FAILED; everything else is UNKNOWN", () => {
  for (const type of ["validation", "authentication", "authorization", "not_found", "conflict"]) {
    assert.deepEqual(classifyAdapterError({ type }), { status: "FAILED", failureType: type });
  }
  for (const type of ["transport_error", "server_error", "rate_limited", "unknown"]) {
    assert.deepEqual(classifyAdapterError({ type }), { status: "UNKNOWN", failureType: type });
  }
});

test("an error without a recognisable neutral type is UNKNOWN, never FAILED", () => {
  assert.deepEqual(classifyAdapterError(new Error("boom")), { status: "UNKNOWN", failureType: "unknown" });
  assert.deepEqual(classifyAdapterError(null), { status: "UNKNOWN", failureType: "unknown" });
  // A vendor message must not become the stored failure type.
  assert.deepEqual(classifyAdapterError({ type: "Vendor said: no!" }), { status: "UNKNOWN", failureType: "unknown" });
});

test("adapter PENDING is not final success", () => {
  assert.deepEqual(classifyAdapterStatus("SUCCEEDED"), { status: "SUCCEEDED", failureType: null });
  assert.deepEqual(classifyAdapterStatus("FAILED"), { status: "FAILED", failureType: "rejected" });
  assert.equal(classifyAdapterStatus("PENDING").status, "UNKNOWN");
  assert.equal(classifyAdapterStatus("UNKNOWN").status, "UNKNOWN");
});

test("every executable request type maps to a neutral operation type", () => {
  assert.deepEqual(OPERATION_TYPE, {
    PHONE_CHANGE: "cba.client.change_phone",
    ONBOARDING_CLIENT: "cba.client.create",
    SAVINGS_APPLICATION: "cba.savings_application.create"
  });
});

test("stored commands round-trip through their payload builders", () => {
  assert.deepEqual(parseStoredCommand("PHONE_CHANGE", "1001", phoneChangePayload("+2348000000001")), {
    ok: true,
    command: { kind: "PHONE_CHANGE", clientId: "1001", mobileNo: "+2348000000001" }
  });

  const onboarding = {
    firstname: "Ada",
    lastname: "Syntheticson",
    active: true,
    officeId: 1,
    legalFormId: 1,
    dateFormat: "dd MM yyyy",
    activationDate: "10 12 2026",
    locale: "en"
  };
  assert.deepEqual(parseStoredCommand("ONBOARDING_CLIENT", null, onboardingClientPayload(onboarding)), {
    ok: true,
    command: { kind: "ONBOARDING_CLIENT", ...onboarding }
  });

  const savings = { clientId: 1001, productId: 201, dateFormat: "yyyy-MM-dd", locale: "en", submittedOnDate: "2026-12-10" };
  assert.deepEqual(parseStoredCommand("SAVINGS_APPLICATION", "1001", savingsApplicationPayload(savings)), {
    ok: true,
    command: { kind: "SAVINGS_APPLICATION", ...savings }
  });
});

test("a missing, malformed or unsupported command is refused, not guessed", () => {
  assert.deepEqual(parseStoredCommand("PHONE_CHANGE", "1001", null), { ok: false, failureType: "missing_command" });
  assert.deepEqual(parseStoredCommand("PHONE_CHANGE", "1001", []), { ok: false, failureType: "invalid_command" });
  assert.deepEqual(parseStoredCommand("PHONE_CHANGE", null, { mobile_no: "+234" }), {
    ok: false,
    failureType: "invalid_command"
  });
  assert.deepEqual(parseStoredCommand("PHONE_CHANGE", "1001", { mobile_no: "  " }), {
    ok: false,
    failureType: "invalid_command"
  });
  assert.deepEqual(
    parseStoredCommand("SAVINGS_APPLICATION", "1001", { ...savingsApplicationPayload({ clientId: 1, productId: 2, dateFormat: "x", locale: "en", submittedOnDate: "d" }), product_id: "2" }),
    { ok: false, failureType: "invalid_command" }
  );
  assert.deepEqual(
    parseStoredCommand("ONBOARDING_CLIENT", null, { firstname: "A", lastname: "B" }),
    { ok: false, failureType: "invalid_command" }
  );
  assert.deepEqual(parseStoredCommand("CUSTOMER_COMPLAINT", null, {}), {
    ok: false,
    failureType: "unsupported_request_type"
  });
});

const baseEnv = {
  DATABASE_URL: "postgres://user@127.0.0.1:5432/tovaryn",
  OPERATION_EXECUTION_TENANT_ID: TENANT,
  CBA_ADAPTER: "fineract"
};

test("worker config applies safe defaults", () => {
  const config = parseOperationExecutionWorkerConfig(baseEnv, { hostname: "host a", pid: 7 });
  assert.deepEqual(config, {
    databaseUrl: baseEnv.DATABASE_URL,
    tenantId: TENANT,
    adapterId: "fineract",
    workerId: "operation-execution-host-a-7",
    pollIntervalMs: 5_000,
    batchLimit: 10,
    leaseMs: 300_000,
    once: false
  });
});

test("worker config refuses to start without a tenant, adapter or database", () => {
  const cases = [
    { ...baseEnv, DATABASE_URL: undefined },
    { ...baseEnv, DATABASE_URL: "mysql://x" },
    { ...baseEnv, OPERATION_EXECUTION_TENANT_ID: undefined },
    { ...baseEnv, OPERATION_EXECUTION_TENANT_ID: "tenant-1" },
    { ...baseEnv, CBA_ADAPTER: undefined },
    { ...baseEnv, CBA_ADAPTER: "../evil" },
    { ...baseEnv, OPERATION_EXECUTION_WORKER_ID: "bad id!" },
    { ...baseEnv, OPERATION_EXECUTION_LEASE_MS: "1000" },
    { ...baseEnv, OPERATION_EXECUTION_WORKER_BATCH: "0" },
    { ...baseEnv, OPERATION_EXECUTION_WORKER_ONCE: "maybe" }
  ];
  for (const env of cases) {
    assert.throws(() => parseOperationExecutionWorkerConfig(env), OperationExecutionWorkerConfigError, JSON.stringify(env));
  }
});

// ── Execution-time authorization re-check (issue #153) ──────────────────────

const authorizedFacts = (overrides = {}) => ({
  requestType: "PHONE_CHANGE",
  operationType: "cba.client.change_phone",
  makerStaffId: "staff-maker",
  makerSubject: "user:maker",
  makerStatus: "ACTIVE",
  checkerStaffId: "staff-checker",
  checkerSubject: "user:checker",
  checkerStatus: "ACTIVE",
  decidedAt: "2026-12-13T09:00:00.000Z",
  approvalAudited: true,
  operationAudited: true,
  ...overrides
});

test("a recorded, audited approval by a different active checker passes", () => {
  assert.deepEqual(evaluateExecutionAuthorization(authorizedFacts()), { ok: true });
  for (const [requestType, operationType] of Object.entries(OPERATION_TYPE)) {
    assert.deepEqual(evaluateExecutionAuthorization(authorizedFacts({ requestType, operationType })), { ok: true });
  }
});

test("each broken approval fact fails with its own neutral code", () => {
  const cases = [
    [{ operationType: "cba.client.create" }, "authorization_operation_type_mismatch"],
    [{ requestType: "UNKNOWN_TYPE" }, "authorization_operation_type_mismatch"],
    [{ checkerStaffId: null }, "authorization_approval_missing"],
    [{ checkerSubject: null }, "authorization_approval_missing"],
    [{ decidedAt: null }, "authorization_approval_missing"],
    [{ checkerStaffId: "staff-maker" }, "authorization_self_approval"],
    [{ checkerSubject: "user:maker" }, "authorization_self_approval"],
    [{ makerStaffId: null }, "authorization_self_approval"],
    [{ checkerStatus: "DISABLED" }, "authorization_actor_inactive"],
    [{ makerStatus: "DISABLED" }, "authorization_actor_inactive"],
    [{ makerStatus: null }, "authorization_actor_inactive"],
    [{ approvalAudited: false }, "authorization_evidence_missing"],
    [{ operationAudited: false }, "authorization_evidence_missing"]
  ];
  for (const [overrides, failureType] of cases) {
    assert.deepEqual(
      evaluateExecutionAuthorization(authorizedFacts(overrides)),
      { ok: false, failureType },
      JSON.stringify(overrides)
    );
    assert.match(failureType, /^[a-z][a-z0-9_]{0,63}$/, "fits the operation.failure_type check");
  }
});
