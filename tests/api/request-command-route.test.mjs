// Withdrawal API boundary (ticket B04a.2).
//
// The command service is faked, so these tests are about the boundary:
// authentication without a static permission, tenant context, allowlisted body,
// required Idempotency-Key, fingerprint normalization, correlation propagation
// and error-envelope mapping. Transactions and durable evidence are covered in
// tests/db/request-command-service.test.mjs.

import test from "node:test";
import assert from "node:assert/strict";

import { createApp } from "../../apps/api/src/app.ts";
import { requestFingerprint } from "../../apps/api/src/domain/idempotency.ts";

const TENANT = "11111111-1111-1111-1111-111111111111";
const REQUEST_ID = "22222222-0000-0000-0000-000000000002";
const OPERATION_ID = "33333333-0000-0000-0000-000000000003";
const AT = "2026-10-19T10:00:00.000Z";
const KEY = "withdraw-key-0001";

const silentLogger = { info: () => {}, warn: () => {}, error: () => {} };

function principal(overrides = {}) {
  return {
    subject: "staff-maker-1",
    clientId: "tovaryn-web",
    tenantId: TENANT,
    branchIds: [],
    roles: [],
    // Deliberately empty: withdrawal is maker/object controlled.
    permissions: [],
    expiresAt: Math.floor(Date.now() / 1000) + 300,
    kind: "staff",
    ...overrides
  };
}

function state(overrides = {}) {
  return {
    requestId: REQUEST_ID,
    tenantId: TENANT,
    branchId: null,
    status: "CANCELLED",
    version: 1,
    makerSubject: "staff-maker-1",
    assigneeSubject: null,
    createdAt: AT,
    updatedAt: AT,
    slaDueAt: null,
    decidedAt: AT,
    decidedBy: "staff-maker-1",
    decisionNote: "changed my mind",
    outcomeStatus: "NOT_ATTEMPTED",
    ...overrides
  };
}

function fakeService(overrides = {}) {
  const calls = { withdraw: [], assign: [], reject: [], create: [], approve: [] };
  const service = {
    create: async (...args) => {
      calls.create.push(args);
      return (
        overrides.create ?? {
          ok: true,
          state: {
            requestId: REQUEST_ID,
            status: "PENDING_APPROVAL",
            createdAt: AT
          },
          replayed: false
        }
      );
    },
    withdraw: async (...args) => {
      calls.withdraw.push(args);
      return overrides.withdraw ?? { ok: true, state: state(), replayed: false };
    },
    assign: async (...args) => {
      calls.assign.push(args);
      return (
        overrides.assign ?? {
          ok: true,
          state: state({ status: "PENDING_APPROVAL", assigneeSubject: "user:checker-2" }),
          replayed: false
        }
      );
    },
    reject: async (...args) => {
      calls.reject.push(args);
      return (
        overrides.reject ?? {
          ok: true,
          state: state({
            status: "REJECTED",
            decidedBy: "staff-checker-1",
            decisionNote: "Invalid documents",
            version: 2
          }),
          replayed: false
        }
      );
    },
    approve: async (...args) => {
      calls.approve.push(args);
      return (
        overrides.approve ?? {
          ok: true,
          state: state({
            status: "APPROVED",
            decidedBy: "staff-checker-1",
            decisionNote: "Verified against ID document",
            version: 2
          }),
          replayed: false,
          operationId: OPERATION_ID
        }
      );
    }
  };
  return { service, calls };
}

