// Operation status API boundary (ticket B04a / #71).
//
// The store is faked so these tests are about the boundary: authorization,
// tenant isolation, path parameter validation and the exact OpenAPI wire shape.
// PostgreSQL behaviour is covered in tests/db/operation-read-store.test.mjs.

import test from "node:test";
import assert from "node:assert/strict";

import { createApp } from "../../apps/api/src/app.ts";
import { OPERATION_STATUSES } from "../../apps/api/src/domain/operation-read.ts";

const TENANT = "11111111-1111-1111-1111-111111111111";
const OTHER_TENANT = "99999999-9999-9999-9999-999999999999";
const OPERATION_ID = "44444444-0000-0000-0000-000000000004";
const REQUEST_ID = "22222222-0000-0000-0000-000000000002";
const AT = "2026-10-19T10:00:00.000Z";
const UPDATED = "2026-10-19T10:05:00.000Z";

const silentLogger = { info: () => {}, warn: () => {}, error: () => {} };

function principal(overrides = {}) {
  return {
    subject: "staff-1",
    clientId: "staff-web",
    tenantId: TENANT,
    branchIds: [],
    roles: ["staff.operations_manager"],
    permissions: ["operation.view"],
    expiresAt: Math.floor(Date.now() / 1000) + 300,
    kind: "staff",
    ...overrides
  };
}

function operationDetail(overrides = {}) {
  return {
    id: OPERATION_ID,
    tenantId: TENANT,
    requestId: REQUEST_ID,
    operationType: "PHONE_CHANGE",
    status: "SUCCEEDED",
    externalReference: null,
    attemptCount: 1,
    createdAt: AT,
    updatedAt: UPDATED,
    makerSubject: "staff-8",
    initiatedBySubject: "staff-9",
    resolution: null,
    enquiries: [],
    ...overrides
  };
}

