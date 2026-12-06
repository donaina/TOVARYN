// Operator resolution API boundary (ticket B17).
//
// The command service is faked, so these tests are about the boundary:
// authentication, authorization (operation.enquire / operation.resolve), tenant
// context, path parameter validation, allowlisted body, required Idempotency-Key,
// fingerprint normalization, correlation propagation and error-envelope mapping.
// Transactions and durable evidence are covered in tests/db/*.test.mjs.

import test from "node:test";
import assert from "node:assert/strict";

import { createApp } from "../../apps/api/src/app.ts";
import { requestFingerprint } from "../../apps/api/src/domain/idempotency.ts";

const TENANT = "11111111-1111-1111-1111-111111111111";
const OPERATION_ID = "44444444-0000-0000-0000-000000000004";
const REQUEST_ID = "22222222-0000-0000-0000-000000000002";
const AT = "2026-10-19T10:00:00.000Z";
const KEY = "resolve-key-0001";

const silentLogger = { info: () => {}, warn: () => {}, error: () => {} };

function principal(overrides = {}) {
  return {
    subject: "staff-resolver-1",
    clientId: "tovaryn-web",
    tenantId: TENANT,
    branchIds: [],
    roles: ["staff.operations_manager"],
    permissions: ["operation.view", "operation.enquire", "operation.resolve"],
    expiresAt: Math.floor(Date.now() / 1000) + 300,
    kind: "staff",
    ...overrides
  };
}

function state(overrides = {}) {
  return {
    operationId: OPERATION_ID,
    tenantId: TENANT,
    requestId: REQUEST_ID,
    operationType: "PHONE_CHANGE",
    status: "UNKNOWN",
    externalReference: null,
    attemptCount: 1,
    resolvedAt: null,
    resolvedBy: null,
    resolutionNote: null,
    resolutionEvidenceReference: null,
    createdAt: AT,
    updatedAt: AT,
    initiatedBySubject: "staff-checker-1",
    makerSubject: "staff-maker-1",
    ...overrides
  };
}

function fakeService(overrides = {}) {
  const calls = { enquire: [], resolve: [] };
  const service = {
    enquire: async (...args) => {
      calls.enquire.push(args);
      return (
        overrides.enquire ?? {
          ok: true,
          state: state({ updatedAt: AT }),
          replayed: false
        }
      );
    },
    resolve: async (...args) => {
      calls.resolve.push(args);
      return (
        overrides.resolve ?? {
          ok: true,
          state: state({
            status: "SUCCEEDED",
            resolvedAt: AT,
            resolvedBy: "staff-resolver-1",
            resolutionNote: "Confirmed with core banking.",
            resolutionEvidenceReference: "EVID-001",
            updatedAt: AT
          }),
          replayed: false
        }
      );
    }
  };
  return { service, calls };
}