async function withServer(service, verifier, run) {
  const app = createApp({ logger: silentLogger, requestCommands: { verifier, service } });
  const server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  const { port } = server.address();
  try {
    await run(`http://127.0.0.1:${port}`);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

const withdrawUrl = (base, id = REQUEST_ID) =>
  `${base}/api/v1/phone-change-requests/${id}/withdraw`;

const assignUrl = (base, id = REQUEST_ID) =>
  `${base}/api/v1/phone-change-requests/${id}/assign`;

const rejectUrl = (base, id = REQUEST_ID) =>
  `${base}/api/v1/phone-change-requests/${id}/reject`;

const approveUrl = (base, id = REQUEST_ID) =>
  `${base}/api/v1/phone-change-requests/${id}/approve`;

const createUrl = (base, customerId = "cust-1") =>
  `${base}/api/v1/customers/${customerId}/phone-change-requests`;

function auth(key = KEY, correlation = "corr_withdraw-1") {
  const headers = {
    authorization: "Bearer test-token",
    "x-correlation-id": correlation
  };
  if (key !== null) headers["idempotency-key"] = key;
  return headers;
}

const body = (overrides = {}) => ({ expected_version: 0, ...overrides });

// ── Authentication and tenant context ───────────────────────────────────────

test("an unauthenticated withdrawal is refused before the service", async () => {
  const { service, calls } = fakeService();
  const verifier = { verify: async () => principal() };

  await withServer(service, verifier, async (base) => {
    const res = await fetch(withdrawUrl(base), {
      method: "POST",
      headers: { "content-type": "application/json", "idempotency-key": KEY },
      body: JSON.stringify(body())
    });
    assert.equal(res.status, 401);
    assert.equal((await res.json()).error.code, "BANKOS_AUTH_INVALID_TOKEN");
  });

  assert.equal(calls.withdraw.length, 0);
});

test("withdrawal needs no static permission; the maker rule is the control", async () => {
  const { service, calls } = fakeService();
  const verifier = { verify: async () => principal({ permissions: [] }) };

  await withServer(service, verifier, async (base) => {
    const res = await fetch(withdrawUrl(base), {
      method: "POST",
      headers: { ...auth(), "content-type": "application/json" },
      body: JSON.stringify(body())
    });
    assert.equal(res.status, 200);
    assert.equal((await res.json()).status, "CANCELLED");
  });

  assert.equal(calls.withdraw.length, 1);
});

test("a tenant-less principal cannot withdraw", async () => {
  const { service, calls } = fakeService();
  const verifier = {
    verify: async () => principal({ tenantId: null, permissions: ["platform.cross_tenant"] })
  };

  await withServer(service, verifier, async (base) => {
    const res = await fetch(withdrawUrl(base), {
      method: "POST",
      headers: { ...auth(), "content-type": "application/json" },
      body: JSON.stringify(body())
    });
    assert.equal(res.status, 403);
    const error = (await res.json()).error;
    assert.equal(error.code, "BANKOS_AUTH_TENANT_MISMATCH");
    assert.match(error.message, /tenant context/i);
  });

  assert.equal(calls.withdraw.length, 0);
});

test("a malformed request id is a validation error before the service", async () => {
  const { service, calls } = fakeService();
  const verifier = { verify: async () => principal() };

  await withServer(service, verifier, async (base) => {
    const res = await fetch(withdrawUrl(base, "not-a-uuid"), {
      method: "POST",
      headers: { ...auth(), "content-type": "application/json" },
      body: JSON.stringify(body())
    });
    assert.equal(res.status, 400);
    assert.equal((await res.json()).error.details[0].field, "requestId");
  });

  assert.equal(calls.withdraw.length, 0);
});

// ── Idempotency header ──────────────────────────────────────────────────────

test("withdrawal requires an Idempotency-Key before the service", async () => {
  const { service, calls } = fakeService();
  const verifier = { verify: async () => principal() };

  await withServer(service, verifier, async (base) => {
    const res = await fetch(withdrawUrl(base), {
      method: "POST",
      headers: { ...auth(null), "content-type": "application/json" },
      body: JSON.stringify(body())
    });
    assert.equal(res.status, 400);
    assert.equal((await res.json()).error.code, "BANKOS_IDEMPOTENCY_KEY_REQUIRED");
  });

  assert.equal(calls.withdraw.length, 0);
});

test("an out-of-contract Idempotency-Key is refused before the service", async () => {
  const { service, calls } = fakeService();
  const verifier = { verify: async () => principal() };

  await withServer(service, verifier, async (base) => {
    const res = await fetch(withdrawUrl(base), {
      method: "POST",
      headers: { ...auth("short"), "content-type": "application/json" },
      body: JSON.stringify(body())
    });
    assert.equal(res.status, 400);
    const error = (await res.json()).error;
    assert.equal(error.code, "BANKOS_IDEMPOTENCY_KEY_INVALID");
    assert.equal(error.details[0].field, "Idempotency-Key");
  });

  assert.equal(calls.withdraw.length, 0);
});

// ── Body validation ────────────────────────────────────────────────────────

test("withdrawal rejects body shapes and fields outside the contract", async () => {
  const { service, calls } = fakeService();
  const verifier = { verify: async () => principal() };

  await withServer(service, verifier, async (base) => {
    const cases = [
      { payload: [], field: "body" },
      { payload: { expected_version: 0, extra: true }, field: "extra" },
      { payload: {}, field: "expected_version" },
      { payload: { expected_version: -1 }, field: "expected_version" },
      { payload: { expected_version: 1.5 }, field: "expected_version" },
      { payload: { expected_version: "0" }, field: "expected_version" },
      { payload: { expected_version: 0, reason: 7 }, field: "reason" },
      { payload: { expected_version: 0, reason: null }, field: "reason" },
      { payload: { expected_version: 0, reason: "x".repeat(501) }, field: "reason" }
    ];

    for (const { payload, field } of cases) {
      const res = await fetch(withdrawUrl(base), {
        method: "POST",
        headers: { ...auth(), "content-type": "application/json" },
        body: JSON.stringify(payload)
      });
      assert.equal(res.status, 400, JSON.stringify(payload));
      const error = (await res.json()).error;
      assert.equal(error.code, "BANKOS_VALIDATION_ERROR", JSON.stringify(payload));
      assert.ok(
        error.details.some((detail) => detail.field === field),
        `${JSON.stringify(payload)} did not report ${field}: ${JSON.stringify(error.details)}`
      );
    }
  });

  assert.equal(calls.withdraw.length, 0);
});

// ── Successful command and wire contract ────────────────────────────────────

test("withdrawal normalizes the body, fingerprints it and returns the receipt", async () => {
  const { service, calls } = fakeService();
  const verifier = { verify: async () => principal() };

  await withServer(service, verifier, async (base) => {
    const res = await fetch(withdrawUrl(base), {
      method: "POST",
      headers: { ...auth(KEY, "corr_withdraw-9"), "content-type": "application/json" },
      body: JSON.stringify({ expected_version: 4, reason: "  changed my mind  " })
    });

    assert.equal(res.status, 200);
    assert.equal(res.headers.get("x-correlation-id"), "corr_withdraw-9");
    assert.deepEqual(await res.json(), {
      request_id: REQUEST_ID,
      status: "CANCELLED",
      request_version: 1,
      correlation_id: "corr_withdraw-9"
    });
  });

  assert.equal(calls.withdraw.length, 1);
  const [calledPrincipal, tenantId, requestId, input, idempotency] = calls.withdraw[0];
  assert.equal(calledPrincipal.subject, "staff-maker-1");
  assert.equal(tenantId, TENANT);
  assert.equal(requestId, REQUEST_ID);
  assert.deepEqual(input, {
    requestType: "PHONE_CHANGE",
    expectedVersion: 4,
    reason: "changed my mind",
    correlationId: "corr_withdraw-9"
  });
  assert.equal(idempotency.key, KEY);
  assert.equal(idempotency.operation, "request.withdraw");
  assert.match(idempotency.at, /^\d{4}-\d{2}-\d{2}T/);
  assert.equal(
    idempotency.fingerprint,
    requestFingerprint({
      tenant_id: TENANT,
      request_id: REQUEST_ID,
      expected_version: 4,
      reason: "changed my mind"
    })
  );
});

test("an omitted or blank reason is not sent as a material value", async () => {
  const { service, calls } = fakeService();
  const verifier = { verify: async () => principal() };

  await withServer(service, verifier, async (base) => {
    for (const payload of [{ expected_version: 0 }, { expected_version: 0, reason: "   " }]) {
      const res = await fetch(withdrawUrl(base), {
        method: "POST",
        headers: { ...auth(), "content-type": "application/json" },
        body: JSON.stringify(payload)
      });
      assert.equal(res.status, 200);
    }
  });

  assert.equal(calls.withdraw.length, 2);
  for (const [, , , input, idempotency] of calls.withdraw) {
    assert.equal("reason" in input, false);
    assert.equal(
      idempotency.fingerprint,
      requestFingerprint({
        tenant_id: TENANT,
        request_id: REQUEST_ID,
        expected_version: 0,
        reason: null
      })
    );
  }
});

test("a replay returns the same 200 receipt shape", async () => {
  const { service } = fakeService({
    withdraw: { ok: true, state: state({ version: 3 }), replayed: true }
  });
  const verifier = { verify: async () => principal() };

  await withServer(service, verifier, async (base) => {
    const res = await fetch(withdrawUrl(base), {
      method: "POST",
      headers: { ...auth(), "content-type": "application/json" },
      body: JSON.stringify(body())
    });
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), {
      request_id: REQUEST_ID,
      status: "CANCELLED",
      request_version: 3,
      correlation_id: "corr_withdraw-1"
    });
  });
});