async function withServer(store, verifier, run) {
  const app = createApp({ logger: silentLogger, operations: { verifier, store } });
  const server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  const { port } = server.address();
  try {
    await run(`http://127.0.0.1:${port}`);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

function fakeStore(overrides = {}) {
  const calls = { get: [] };
  const store = {
    get: async (tenantId, operationId) => {
      calls.get.push({ tenantId, operationId });
      return overrides.get === undefined ? operationDetail() : overrides.get;
    }
  };
  return { store, calls };
}

const url = (base, id = OPERATION_ID) => `${base}/api/v1/operations/${id}`;
const auth = (correlation = "corr_operation-1") => ({
  authorization: "Bearer test-token",
  "x-correlation-id": correlation
});

// ── Authorization & Identity ────────────────────────────────────────────────

test("an unauthenticated operation status request is refused before the store", async () => {
  const { store, calls } = fakeStore();
  const verifier = { verify: async () => principal() };

  await withServer(store, verifier, async (base) => {
    const res = await fetch(url(base));
    assert.equal(res.status, 401);
    assert.equal((await res.json()).error.code, "BANKOS_AUTH_INVALID_TOKEN");
  });

  assert.equal(calls.get.length, 0);
});

test("operation status requires operation.view permission", async () => {
  const { store, calls } = fakeStore();
  const verifier = { verify: async () => principal({ permissions: [] }) };

  await withServer(store, verifier, async (base) => {
    const res = await fetch(url(base), { headers: auth() });
    assert.equal(res.status, 403);
    assert.equal((await res.json()).error.code, "BANKOS_AUTH_PERMISSION_DENIED");
  });

  assert.equal(calls.get.length, 0);
});

test("operation status rejects a malformed operationId before the store", async () => {
  const { store, calls } = fakeStore();
  const verifier = { verify: async () => principal() };

  await withServer(store, verifier, async (base) => {
    const res = await fetch(url(base, "not-a-valid-uuid"), { headers: auth() });
    assert.equal(res.status, 400);
    const body = await res.json();
    assert.equal(body.error.code, "BANKOS_VALIDATION_ERROR");
    assert.equal(body.error.details[0].field, "operationId");
    assert.equal(body.error.details[0].code, "invalid_format");
  });

  assert.equal(calls.get.length, 0);
});

test("a tenant-less principal cannot query the operation status route", async () => {
  const { store, calls } = fakeStore();
  const verifier = {
    verify: async () => principal({ tenantId: null, permissions: ["operation.view", "platform.cross_tenant"] })
  };

  await withServer(store, verifier, async (base) => {
    const res = await fetch(url(base), { headers: auth() });
    assert.equal(res.status, 403);
    const body = await res.json();
    assert.equal(body.error.code, "BANKOS_AUTH_TENANT_MISMATCH");
    assert.match(body.error.message, /tenant context/i);
  });

  assert.equal(calls.get.length, 0);
});

// ── Not Found & Tenant Isolation ─────────────────────────────────────────────

test("returns 404 BANKOS_OPERATION_NOT_FOUND when the operation does not exist", async () => {
  const { store, calls } = fakeStore({ get: null });
  const verifier = { verify: async () => principal() };

  await withServer(store, verifier, async (base) => {
    const res = await fetch(url(base), { headers: auth() });
    assert.equal(res.status, 404);
    const body = await res.json();
    assert.equal(body.error.code, "BANKOS_OPERATION_NOT_FOUND");
    assert.equal(body.error.category, "not_found");
  });

  assert.equal(calls.get.length, 1);
  assert.equal(calls.get[0].tenantId, TENANT);
  assert.equal(calls.get[0].operationId, OPERATION_ID);
});

test("enforces tenant isolation by passing caller's tenantId to store", async () => {
  // Store returns null when queried with a tenant that doesn't own the operation
  const calls = [];
  const store = {
    get: async (tenantId, operationId) => {
      calls.push({ tenantId, operationId });
      if (tenantId === OTHER_TENANT) {
        return operationDetail({ tenantId: OTHER_TENANT });
      }
      return null;
    }
  };
  const verifier = { verify: async () => principal({ tenantId: TENANT }) };

  await withServer(store, verifier, async (base) => {
    const res = await fetch(url(base), { headers: auth() });
    assert.equal(res.status, 404);
    const body = await res.json();
    assert.equal(body.error.code, "BANKOS_OPERATION_NOT_FOUND");
  });

  assert.equal(calls.length, 1);
  assert.equal(calls[0].tenantId, TENANT);
});

// ── OpenAPI Wire Contract Projection ─────────────────────────────────────────

test("projects the Operation wire schema omitting external_reference when null", async () => {
  const { store } = fakeStore({
    get: operationDetail({
      id: OPERATION_ID,
      status: "RUNNING",
      createdAt: AT,
      updatedAt: UPDATED,
      requestId: REQUEST_ID,
      externalReference: null
    })
  });
  const verifier = { verify: async () => principal() };

  await withServer(store, verifier, async (base) => {
    const res = await fetch(url(base), { headers: auth() });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.deepEqual(body, {
      id: OPERATION_ID,
      status: "RUNNING",
      created_at: AT,
      updated_at: UPDATED,
      request_id: REQUEST_ID,
      maker_subject: "staff-8",
      initiated_by_subject: "staff-9",
      resolution: null,
      enquiries: []
    });
    assert.equal(Object.prototype.hasOwnProperty.call(body, "external_reference"), false);
  });
});

test("projects the Operation wire schema including external_reference when present", async () => {
  const { store } = fakeStore({
    get: operationDetail({
      id: OPERATION_ID,
      status: "SUCCEEDED",
      createdAt: AT,
      updatedAt: UPDATED,
      requestId: REQUEST_ID,
      externalReference: "CBA-TX-98765"
    })
  });
  const verifier = { verify: async () => principal() };

  await withServer(store, verifier, async (base) => {
    const res = await fetch(url(base), { headers: auth() });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.deepEqual(body, {
      id: OPERATION_ID,
      status: "SUCCEEDED",
      created_at: AT,
      updated_at: UPDATED,
      request_id: REQUEST_ID,
      maker_subject: "staff-8",
      initiated_by_subject: "staff-9",
      resolution: null,
      enquiries: [],
      external_reference: "CBA-TX-98765"
    });
  });
});

test("all OpenAPI operation statuses project accurately", async () => {
  for (const status of OPERATION_STATUSES) {
    const { store } = fakeStore({
      get: operationDetail({ status })
    });
    const verifier = { verify: async () => principal() };

    await withServer(store, verifier, async (base) => {
      const res = await fetch(url(base), { headers: auth() });
      assert.equal(res.status, 200);
      const body = await res.json();
      assert.equal(body.status, status);
    });
  }
});