async function withServer(service, verifier, run) {
  const app = createApp({ logger: silentLogger, operationResolution: { verifier, service } });
  const server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  const { port } = server.address();
  try {
    await run(`http://127.0.0.1:${port}`);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

const enquireUrl = (base, id = OPERATION_ID) => `${base}/api/v1/operations/${id}/enquire`;
const resolveUrl = (base, id = OPERATION_ID) => `${base}/api/v1/operations/${id}/resolve`;

function auth(key = KEY, correlation = "corr_resolve-1") {
  const headers = {
    authorization: "Bearer test-token",
    "x-correlation-id": correlation
  };
  if (key !== null) headers["idempotency-key"] = key;
  return headers;
}

// ── Authentication and authorization ──────────────────────────────────────────

test("an unauthenticated enquire is refused before the service", async () => {
  const { service, calls } = fakeService();
  const verifier = { verify: async () => principal() };

  await withServer(service, verifier, async (base) => {
    const res = await fetch(enquireUrl(base), {
      method: "POST",
      headers: { "content-type": "application/json", "idempotency-key": KEY },
      body: JSON.stringify({ evidence_reference: "EVID-001" })
    });
    assert.equal(res.status, 401);
    assert.equal((await res.json()).error.code, "BANKOS_AUTH_INVALID_TOKEN");
  });

  assert.equal(calls.enquire.length, 0);
});

test("enquire requires operation.enquire permission", async () => {
  const { service, calls } = fakeService();
  const verifier = { verify: async () => principal({ permissions: ["operation.view"] }) };

  await withServer(service, verifier, async (base) => {
    const res = await fetch(enquireUrl(base), {
      method: "POST",
      headers: { ...auth(), "content-type": "application/json" },
      body: JSON.stringify({ evidence_reference: "EVID-001" })
    });
    assert.equal(res.status, 403);
    assert.equal((await res.json()).error.code, "BANKOS_AUTH_PERMISSION_DENIED");
  });

  assert.equal(calls.enquire.length, 0);
});

test("resolve requires operation.resolve permission", async () => {
  const { service, calls } = fakeService();
  const verifier = { verify: async () => principal({ permissions: ["operation.enquire"] }) };

  await withServer(service, verifier, async (base) => {
    const res = await fetch(resolveUrl(base), {
      method: "POST",
      headers: { ...auth(), "content-type": "application/json" },
      body: JSON.stringify({ resolution: "SUCCEEDED", evidence_reference: "EVID-001", note: "Confirmed." })
    });
    assert.equal(res.status, 403);
    assert.equal((await res.json()).error.code, "BANKOS_AUTH_PERMISSION_DENIED");
  });

  assert.equal(calls.resolve.length, 0);
});

test("a tenant-less principal cannot enquire or resolve", async () => {
  const { service, calls } = fakeService();
  const verifier = {
    verify: async () => principal({ tenantId: null, permissions: ["operation.enquire", "operation.resolve", "platform.cross_tenant"] })
  };

  await withServer(service, verifier, async (base) => {
    const res = await fetch(enquireUrl(base), {
      method: "POST",
      headers: { ...auth(), "content-type": "application/json" },
      body: JSON.stringify({ evidence_reference: "EVID-001" })
    });
    assert.equal(res.status, 403);
    const error = (await res.json()).error;
    assert.equal(error.code, "BANKOS_AUTH_TENANT_MISMATCH");
    assert.match(error.message, /tenant context/i);

    const res2 = await fetch(resolveUrl(base), {
      method: "POST",
      headers: { ...auth(), "content-type": "application/json" },
      body: JSON.stringify({ resolution: "SUCCEEDED", evidence_reference: "EVID-001", note: "Confirmed." })
    });
    assert.equal(res2.status, 403);
  });

  assert.equal(calls.enquire.length, 0);
  assert.equal(calls.resolve.length, 0);
});

test("a malformed operation id is a validation error before the service", async () => {
  const { service, calls } = fakeService();
  const verifier = { verify: async () => principal() };

  await withServer(service, verifier, async (base) => {
    const res = await fetch(enquireUrl(base, "not-a-uuid"), {
      method: "POST",
      headers: { ...auth(), "content-type": "application/json" },
      body: JSON.stringify({ evidence_reference: "EVID-001" })
    });
    assert.equal(res.status, 400);
    assert.equal((await res.json()).error.details[0].field, "operationId");

    const res2 = await fetch(resolveUrl(base, "not-a-uuid"), {
      method: "POST",
      headers: { ...auth(), "content-type": "application/json" },
      body: JSON.stringify({ resolution: "SUCCEEDED", evidence_reference: "EVID-001", note: "Confirmed." })
    });
    assert.equal(res2.status, 400);
  });

  assert.equal(calls.enquire.length, 0);
  assert.equal(calls.resolve.length, 0);
});

// ── Idempotency header ────────────────────────────────────────────────────────

test("enquire requires an Idempotency-Key before the service", async () => {
  const { service, calls } = fakeService();
  const verifier = { verify: async () => principal() };

  await withServer(service, verifier, async (base) => {
    const res = await fetch(enquireUrl(base), {
      method: "POST",
      headers: { ...auth(null), "content-type": "application/json" },
      body: JSON.stringify({ evidence_reference: "EVID-001" })
    });
    assert.equal(res.status, 400);
    assert.equal((await res.json()).error.code, "BANKOS_IDEMPOTENCY_KEY_REQUIRED");
  });

  assert.equal(calls.enquire.length, 0);
});

test("resolve requires an Idempotency-Key before the service", async () => {
  const { service, calls } = fakeService();
  const verifier = { verify: async () => principal() };

  await withServer(service, verifier, async (base) => {
    const res = await fetch(resolveUrl(base), {
      method: "POST",
      headers: { ...auth(null), "content-type": "application/json" },
      body: JSON.stringify({ resolution: "SUCCEEDED", evidence_reference: "EVID-001", note: "Confirmed." })
    });
    assert.equal(res.status, 400);
    assert.equal((await res.json()).error.code, "BANKOS_IDEMPOTENCY_KEY_REQUIRED");
  });

  assert.equal(calls.resolve.length, 0);
});

// ── Body validation ───────────────────────────────────────────────────────────

test("enquire rejects body shapes and fields outside the contract", async () => {
  const { service, calls } = fakeService();
  const verifier = { verify: async () => principal() };

  await withServer(service, verifier, async (base) => {
    const cases = [
      { payload: [], field: "body" },
      { payload: { evidence_reference: "EVID-001", extra: true }, field: "extra" },
      { payload: {}, field: "evidence_reference" },
      { payload: { evidence_reference: 123 }, field: "evidence_reference" },
      { payload: { evidence_reference: "   " }, field: "evidence_reference" },
      { payload: { evidence_reference: "EVID-001", note: "   " }, field: "note" }
    ];

    for (const { payload, field } of cases) {
      const res = await fetch(enquireUrl(base), {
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

  assert.equal(calls.enquire.length, 0);
});

test("resolve rejects body shapes and fields outside the contract", async () => {
  const { service, calls } = fakeService();
  const verifier = { verify: async () => principal() };

  await withServer(service, verifier, async (base) => {
    const cases = [
      { payload: [], field: "body" },
      { payload: { resolution: "SUCCEEDED", evidence_reference: "EVID-001", note: "ok", extra: true }, field: "extra" },
      { payload: { evidence_reference: "EVID-001", note: "ok" }, field: "resolution" },
      { payload: { resolution: "MAYBE", evidence_reference: "EVID-001", note: "ok" }, field: "resolution" },
      { payload: { resolution: "SUCCEEDED", note: "ok" }, field: "evidence_reference" },
      { payload: { resolution: "SUCCEEDED", evidence_reference: "   ", note: "ok" }, field: "evidence_reference" },
      { payload: { resolution: "SUCCEEDED", evidence_reference: "EVID-001", note: "   " }, field: "note" }
    ];

    for (const { payload, field } of cases) {
      const res = await fetch(resolveUrl(base), {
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

  assert.equal(calls.resolve.length, 0);
});

// ── Successful command and wire contract ──────────────────────────────────────

test("enquire normalizes the body, fingerprints it and returns the state", async () => {
  const { service, calls } = fakeService();
  const verifier = { verify: async () => principal() };

  await withServer(service, verifier, async (base) => {
    const res = await fetch(enquireUrl(base), {
      method: "POST",
      headers: { ...auth(KEY, "corr_enquire-9"), "content-type": "application/json" },
      body: JSON.stringify({ evidence_reference: "  EVID-001  ", note: "  Checked core banking  " })
    });

    assert.equal(res.status, 200);
    assert.equal(res.headers.get("x-correlation-id"), "corr_enquire-9");
    assert.deepEqual(await res.json(), {
      operation_id: OPERATION_ID,
      request_id: REQUEST_ID,
      status: "UNKNOWN",
      correlation_id: "corr_enquire-9"
    });
  });

  assert.equal(calls.enquire.length, 1);
  const [calledPrincipal, tenantId, operationId, input, idempotency] = calls.enquire[0];
  assert.equal(calledPrincipal.subject, "staff-resolver-1");
  assert.equal(tenantId, TENANT);
  assert.equal(operationId, OPERATION_ID);
  assert.deepEqual(input, {
    evidenceReference: "EVID-001",
    note: "Checked core banking",
    correlationId: "corr_enquire-9"
  });
  assert.equal(idempotency.key, KEY);
  assert.equal(idempotency.operation, "operation.enquire");
  assert.match(idempotency.at, /^\d{4}-\d{2}-\d{2}T/);
  assert.equal(
    idempotency.fingerprint,
    requestFingerprint({
      tenant_id: TENANT,
      operation_id: OPERATION_ID,
      evidence_reference: "EVID-001",
      note: "Checked core banking"
    })
  );
});

test("resolve normalizes the body, fingerprints it and returns the resolution", async () => {
  const { service, calls } = fakeService();
  const verifier = { verify: async () => principal() };

  await withServer(service, verifier, async (base) => {
    const res = await fetch(resolveUrl(base), {
      method: "POST",
      headers: { ...auth(KEY, "corr_resolve-9"), "content-type": "application/json" },
      body: JSON.stringify({
        resolution: "SUCCEEDED",
        evidence_reference: "  EVID-001  ",
        note: "  Confirmed with core banking.  "
      })
    });

    assert.equal(res.status, 200);
    assert.equal(res.headers.get("x-correlation-id"), "corr_resolve-9");
    assert.deepEqual(await res.json(), {
      operation_id: OPERATION_ID,
      request_id: REQUEST_ID,
      status: "SUCCEEDED",
      resolved_at: AT,
      resolved_by: "staff-resolver-1",
      resolution_note: "Confirmed with core banking.",
      resolution_evidence_reference: "EVID-001",
      correlation_id: "corr_resolve-9"
    });
  });

  assert.equal(calls.resolve.length, 1);
  const [calledPrincipal, tenantId, operationId, input, idempotency] = calls.resolve[0];
  assert.equal(calledPrincipal.subject, "staff-resolver-1");
  assert.equal(tenantId, TENANT);
  assert.equal(operationId, OPERATION_ID);
  assert.deepEqual(input, {
    resolution: "SUCCEEDED",
    evidenceReference: "EVID-001",
    note: "Confirmed with core banking.",
    correlationId: "corr_resolve-9"
  });
  assert.equal(idempotency.key, KEY);
  assert.equal(idempotency.operation, "operation.resolve");
  assert.match(idempotency.at, /^\d{4}-\d{2}-\d{2}T/);
  assert.equal(
    idempotency.fingerprint,
    requestFingerprint({
      tenant_id: TENANT,
      operation_id: OPERATION_ID,
      resolution: "SUCCEEDED",
      evidence_reference: "EVID-001",
      note: "Confirmed with core banking."
    })
  );
});

test("a replayed enquire returns the same 200 state", async () => {
  const { service } = fakeService({
    enquire: { ok: true, state: state({ updatedAt: AT }), replayed: true }
  });
  const verifier = { verify: async () => principal() };

  await withServer(service, verifier, async (base) => {
    const res = await fetch(enquireUrl(base), {
      method: "POST",
      headers: { ...auth(KEY, "corr_enquire-2"), "content-type": "application/json" },
      body: JSON.stringify({ evidence_reference: "EVID-001" })
    });
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), {
      operation_id: OPERATION_ID,
      request_id: REQUEST_ID,
      status: "UNKNOWN",
      replayed: true,
      correlation_id: "corr_enquire-2"
    });
  });
});

test("a replayed resolve returns the same 200 resolution", async () => {
  const { service } = fakeService({
    resolve: {
      ok: true,
      state: state({
        status: "FAILED",
        resolvedAt: AT,
        resolvedBy: "staff-resolver-1",
        resolutionNote: "Confirmed failed.",
        resolutionEvidenceReference: "EVID-002",
        updatedAt: AT
      }),
      replayed: true
    }
  });
  const verifier = { verify: async () => principal() };

  await withServer(service, verifier, async (base) => {
    const res = await fetch(resolveUrl(base), {
      method: "POST",
      headers: { ...auth(KEY, "corr_resolve-2"), "content-type": "application/json" },
      body: JSON.stringify({ resolution: "FAILED", evidence_reference: "EVID-001", note: "Confirmed failed." })
    });
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), {
      operation_id: OPERATION_ID,
      request_id: REQUEST_ID,
      status: "FAILED",
      resolved_at: AT,
      resolved_by: "staff-resolver-1",
      resolution_note: "Confirmed failed.",
      resolution_evidence_reference: "EVID-002",
      replayed: true,
      correlation_id: "corr_resolve-2"
    });
  });
});

// ── Error mapping ─────────────────────────────────────────────────────────────

test("workflow refusals map to the documented error envelope", async () => {
  const cases = [
    [{ code: "not_found", message: "missing" }, 404, "BANKOS_OPERATION_NOT_FOUND"],
    [{ code: "invalid_transition", message: "already resolved" }, 409, "BANKOS_INVALID_STATE"],
    [{ code: "self_resolution_forbidden", message: "initiator cannot resolve" }, 409, "BANKOS_WORKFLOW_SELF_RESOLUTION_FORBIDDEN"],
    [{ code: "decision_note_required", message: "note required" }, 400, "BANKOS_VALIDATION_ERROR"],
    [{ code: "evidence_reference_required", message: "evidence required" }, 400, "BANKOS_VALIDATION_ERROR"],
    [{ code: "tenant_mismatch", message: "other tenant" }, 403, "BANKOS_AUTH_TENANT_MISMATCH"],
    [{ code: "out_of_scope_branch", message: "branch" }, 403, "BANKOS_AUTH_PERMISSION_DENIED"],
    [{ code: "missing_permission", message: "no permission" }, 403, "BANKOS_AUTH_PERMISSION_DENIED"]
  ];

  for (const [workflowError, status, code] of cases) {
    const { service } = fakeService({
      resolve: { ok: false, error: { kind: "workflow", error: workflowError } }
    });
    const verifier = { verify: async () => principal({ permissions: ["operation.resolve"] }) };

    await withServer(service, verifier, async (base) => {
      const res = await fetch(resolveUrl(base), {
        method: "POST",
        headers: { ...auth(), "content-type": "application/json" },
        body: JSON.stringify({ resolution: "SUCCEEDED", evidence_reference: "EVID-001", note: "ok" })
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
      resolve: { ok: false, error: { kind: "idempotency", outcome } }
    });
    const verifier = { verify: async () => principal({ permissions: ["operation.resolve"] }) };

    await withServer(service, verifier, async (base) => {
      const res = await fetch(resolveUrl(base), {
        method: "POST",
        headers: { ...auth(), "content-type": "application/json" },
        body: JSON.stringify({ resolution: "SUCCEEDED", evidence_reference: "EVID-001", note: "ok" })
      });
      assert.equal(res.status, 409, outcome);
      assert.equal((await res.json()).error.code, code, outcome);
    });
  }
});