// ── Error mapping ──────────────────────────────────────────────────────────

test("workflow refusals map to the documented error envelope", async () => {
  const cases = [
    [{ code: "not_found", message: "missing" }, 404, "BANKOS_REQUEST_NOT_FOUND"],
    [{ code: "version_conflict", message: "stale" }, 409, "BANKOS_RESOURCE_VERSION_CONFLICT"],
    [{ code: "invalid_transition", message: "cancelled" }, 409, "BANKOS_INVALID_STATE"],
    [{ code: "not_the_maker", message: "not maker" }, 403, "BANKOS_AUTH_PERMISSION_DENIED"],
    [{ code: "tenant_mismatch", message: "other tenant" }, 403, "BANKOS_AUTH_TENANT_MISMATCH"],
    [{ code: "out_of_scope_branch", message: "branch" }, 403, "BANKOS_AUTH_PERMISSION_DENIED"],
    [{ code: "unknown_actor", message: "no staff row" }, 403, "BANKOS_AUTH_PERMISSION_DENIED"]
  ];

  for (const [workflowError, status, code] of cases) {
    const { service } = fakeService({
      withdraw: { ok: false, error: { kind: "workflow", error: workflowError } }
    });
    const verifier = { verify: async () => principal() };

    await withServer(service, verifier, async (base) => {
      const res = await fetch(withdrawUrl(base), {
        method: "POST",
        headers: { ...auth(), "content-type": "application/json" },
        body: JSON.stringify(body())
      });
      assert.equal(res.status, status, workflowError.code);
      assert.equal((await res.json()).error.code, code, workflowError.code);
    });
  }
});

test("idempotency failures map to conflict codes, never a fresh effect", async () => {
  const cases = [
    ["conflict", "BANKOS_IDEMPOTENCY_KEY_REUSED"],
    ["expired", "BANKOS_IDEMPOTENCY_RECORD_EXPIRED"],
    ["in_progress", "BANKOS_INVALID_STATE"],
    ["unknown_outcome", "BANKOS_INVALID_STATE"]
  ];

  for (const [outcome, code] of cases) {
    const { service } = fakeService({
      withdraw: { ok: false, error: { kind: "idempotency", outcome } }
    });
    const verifier = { verify: async () => principal() };

    await withServer(service, verifier, async (base) => {
      const res = await fetch(withdrawUrl(base), {
        method: "POST",
        headers: { ...auth(), "content-type": "application/json" },
        body: JSON.stringify(body())
      });
      assert.equal(res.status, 409, outcome);
      assert.equal((await res.json()).error.code, code, outcome);
    });
  }
});

// ── Assignment route (ticket B04a.3) ────────────────────────────────────────

const assignBody = (overrides = {}) => ({
  expected_version: 0,
  assignee_subject: "user:checker-2",
  ...overrides
});

test("an unauthenticated assignment is refused before the service", async () => {
  const { service, calls } = fakeService();
  const verifier = { verify: async () => principal({ permissions: ["request.assign"] }) };

  await withServer(service, verifier, async (base) => {
    const res = await fetch(assignUrl(base), {
      method: "POST",
      headers: { "content-type": "application/json", "idempotency-key": KEY },
      body: JSON.stringify(assignBody())
    });

    assert.equal(res.status, 401);
    assert.equal((await res.json()).error.code, "BANKOS_AUTH_INVALID_TOKEN");
  });

  assert.equal(calls.assign.length, 0);
});

test("assignment without request.assign permission is 403 forbidden", async () => {
  const { service, calls } = fakeService();
  const verifier = { verify: async () => principal({ permissions: [] }) };

  await withServer(service, verifier, async (base) => {
    const res = await fetch(assignUrl(base), {
      method: "POST",
      headers: { ...auth(), "content-type": "application/json" },
      body: JSON.stringify(assignBody())
    });

    assert.equal(res.status, 403);
    assert.equal((await res.json()).error.code, "BANKOS_AUTH_PERMISSION_DENIED");
  });

  assert.equal(calls.assign.length, 0);
});

test("assignment requires an Idempotency-Key header", async () => {
  const { service, calls } = fakeService();
  const verifier = { verify: async () => principal({ permissions: ["request.assign"] }) };

  await withServer(service, verifier, async (base) => {
    const res = await fetch(assignUrl(base), {
      method: "POST",
      headers: { ...auth(null), "content-type": "application/json" },
      body: JSON.stringify(assignBody())
    });

    assert.equal(res.status, 400);
    const error = (await res.json()).error;
    assert.equal(error.code, "BANKOS_IDEMPOTENCY_KEY_REQUIRED");
  });

  assert.equal(calls.assign.length, 0);
});

test("assignment rejects body shapes and fields outside the contract", async () => {
  const { service, calls } = fakeService();
  const verifier = { verify: async () => principal({ permissions: ["request.assign"] }) };

  await withServer(service, verifier, async (base) => {
    const cases = [
      { payload: [], field: "body" },
      { payload: { expected_version: 0, assignee_subject: "user:c1", extra: true }, field: "extra" },
      { payload: { assignee_subject: "user:c1" }, field: "expected_version" },
      { payload: { expected_version: -1, assignee_subject: "user:c1" }, field: "expected_version" },
      { payload: { expected_version: 1.5, assignee_subject: "user:c1" }, field: "expected_version" },
      { payload: { expected_version: "0", assignee_subject: "user:c1" }, field: "expected_version" },
      { payload: { expected_version: 0 }, field: "assignee_subject" },
      { payload: { expected_version: 0, assignee_subject: 123 }, field: "assignee_subject" },
      { payload: { expected_version: 0, assignee_subject: "   " }, field: "assignee_subject" },
      { payload: { expected_version: 0, assignee_subject: "x".repeat(201) }, field: "assignee_subject" }
    ];

    for (const { payload, field } of cases) {
      const res = await fetch(assignUrl(base), {
        method: "POST",
        headers: { ...auth(), "content-type": "application/json" },
        body: JSON.stringify(payload)
      });
      assert.equal(res.status, 400, JSON.stringify(payload));
      const error = (await res.json()).error;
      assert.equal(error.code, "BANKOS_VALIDATION_ERROR", JSON.stringify(payload));
      assert.ok(
        error.details.some((detail) => detail.field === field),
        `${JSON.stringify(payload)} did not report ${field}: ${JSON.stringify(error.details)}`
      );
    }
  });

  assert.equal(calls.assign.length, 0);
});

test("assignment normalizes the body, fingerprints it and returns the receipt", async () => {
  const { service, calls } = fakeService();
  const verifier = { verify: async () => principal({ permissions: ["request.assign"] }) };

  await withServer(service, verifier, async (base) => {
    const res = await fetch(assignUrl(base), {
      method: "POST",
      headers: { ...auth(KEY, "corr_assign-9"), "content-type": "application/json" },
      body: JSON.stringify({ expected_version: 2, assignee_subject: "  user:checker-2  " })
    });

    assert.equal(res.status, 200);
    assert.equal(res.headers.get("x-correlation-id"), "corr_assign-9");
    assert.deepEqual(await res.json(), {
      request_id: REQUEST_ID,
      status: "PENDING_APPROVAL",
      request_version: 1,
      assignee_subject: "user:checker-2",
      correlation_id: "corr_assign-9"
    });
  });

  assert.equal(calls.assign.length, 1);
  const [calledPrincipal, tenantId, requestId, input, idempotency] = calls.assign[0];
  assert.equal(calledPrincipal.subject, "staff-maker-1");
  assert.equal(tenantId, TENANT);
  assert.equal(requestId, REQUEST_ID);
  assert.deepEqual(input, {
    requestType: "PHONE_CHANGE",
    expectedVersion: 2,
    assigneeSubject: "user:checker-2",
    correlationId: "corr_assign-9"
  });
  assert.equal(idempotency.key, KEY);
  assert.equal(idempotency.operation, "request.assign");
  assert.match(idempotency.at, /^\d{4}-\d{2}-\d{2}T/);
  assert.equal(
    idempotency.fingerprint,
    requestFingerprint({
      tenant_id: TENANT,
      request_id: REQUEST_ID,
      expected_version: 2,
      assignee_subject: "user:checker-2"
    })
  );
});

test("a replayed assignment returns the same 200 receipt shape", async () => {
  const { service } = fakeService({
    assign: {
      ok: true,
      state: state({ status: "PENDING_APPROVAL", version: 3, assigneeSubject: "user:checker-2" }),
      replayed: true
    }
  });
  const verifier = { verify: async () => principal({ permissions: ["request.assign"] }) };

  await withServer(service, verifier, async (base) => {
    const res = await fetch(assignUrl(base), {
      method: "POST",
      headers: { ...auth(), "content-type": "application/json" },
      body: JSON.stringify(assignBody())
    });
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), {
      request_id: REQUEST_ID,
      status: "PENDING_APPROVAL",
      request_version: 3,
      assignee_subject: "user:checker-2",
      correlation_id: "corr_withdraw-1"
    });
  });
});

test("assignment workflow refusals map to the documented error envelope", async () => {
  const cases = [
    [{ code: "not_found", message: "missing" }, 404, "BANKOS_REQUEST_NOT_FOUND"],
    [{ code: "version_conflict", message: "stale" }, 409, "BANKOS_RESOURCE_VERSION_CONFLICT"],
    [{ code: "invalid_transition", message: "cancelled" }, 409, "BANKOS_INVALID_STATE"],
    [{ code: "tenant_mismatch", message: "other tenant" }, 403, "BANKOS_AUTH_TENANT_MISMATCH"],
    [{ code: "out_of_scope_branch", message: "branch" }, 403, "BANKOS_AUTH_PERMISSION_DENIED"],
    [{ code: "unknown_actor", message: "no staff row" }, 403, "BANKOS_AUTH_PERMISSION_DENIED"]
  ];

  for (const [workflowError, status, code] of cases) {
    const { service } = fakeService({
      assign: { ok: false, error: { kind: "workflow", error: workflowError } }
    });
    const verifier = { verify: async () => principal({ permissions: ["request.assign"] }) };

    await withServer(service, verifier, async (base) => {
      const res = await fetch(assignUrl(base), {
        method: "POST",
        headers: { ...auth(), "content-type": "application/json" },
        body: JSON.stringify(assignBody())
      });
      assert.equal(res.status, status, workflowError.code);
      assert.equal((await res.json()).error.code, code, workflowError.code);
    });
  }
});

test("assignment idempotency failures map to conflict codes, never a fresh effect", async () => {
  const cases = [
    ["conflict", "BANKOS_IDEMPOTENCY_KEY_REUSED"],
    ["expired", "BANKOS_IDEMPOTENCY_RECORD_EXPIRED"],
    ["in_progress", "BANKOS_INVALID_STATE"],
    ["unknown_outcome", "BANKOS_INVALID_STATE"]
  ];

  for (const [outcome, code] of cases) {
    const { service } = fakeService({
      assign: { ok: false, error: { kind: "idempotency", outcome } }
    });
    const verifier = { verify: async () => principal({ permissions: ["request.assign"] }) };

    await withServer(service, verifier, async (base) => {
      const res = await fetch(assignUrl(base), {
        method: "POST",
        headers: { ...auth(), "content-type": "application/json" },
        body: JSON.stringify(assignBody())
      });
      assert.equal(res.status, 409, outcome);
      assert.equal((await res.json()).error.code, code, outcome);
    });
  }
});

// ── Rejection command route (ticket B04a.4) ─────────────────────────────────

const rejectBody = (overrides = {}) => ({
  expected_version: 0,
  decision_note: "Does not meet policy",
  ...overrides
});

test("an unauthenticated rejection is refused before the service", async () => {
  const { service, calls } = fakeService();
  const verifier = { verify: async () => principal({ permissions: ["workflow.approve"] }) };

  await withServer(service, verifier, async (base) => {
    const res = await fetch(rejectUrl(base), {
      method: "POST",
      headers: { "content-type": "application/json", "idempotency-key": KEY },
      body: JSON.stringify(rejectBody())
    });
    assert.equal(res.status, 401);
    assert.equal((await res.json()).error.code, "BANKOS_AUTH_INVALID_TOKEN");
  });

  assert.equal(calls.reject.length, 0);
});

test("rejection without workflow.approve permission is 403 forbidden", async () => {
  const { service, calls } = fakeService();
  const verifier = { verify: async () => principal({ permissions: ["request.assign"] }) };

  await withServer(service, verifier, async (base) => {
    const res = await fetch(rejectUrl(base), {
      method: "POST",
      headers: { ...auth(), "content-type": "application/json" },
      body: JSON.stringify(rejectBody())
    });
    assert.equal(res.status, 403);
    assert.equal((await res.json()).error.code, "BANKOS_AUTH_PERMISSION_DENIED");
  });

  assert.equal(calls.reject.length, 0);
});

test("rejection requires an Idempotency-Key header", async () => {
  const { service, calls } = fakeService();
  const verifier = { verify: async () => principal({ permissions: ["workflow.approve"] }) };

  await withServer(service, verifier, async (base) => {
    const res = await fetch(rejectUrl(base), {
      method: "POST",
      headers: { ...auth(null), "content-type": "application/json" },
      body: JSON.stringify(rejectBody())
    });
    assert.equal(res.status, 400);
    const error = (await res.json()).error;
    assert.equal(error.code, "BANKOS_IDEMPOTENCY_KEY_REQUIRED");
  });

  assert.equal(calls.reject.length, 0);
});

test("rejection rejects body shapes and fields outside the contract", async () => {
  const { service, calls } = fakeService();
  const verifier = { verify: async () => principal({ permissions: ["workflow.approve"] }) };

  await withServer(service, verifier, async (base) => {
    const cases = [
      { payload: [], field: "body" },
      { payload: { expected_version: 0, decision_note: "valid", extra: true }, field: "extra" },
      { payload: { decision_note: "valid" }, field: "expected_version" },
      { payload: { expected_version: -1, decision_note: "valid" }, field: "expected_version" },
      { payload: { expected_version: 1.5, decision_note: "valid" }, field: "expected_version" },
      { payload: { expected_version: "0", decision_note: "valid" }, field: "expected_version" },
      { payload: { expected_version: 0 }, field: "decision_note" },
      { payload: { expected_version: 0, decision_note: 123 }, field: "decision_note" },
      { payload: { expected_version: 0, decision_note: "   " }, field: "decision_note" },
      { payload: { expected_version: 0, decision_note: "x".repeat(1001) }, field: "decision_note" }
    ];

    for (const { payload, field } of cases) {
      const res = await fetch(rejectUrl(base), {
        method: "POST",
        headers: { ...auth(), "content-type": "application/json" },
        body: JSON.stringify(payload)
      });
      assert.equal(res.status, 400, JSON.stringify(payload));
      const error = (await res.json()).error;
      assert.equal(error.code, "BANKOS_VALIDATION_ERROR", JSON.stringify(payload));
      assert.ok(
        error.details.some((detail) => detail.field === field),
        `${JSON.stringify(payload)} did not report ${field}: ${JSON.stringify(error.details)}`
      );
    }
  });

  assert.equal(calls.reject.length, 0);
});

test("rejection normalizes the body, fingerprints it and returns the receipt", async () => {
  const { service, calls } = fakeService();
  const verifier = { verify: async () => principal({ permissions: ["workflow.approve"] }) };

  await withServer(service, verifier, async (base) => {
    const res = await fetch(rejectUrl(base), {
      method: "POST",
      headers: { ...auth(KEY, "corr_reject-1"), "content-type": "application/json" },
      body: JSON.stringify({ expected_version: 1, decision_note: "  Signature mismatch  " })
    });

    assert.equal(res.status, 200);
    assert.equal(res.headers.get("x-correlation-id"), "corr_reject-1");
    assert.deepEqual(await res.json(), {
      request_id: REQUEST_ID,
      status: "REJECTED",
      request_version: 2,
      correlation_id: "corr_reject-1"
    });
  });

  assert.equal(calls.reject.length, 1);
  const [calledPrincipal, tenantId, requestId, input, idempotency] = calls.reject[0];
  assert.equal(calledPrincipal.subject, "staff-maker-1");
  assert.equal(tenantId, TENANT);
  assert.equal(requestId, REQUEST_ID);
  assert.deepEqual(input, {
    requestType: "PHONE_CHANGE",
    expectedVersion: 1,
    decisionNote: "Signature mismatch",
    correlationId: "corr_reject-1"
  });
  assert.equal(idempotency.key, KEY);
  assert.equal(idempotency.operation, "request.reject");
  assert.match(idempotency.at, /^\d{4}-\d{2}-\d{2}T/);
  assert.equal(
    idempotency.fingerprint,
    requestFingerprint({
      tenant_id: TENANT,
      request_id: REQUEST_ID,
      expected_version: 1,
      decision_note: "Signature mismatch"
    })
  );
});

test("a replayed rejection returns the same 200 receipt shape", async () => {
  const { service } = fakeService({
    reject: {
      ok: true,
      state: state({ status: "REJECTED", decidedBy: "staff-checker-1", decisionNote: "Doc mismatch", version: 2 }),
      replayed: true
    }
  });
  const verifier = { verify: async () => principal({ permissions: ["workflow.approve"] }) };

  await withServer(service, verifier, async (base) => {
    const res = await fetch(rejectUrl(base), {
      method: "POST",
      headers: { ...auth(KEY, "corr_reject-2"), "content-type": "application/json" },
      body: JSON.stringify(rejectBody())
    });

    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), {
      request_id: REQUEST_ID,
      status: "REJECTED",
      request_version: 2,
      correlation_id: "corr_reject-2"
    });
  });
});

test("rejection workflow refusals map to the documented error envelope", async () => {
  const cases = [
    [{ code: "not_found", message: "missing" }, 404, "BANKOS_REQUEST_NOT_FOUND"],
    [{ code: "version_conflict", message: "stale" }, 409, "BANKOS_RESOURCE_VERSION_CONFLICT"],
    [{ code: "invalid_transition", message: "terminal" }, 409, "BANKOS_INVALID_STATE"],
    [{ code: "self_approval_forbidden", message: "maker cannot decide" }, 409, "BANKOS_WORKFLOW_SELF_APPROVAL_FORBIDDEN"],
    [{ code: "decision_note_required", message: "note required" }, 400, "BANKOS_VALIDATION_ERROR"],
    [{ code: "tenant_mismatch", message: "other tenant" }, 403, "BANKOS_AUTH_TENANT_MISMATCH"],
    [{ code: "out_of_scope_branch", message: "branch" }, 403, "BANKOS_AUTH_PERMISSION_DENIED"],
    [{ code: "unknown_actor", message: "no staff row" }, 403, "BANKOS_AUTH_PERMISSION_DENIED"]
  ];

  for (const [workflowError, status, code] of cases) {
    const { service } = fakeService({
      reject: { ok: false, error: { kind: "workflow", error: workflowError } }
    });
    const verifier = { verify: async () => principal({ permissions: ["workflow.approve"] }) };

    await withServer(service, verifier, async (base) => {
      const res = await fetch(rejectUrl(base), {
        method: "POST",
        headers: { ...auth(), "content-type": "application/json" },
        body: JSON.stringify(rejectBody())
      });
      assert.equal(res.status, status, workflowError.code);
      assert.equal((await res.json()).error.code, code, workflowError.code);
    });
  }
});

test("rejection idempotency failures map to conflict codes, never a fresh effect", async () => {
  const cases = [
    ["conflict", "BANKOS_IDEMPOTENCY_KEY_REUSED"],
    ["expired", "BANKOS_IDEMPOTENCY_RECORD_EXPIRED"],
    ["in_progress", "BANKOS_INVALID_STATE"],
    ["unknown_outcome", "BANKOS_INVALID_STATE"]
  ];

  for (const [outcome, code] of cases) {
    const { service } = fakeService({
      reject: { ok: false, error: { kind: "idempotency", outcome } }
    });
    const verifier = { verify: async () => principal({ permissions: ["workflow.approve"] }) };

    await withServer(service, verifier, async (base) => {
      const res = await fetch(rejectUrl(base), {
        method: "POST",
        headers: { ...auth(), "content-type": "application/json" },
        body: JSON.stringify(rejectBody())
      });
      assert.equal(res.status, 409, outcome);
      assert.equal((await res.json()).error.code, code, outcome);
    });
  }
});

// ── Approval command route (ticket B15) ──────────────────────────────────────

const approveBody = (overrides = {}) => ({
  expected_version: 1,
  decision_note: "Verified against ID document",
  ...overrides
});

test("an unauthenticated approval is refused before the service", async () => {
  const { service, calls } = fakeService();
  const verifier = { verify: async () => principal({ permissions: ["workflow.approve"] }) };

  await withServer(service, verifier, async (base) => {
    const res = await fetch(approveUrl(base), {
      method: "POST",
      headers: { "content-type": "application/json", "idempotency-key": KEY },
      body: JSON.stringify(approveBody())
    });
    assert.equal(res.status, 401);
    assert.equal((await res.json()).error.code, "BANKOS_AUTH_INVALID_TOKEN");
  });

  assert.equal(calls.approve.length, 0);
});

test("approval without workflow.approve permission is 403 forbidden", async () => {
  const { service, calls } = fakeService();
  const verifier = { verify: async () => principal({ permissions: ["request.assign"] }) };

  await withServer(service, verifier, async (base) => {
    const res = await fetch(approveUrl(base), {
      method: "POST",
      headers: { ...auth(), "content-type": "application/json" },
      body: JSON.stringify(approveBody())
    });
    assert.equal(res.status, 403);
    assert.equal((await res.json()).error.code, "BANKOS_AUTH_PERMISSION_DENIED");
  });

  assert.equal(calls.approve.length, 0);
});

test("approval requires an Idempotency-Key header", async () => {
  const { service, calls } = fakeService();
  const verifier = { verify: async () => principal({ permissions: ["workflow.approve"] }) };

  await withServer(service, verifier, async (base) => {
    const res = await fetch(approveUrl(base), {
      method: "POST",
      headers: { ...auth(null), "content-type": "application/json" },
      body: JSON.stringify(approveBody())
    });
    assert.equal(res.status, 400);
    const error = (await res.json()).error;
    assert.equal(error.code, "BANKOS_IDEMPOTENCY_KEY_REQUIRED");
  });

  assert.equal(calls.approve.length, 0);
});

test("approval rejects body shapes and fields outside the contract", async () => {
  const { service, calls } = fakeService();
  const verifier = { verify: async () => principal({ permissions: ["workflow.approve"] }) };

  await withServer(service, verifier, async (base) => {
    const cases = [
      { payload: [], field: "body" },
      { payload: { expected_version: 1, decision_note: "valid", extra: true }, field: "extra" },
      { payload: { decision_note: "valid" }, field: "expected_version" },
      { payload: { expected_version: -1, decision_note: "valid" }, field: "expected_version" },
      { payload: { expected_version: 1.5, decision_note: "valid" }, field: "expected_version" },
      { payload: { expected_version: "1", decision_note: "valid" }, field: "expected_version" },
      { payload: { expected_version: 1 }, field: "decision_note" },
      { payload: { expected_version: 1, decision_note: 123 }, field: "decision_note" },
      { payload: { expected_version: 1, decision_note: "   " }, field: "decision_note" },
      { payload: { expected_version: 1, decision_note: "x".repeat(1001) }, field: "decision_note" }
    ];

    for (const { payload, field } of cases) {
      const res = await fetch(approveUrl(base), {
        method: "POST",
        headers: { ...auth(), "content-type": "application/json" },
        body: JSON.stringify(payload)
      });
      assert.equal(res.status, 400, JSON.stringify(payload));
      const error = (await res.json()).error;
      assert.equal(error.code, "BANKOS_VALIDATION_ERROR", JSON.stringify(payload));
      assert.ok(
        error.details.some((detail) => detail.field === field),
        `${JSON.stringify(payload)} did not report ${field}: ${JSON.stringify(error.details)}`
      );
    }
  });

  assert.equal(calls.approve.length, 0);
});

test("approval normalizes the body, fingerprints it and returns 202 receipt", async () => {
  const { service, calls } = fakeService();
  const verifier = { verify: async () => principal({ permissions: ["workflow.approve"] }) };

  await withServer(service, verifier, async (base) => {
    const res = await fetch(approveUrl(base), {
      method: "POST",
      headers: { ...auth(KEY, "corr_approve-1"), "content-type": "application/json" },
      body: JSON.stringify({ expected_version: 1, decision_note: "  Verified against ID document  " })
    });

    assert.equal(res.status, 202);
    assert.equal(res.headers.get("x-correlation-id"), "corr_approve-1");
    assert.deepEqual(await res.json(), {
      request_id: REQUEST_ID,
      operation_id: OPERATION_ID,
      status: "PENDING",
      request_version: 2,
      correlation_id: "corr_approve-1"
    });
  });

  assert.equal(calls.approve.length, 1);
  const [calledPrincipal, tenantId, requestId, input, idempotency] = calls.approve[0];
  assert.equal(calledPrincipal.subject, "staff-maker-1");
  assert.equal(tenantId, TENANT);
  assert.equal(requestId, REQUEST_ID);
  assert.deepEqual(input, {
    requestType: "PHONE_CHANGE",
    expectedVersion: 1,
    decisionNote: "Verified against ID document",
    correlationId: "corr_approve-1"
  });
  assert.equal(idempotency.key, KEY);
  assert.equal(idempotency.operation, "request.approve");
  assert.match(idempotency.at, /^\d{4}-\d{2}-\d{2}T/);
  assert.equal(
    idempotency.fingerprint,
    requestFingerprint({
      tenant_id: TENANT,
      request_id: REQUEST_ID,
      expected_version: 1,
      decision_note: "Verified against ID document"
    })
  );
});

test("a replayed approval returns the same 202 receipt shape", async () => {
  const { service } = fakeService({
    approve: {
      ok: true,
      state: state({ status: "APPROVED", decidedBy: "staff-checker-1", decisionNote: "Docs OK", version: 3 }),
      replayed: true,
      operationId: OPERATION_ID
    }
  });
  const verifier = { verify: async () => principal({ permissions: ["workflow.approve"] }) };

  await withServer(service, verifier, async (base) => {
    const res = await fetch(approveUrl(base), {
      method: "POST",
      headers: { ...auth(KEY, "corr_approve-2"), "content-type": "application/json" },
      body: JSON.stringify(approveBody())
    });

    assert.equal(res.status, 202);
    assert.deepEqual(await res.json(), {
      request_id: REQUEST_ID,
      operation_id: OPERATION_ID,
      status: "PENDING",
      request_version: 3,
      correlation_id: "corr_approve-2"
    });
  });
});

test("approval workflow refusals map to the documented error envelope", async () => {
  const cases = [
    [{ code: "not_found", message: "missing" }, 404, "BANKOS_REQUEST_NOT_FOUND"],
    [{ code: "version_conflict", message: "stale" }, 409, "BANKOS_RESOURCE_VERSION_CONFLICT"],
    [{ code: "invalid_transition", message: "terminal" }, 409, "BANKOS_INVALID_STATE"],
    [{ code: "self_approval_forbidden", message: "maker cannot approve" }, 409, "BANKOS_WORKFLOW_SELF_APPROVAL_FORBIDDEN"],
    [{ code: "decision_note_required", message: "note required" }, 400, "BANKOS_VALIDATION_ERROR"],
    [{ code: "tenant_mismatch", message: "other tenant" }, 403, "BANKOS_AUTH_TENANT_MISMATCH"],
    [{ code: "out_of_scope_branch", message: "branch" }, 403, "BANKOS_AUTH_PERMISSION_DENIED"],
    [{ code: "unknown_actor", message: "no staff row" }, 403, "BANKOS_AUTH_PERMISSION_DENIED"]
  ];

  for (const [workflowError, status, code] of cases) {
    const { service } = fakeService({
      approve: { ok: false, error: { kind: "workflow", error: workflowError } }
    });
    const verifier = { verify: async () => principal({ permissions: ["workflow.approve"] }) };

    await withServer(service, verifier, async (base) => {
      const res = await fetch(approveUrl(base), {
        method: "POST",
        headers: { ...auth(), "content-type": "application/json" },
        body: JSON.stringify(approveBody())
      });
      assert.equal(res.status, status, workflowError.code);
      assert.equal((await res.json()).error.code, code, workflowError.code);
    });
  }
});

test("approval idempotency failures map to conflict codes, never a fresh effect", async () => {
  const cases = [
    ["conflict", "BANKOS_IDEMPOTENCY_KEY_REUSED"],
    ["expired", "BANKOS_IDEMPOTENCY_RECORD_EXPIRED"],
    ["in_progress", "BANKOS_INVALID_STATE"],
    ["unknown_outcome", "BANKOS_INVALID_STATE"]
  ];

  for (const [outcome, code] of cases) {
    const { service } = fakeService({
      approve: { ok: false, error: { kind: "idempotency", outcome } }
    });
    const verifier = { verify: async () => principal({ permissions: ["workflow.approve"] }) };

    await withServer(service, verifier, async (base) => {
      const res = await fetch(approveUrl(base), {
        method: "POST",
        headers: { ...auth(), "content-type": "application/json" },
        body: JSON.stringify(approveBody())
      });
      assert.equal(res.status, 409, outcome);
      assert.equal((await res.json()).error.code, code, outcome);
    });
  }
});

// ── Request creation command route (ticket B04a.5) ───────────────────────────

const createBody = (overrides = {}) => ({
  new_phone: "+2348000000000",
  reason_code: "LOST_PHONE",
  evidence_reference: "EVID-001",
  ...overrides
});

test("an unauthenticated create is refused before the service", async () => {
  const { service, calls } = fakeService();
  const verifier = { verify: async () => principal({ permissions: ["request.create"] }) };

  await withServer(service, verifier, async (base) => {
    const res = await fetch(createUrl(base), {
      method: "POST",
      headers: { "content-type": "application/json", "idempotency-key": KEY },
      body: JSON.stringify(createBody())
    });
    assert.equal(res.status, 401);
    assert.equal((await res.json()).error.code, "BANKOS_AUTH_INVALID_TOKEN");
  });

  assert.equal(calls.create.length, 0);
});

test("create requires request.create permission", async () => {
  const { service, calls } = fakeService();
  const verifier = { verify: async () => principal({ permissions: ["request.view"] }) };

  await withServer(service, verifier, async (base) => {
    const res = await fetch(createUrl(base), {
      method: "POST",
      headers: { ...auth(), "content-type": "application/json" },
      body: JSON.stringify(createBody())
    });
    assert.equal(res.status, 403);
    assert.equal((await res.json()).error.code, "BANKOS_AUTH_PERMISSION_DENIED");
  });

  assert.equal(calls.create.length, 0);
});

test("create requires an Idempotency-Key", async () => {
  const { service, calls } = fakeService();
  const verifier = { verify: async () => principal({ permissions: ["request.create"] }) };

  await withServer(service, verifier, async (base) => {
    const res = await fetch(createUrl(base), {
      method: "POST",
      headers: { ...auth(null), "content-type": "application/json" },
      body: JSON.stringify(createBody())
    });
    assert.equal(res.status, 400);
    const error = (await res.json()).error;
    assert.equal(error.code, "BANKOS_IDEMPOTENCY_KEY_REQUIRED");
  });

  assert.equal(calls.create.length, 0);
});

test("create rejects body shapes and fields outside the contract", async () => {
  const { service, calls } = fakeService();
  const verifier = { verify: async () => principal({ permissions: ["request.create"] }) };

  const cases = [
    { payload: [], field: "body" },
    { payload: { ...createBody(), unexpected: true }, field: "unexpected" },
    { payload: { reason_code: "LOST", evidence_reference: "EVID-1" }, field: "new_phone" },
    { payload: { new_phone: "+2348000000000", evidence_reference: "EVID-1" }, field: "reason_code" },
    { payload: { new_phone: "+2348000000000", reason_code: "LOST" }, field: "evidence_reference" },
    { payload: { ...createBody(), new_phone: 123 }, field: "new_phone" },
    { payload: { ...createBody(), new_phone: "123" }, field: "new_phone" },
    { payload: { ...createBody(), new_phone: "1".repeat(33) }, field: "new_phone" },
    { payload: { ...createBody(), reason_code: "   " }, field: "reason_code" },
    { payload: { ...createBody(), evidence_reference: "   " }, field: "evidence_reference" }
  ];

  await withServer(service, verifier, async (base) => {
    for (const { payload, field } of cases) {
      const res = await fetch(createUrl(base), {
        method: "POST",
        headers: { ...auth(), "content-type": "application/json" },
        body: JSON.stringify(payload)
      });
      assert.equal(res.status, 400, JSON.stringify(payload));
      const error = (await res.json()).error;
      assert.equal(error.code, "BANKOS_VALIDATION_ERROR", JSON.stringify(payload));
      assert.ok(
        error.details.some((detail) => detail.field === field),
        `${JSON.stringify(payload)} did not report ${field}: ${JSON.stringify(error.details)}`
      );
    }
  });

  assert.equal(calls.create.length, 0);
});

test("creation normalizes the body, fingerprints it and returns 201 receipt", async () => {
  const { service, calls } = fakeService();
  const verifier = { verify: async () => principal({ permissions: ["request.create"] }) };

  await withServer(service, verifier, async (base) => {
    const res = await fetch(createUrl(base, "cust-99"), {
      method: "POST",
      headers: { ...auth(KEY, "corr_create-1"), "content-type": "application/json" },
      body: JSON.stringify({
        new_phone: "  +2348000000000  ",
        reason_code: "  LOST_PHONE  ",
        evidence_reference: "  EVID-DOC-001  "
      })
    });

    assert.equal(res.status, 201);
    assert.equal(res.headers.get("x-correlation-id"), "corr_create-1");
    assert.deepEqual(await res.json(), {
      request_id: REQUEST_ID,
      status: "PENDING_APPROVAL",
      created_at: AT,
      correlation_id: "corr_create-1"
    });
  });

  assert.equal(calls.create.length, 1);
  const [calledPrincipal, tenantId, input, idempotency] = calls.create[0];
  assert.equal(calledPrincipal.subject, "staff-maker-1");
  assert.equal(tenantId, TENANT);
  assert.deepEqual(input, {
    customerId: "cust-99",
    newPhone: "+2348000000000",
    reasonCode: "LOST_PHONE",
    evidenceReference: "EVID-DOC-001",
    requestType: "PHONE_CHANGE",
    correlationId: "corr_create-1"
  });
  assert.equal(idempotency.key, KEY);
  assert.equal(idempotency.operation, "request.create");
  assert.match(idempotency.at, /^\d{4}-\d{2}-\d{2}T/);
  assert.equal(
    idempotency.fingerprint,
    requestFingerprint({
      tenant_id: TENANT,
      customer_id: "cust-99",
      new_phone: "+2348000000000",
      reason_code: "LOST_PHONE",
      evidence_reference: "EVID-DOC-001"
    })
  );
});

test("a replayed create returns the same 201 receipt shape", async () => {
  const { service } = fakeService({
    create: {
      ok: true,
      state: {
        requestId: REQUEST_ID,
        status: "PENDING_APPROVAL",
        createdAt: AT
      },
      replayed: true
    }
  });
  const verifier = { verify: async () => principal({ permissions: ["request.create"] }) };

  await withServer(service, verifier, async (base) => {
    const res = await fetch(createUrl(base, "cust-1"), {
      method: "POST",
      headers: { ...auth(KEY, "corr_create-2"), "content-type": "application/json" },
      body: JSON.stringify(createBody())
    });

    assert.equal(res.status, 201);
    assert.deepEqual(await res.json(), {
      request_id: REQUEST_ID,
      status: "PENDING_APPROVAL",
      created_at: AT,
      correlation_id: "corr_create-2"
    });
  });
});

test("create workflow refusals map to the documented error envelope", async () => {
  const cases = [
    [{ code: "not_found", message: "missing" }, 404, "BANKOS_REQUEST_NOT_FOUND"],
    [{ code: "tenant_mismatch", message: "other tenant" }, 403, "BANKOS_AUTH_TENANT_MISMATCH"],
    [{ code: "out_of_scope_branch", message: "branch" }, 403, "BANKOS_AUTH_PERMISSION_DENIED"],
    [{ code: "unknown_actor", message: "no staff row" }, 403, "BANKOS_AUTH_PERMISSION_DENIED"]
  ];

  for (const [workflowError, status, code] of cases) {
    const { service } = fakeService({
      create: { ok: false, error: { kind: "workflow", error: workflowError } }
    });
    const verifier = { verify: async () => principal({ permissions: ["request.create"] }) };

    await withServer(service, verifier, async (base) => {
      const res = await fetch(createUrl(base), {
        method: "POST",
        headers: { ...auth(), "content-type": "application/json" },
        body: JSON.stringify(createBody())
      });
      assert.equal(res.status, status, workflowError.code);
      assert.equal((await res.json()).error.code, code, workflowError.code);
    });
  }
});

test("create idempotency failures map to conflict codes, never a fresh effect", async () => {
  const cases = [
    ["conflict", "BANKOS_IDEMPOTENCY_KEY_REUSED"],
    ["expired", "BANKOS_IDEMPOTENCY_RECORD_EXPIRED"],
    ["in_progress", "BANKOS_INVALID_STATE"],
    ["unknown_outcome", "BANKOS_INVALID_STATE"]
  ];

  for (const [outcome, code] of cases) {
    const { service } = fakeService({
      create: { ok: false, error: { kind: "idempotency", outcome } }
    });
    const verifier = { verify: async () => principal({ permissions: ["request.create"] }) };

    await withServer(service, verifier, async (base) => {
      const res = await fetch(createUrl(base), {
        method: "POST",
        headers: { ...auth(), "content-type": "application/json" },
        body: JSON.stringify(createBody())
      });
      assert.equal(res.status, 409, outcome);
      assert.equal((await res.json()).error.code, code, outcome);
    });
  }
});

test("approval never reports the request id as an operation id when no operation exists", async () => {
  const { service } = fakeService({
    approve: {
      ok: true,
      state: state({ status: "APPROVED", decidedBy: "staff-checker-1", decisionNote: "Docs OK", version: 2 }),
      replayed: false
    }
  });
  const verifier = { verify: async () => principal({ permissions: ["workflow.approve"] }) };

  await withServer(service, verifier, async (base) => {
    const res = await fetch(approveUrl(base), {
      method: "POST",
      headers: { ...auth(KEY, "corr_approve-noop"), "content-type": "application/json" },
      body: JSON.stringify(approveBody())
    });
    assert.equal(res.status, 500);
    const body = await res.json();
    assert.equal(body.error.code, "BANKOS_INTERNAL_ERROR");
    assert.ok(!JSON.stringify(body).includes(REQUEST_ID));
  });
});
