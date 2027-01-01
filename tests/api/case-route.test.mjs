// Case API boundary (ticket B25a).
//
// The service is faked so these tests are about the boundary: who may act, what
// may be sent, how domain errors map to the standard envelope, and what the wire
// contract looks like. Transitions themselves are tested in tests/api/case.test.mjs;
// durability and audit coupling in tests/db.
//
//     npm test

import test from "node:test";
import assert from "node:assert/strict";

import { createApp } from "../../apps/api/src/app.ts";

const TENANT = "11111111-1111-1111-1111-111111111111";
const OTHER_TENANT = "99999999-9999-9999-9999-999999999999";
const CASE_ID = "33333333-0000-0000-0000-000000000003";
const REQUEST_ID = "22222222-0000-0000-0000-000000000002";
const AT = "2026-10-19T10:00:00.000Z";

const silentLogger = { info: () => {}, warn: () => {}, error: () => {} };

function principal(overrides = {}) {
  return {
    subject: "staff-1",
    tenantId: TENANT,
    branchIds: [],
    roles: ["staff.operations_manager"],
    permissions: ["case.view", "case.create", "case.update", "case.assign", "case.close"],
    expiresAt: Math.floor(Date.now() / 1000) + 300,
    kind: "staff",
    ...overrides
  };
}

function state(overrides = {}) {
  return {
    caseId: CASE_ID,
    tenantId: TENANT,
    caseType: "CUSTOMER_COMPLAINT",
    status: "NEW",
    priority: "NORMAL",
    summary: "Customer reports a duplicate debit",
    assigneeSubject: null,
    customerReference: "CUST-1001",
    resolutionNote: null,
    openedBySubject: "staff-1",
    openedAt: AT,
    updatedAt: AT,
    slaDueAt: "2026-10-20T10:00:00.000Z",
    resolvedAt: null,
    closedAt: null,
    kind: "STANDARD",
    restricted: false,
    branchCode: null,
    teamId: null,
    escalatedAt: null,
    version: 0,
    ...overrides
  };
}

function view(overrides = {}) {
  return { state: state(overrides), linkedRequestIds: [] };
}

async function withServer(service, verifier, run) {
  const app = createApp({ logger: silentLogger, cases: { verifier, service } });
  const server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  const { port } = server.address();
  try {
    await run(`http://127.0.0.1:${port}`);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

function fakeService(overrides = {}) {
  const calls = { create: [], get: [], list: [], command: [] };
  const service = {
    create: async (p, tenantId, request, idempotency) => {
      calls.create.push({ principal: p, tenantId, request, idempotency });
      return overrides.create ?? { ok: true, view: view() };
    },
    get: async (_principal, tenantId, caseId) => {
      calls.get.push({ tenantId, caseId });
      return overrides.get === undefined ? view() : overrides.get;
    },
    list: async (_principal, query) => {
      calls.list.push(query);
      return overrides.list ?? { cases: [view()], nextCursor: null };
    },
    command: async (p, tenantId, caseId, command, idempotency) => {
      calls.command.push({ principal: p, tenantId, caseId, command, idempotency });
      return overrides.command ?? { ok: true, view: view() };
    }
  };
  return { service, calls };
}

const casesUrl = (base, tenant = TENANT) => `${base}/api/v1/tenants/${tenant}/cases`;
const auth = (correlation = "corr_case-1") => ({
  authorization: "Bearer test-token",
  "x-correlation-id": correlation
});

function json() {
  return { "content-type": "application/json", ...auth() };
}

/** A valid POST header set, including the required Idempotency-Key. */
function jsonKeyed(key = "idem-key-case-1") {
  return { ...json(), "idempotency-key": key };
}

// ── Authorization ────────────────────────────────────────────────────────────

test("an unauthenticated request is refused before any service call", async () => {
  const { service, calls } = fakeService();
  const verifier = { verify: async () => principal() };

  await withServer(service, verifier, async (base) => {
    const res = await fetch(casesUrl(base));
    assert.equal(res.status, 401);
    assert.equal((await res.json()).error.code, "BANKOS_AUTH_INVALID_TOKEN");
  });

  assert.equal(calls.list.length, 0);
});

test("a caller without case.view cannot read", async () => {
  const { service } = fakeService();
  const verifier = { verify: async () => principal({ permissions: ["case.create"] }) };

  await withServer(service, verifier, async (base) => {
    const res = await fetch(casesUrl(base), { headers: auth() });
    assert.equal(res.status, 403);
    assert.equal((await res.json()).error.code, "BANKOS_AUTH_PERMISSION_DENIED");
  });
});

test("the URL tenant cannot differ from the authenticated tenant", async () => {
  const { service } = fakeService();
  const verifier = { verify: async () => principal() };

  await withServer(service, verifier, async (base) => {
    const res = await fetch(casesUrl(base, OTHER_TENANT), { headers: auth() });
    assert.equal(res.status, 403);
    assert.equal((await res.json()).error.code, "BANKOS_AUTH_TENANT_MISMATCH");
  });
});

// ── Create ───────────────────────────────────────────────────────────────────

test("create requires the documented fields and rejects unknown ones", async () => {
  const { service, calls } = fakeService();
  const verifier = { verify: async () => principal() };

  await withServer(service, verifier, async (base) => {
    const missing = await fetch(casesUrl(base), {
      method: "POST",
      headers: jsonKeyed(),
      body: JSON.stringify({})
    });
    assert.equal(missing.status, 400);
    const missingBody = await missing.json();
    assert.equal(missingBody.error.code, "BANKOS_VALIDATION_ERROR");
    assert.deepEqual(
      missingBody.error.details.map((detail) => detail.field).sort(),
      ["case_type", "summary"]
    );

    const unknown = await fetch(casesUrl(base), {
      method: "POST",
      headers: jsonKeyed(),
      body: JSON.stringify({ case_type: "CUSTOMER_COMPLAINT", summary: "x", created_at: AT })
    });
    assert.equal(unknown.status, 400);
    assert.equal((await unknown.json()).error.details[0].code, "unknown_field");
  });

  assert.equal(calls.create.length, 0);
});

test("create maps the body to the service request and returns 201", async () => {
  const { service, calls } = fakeService();
  const verifier = { verify: async () => principal() };

  await withServer(service, verifier, async (base) => {
    const res = await fetch(casesUrl(base), {
      method: "POST",
      headers: jsonKeyed(),
      body: JSON.stringify({
        case_type: "CUSTOMER_COMPLAINT",
        summary: "Customer reports a duplicate debit",
        priority: "HIGH",
        customer_reference: "CUST-1001",
        sla_due_at: "2026-10-20T10:00:00.000Z",
        request_id: REQUEST_ID
      })
    });

    assert.equal(res.status, 201);
    const body = await res.json();
    assert.equal(body.id, CASE_ID);
    assert.equal(body.status, "NEW");
    assert.equal(body.version, 0);
    assert.deepEqual(body.linked_request_ids, []);
    // Derived fields are present and typed.
    assert.equal(typeof body.age_ms, "number");
    assert.equal(typeof body.sla_state, "string");
    assert.equal(body.sla_due_at, "2026-10-20T10:00:00.000Z");
  });

  const [{ tenantId, request }] = calls.create;
  assert.equal(tenantId, TENANT);
  assert.deepEqual(request, {
    caseType: "CUSTOMER_COMPLAINT",
    summary: "Customer reports a duplicate debit",
    priority: "HIGH",
    customerReference: "CUST-1001",
    slaDueAt: "2026-10-20T10:00:00.000Z",
    requestId: REQUEST_ID
  });
});

// ── Idempotency ──────────────────────────────────────────────────────────────

test("a state-changing request without an Idempotency-Key is refused before the service", async () => {
  const { service, calls } = fakeService();
  const verifier = { verify: async () => principal() };

  await withServer(service, verifier, async (base) => {
    const res = await fetch(casesUrl(base), {
      method: "POST",
      headers: json(),
      body: JSON.stringify({ case_type: "CUSTOMER_COMPLAINT", summary: "x" })
    });
    assert.equal(res.status, 400);
    assert.equal((await res.json()).error.code, "BANKOS_IDEMPOTENCY_KEY_REQUIRED");
  });

  assert.equal(calls.create.length, 0);
});

test("a short Idempotency-Key is refused as invalid", async () => {
  const { service, calls } = fakeService();
  const verifier = { verify: async () => principal() };

  await withServer(service, verifier, async (base) => {
    const res = await fetch(casesUrl(base), {
      method: "POST",
      headers: jsonKeyed("short"),
      body: JSON.stringify({ case_type: "CUSTOMER_COMPLAINT", summary: "x" })
    });
    assert.equal(res.status, 400);
    assert.equal((await res.json()).error.code, "BANKOS_IDEMPOTENCY_KEY_INVALID");
  });

  assert.equal(calls.create.length, 0);
});

test("the key, operation and a stable fingerprint reach the service", async () => {
  const { service, calls } = fakeService();
  const verifier = { verify: async () => principal() };
  const body = { case_type: "CUSTOMER_COMPLAINT", summary: "x" };

  await withServer(service, verifier, async (base) => {
    const res = await fetch(casesUrl(base), {
      method: "POST",
      headers: jsonKeyed("idem-key-create-1"),
      body: JSON.stringify(body)
    });
    assert.equal(res.status, 201);
  });

  const [{ idempotency }] = calls.create;
  assert.equal(idempotency.key, "idem-key-create-1");
  assert.equal(idempotency.operation, "case.create");
  assert.match(idempotency.fingerprint, /^[0-9a-f]{64}$/);
  assert.match(idempotency.at, /^\d{4}-\d{2}-\d{2}T/);
});

test("a replay is 200, not a second 201", async () => {
  const { service } = fakeService({ create: { ok: true, view: view(), replayed: true } });
  const verifier = { verify: async () => principal() };

  await withServer(service, verifier, async (base) => {
    const res = await fetch(casesUrl(base), {
      method: "POST",
      headers: jsonKeyed(),
      body: JSON.stringify({ case_type: "CUSTOMER_COMPLAINT", summary: "x" })
    });
    assert.equal(res.status, 200);
    assert.equal((await res.json()).id, CASE_ID);
  });
});

test("command fingerprints include the target case", async () => {
  const { service, calls } = fakeService();
  const verifier = { verify: async () => principal() };

  await withServer(service, verifier, async (base) => {
    const res = await fetch(`${casesUrl(base)}/${CASE_ID}/assign`, {
      method: "POST",
      headers: jsonKeyed("idem-key-assign-1"),
      body: JSON.stringify({ assignee_subject: "staff-2", expected_version: 0 })
    });
    assert.equal(res.status, 200);
  });

  const [{ idempotency }] = calls.command;
  assert.equal(idempotency.operation, "case.assign");
  assert.match(idempotency.fingerprint, /^[0-9a-f]{64}$/);
});

// ── Read ─────────────────────────────────────────────────────────────────────

test("a missing case is a 404 with the documented code", async () => {
  const { service } = fakeService({ get: null });
  const verifier = { verify: async () => principal() };

  await withServer(service, verifier, async (base) => {
    const res = await fetch(`${casesUrl(base)}/${CASE_ID}`, { headers: auth() });
    assert.equal(res.status, 404);
    assert.equal((await res.json()).error.code, "BANKOS_CASE_NOT_FOUND");
  });
});

test("a malformed case id is a validation error, not a miss", async () => {
  const { service, calls } = fakeService();
  const verifier = { verify: async () => principal() };

  await withServer(service, verifier, async (base) => {
    const res = await fetch(`${casesUrl(base)}/not-a-uuid`, { headers: auth() });
    assert.equal(res.status, 400);
    assert.equal((await res.json()).error.details[0].field, "caseId");
  });

  assert.equal(calls.get.length, 0);
});

test("read returns the case with its linked requests", async () => {
  const { service } = fakeService({
    get: { state: state({ status: "ASSIGNED", assigneeSubject: "staff-2" }), linkedRequestIds: [REQUEST_ID] }
  });
  const verifier = { verify: async () => principal() };

  await withServer(service, verifier, async (base) => {
    const res = await fetch(`${casesUrl(base)}/${CASE_ID}`, { headers: auth() });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.status, "ASSIGNED");
    assert.equal(body.assignee_subject, "staff-2");
    assert.deepEqual(body.linked_request_ids, [REQUEST_ID]);
  });
});

// ── List ─────────────────────────────────────────────────────────────────────

test("list rejects unknown parameters and out-of-range limits", async () => {
  const { service, calls } = fakeService();
  const verifier = { verify: async () => principal() };

  await withServer(service, verifier, async (base) => {
    const unknown = await fetch(`${casesUrl(base)}?sort=opened_at`, { headers: auth() });
    assert.equal(unknown.status, 400);
    assert.equal((await unknown.json()).error.details[0].field, "sort");

    const tooLarge = await fetch(`${casesUrl(base)}?limit=500`, { headers: auth() });
    assert.equal(tooLarge.status, 400);
  });

  assert.equal(calls.list.length, 0);
});

test("list applies defaults and echoes the effective query", async () => {
  const { service, calls } = fakeService();
  const verifier = { verify: async () => principal() };

  await withServer(service, verifier, async (base) => {
    const res = await fetch(`${casesUrl(base)}?status=NEW&case_type=CUSTOMER_COMPLAINT`, {
      headers: auth()
    });
    assert.equal(res.status, 200);
    const body = await res.json();

    assert.equal(body.page.limit, 50);
    assert.equal(body.page.has_more, false);
    assert.equal(body.page.next_cursor, null);
    assert.deepEqual(body.page.filters, { status: "NEW", case_type: "CUSTOMER_COMPLAINT" });
    assert.equal(body.data.length, 1);
  });

  const [query] = calls.list;
  assert.equal(query.limit, 50);
  assert.equal(query.status, "NEW");
  assert.equal(query.caseType, "CUSTOMER_COMPLAINT");
});

// ── Commands ─────────────────────────────────────────────────────────────────

test("assign requires case.assign and fills the actor from the principal", async () => {
  const { service, calls } = fakeService();
  const verifier = { verify: async () => principal() };

  await withServer(service, verifier, async (base) => {
    const res = await fetch(`${casesUrl(base)}/${CASE_ID}/assign`, {
      method: "POST",
      headers: jsonKeyed(),
      body: JSON.stringify({ assignee_subject: "staff-2", expected_version: 0 })
    });
    assert.equal(res.status, 200);
  });

  const [{ command }] = calls.command;
  assert.equal(command.type, "assign");
  assert.equal(command.actor, "staff-1");
  assert.equal(command.assigneeSubject, "staff-2");
  assert.equal(command.expectedVersion, 0);
});

test("a caller without case.assign cannot assign, even with case.update", async () => {
  const { service } = fakeService();
  const verifier = { verify: async () => principal({ permissions: ["case.view", "case.update"] }) };

  await withServer(service, verifier, async (base) => {
    const res = await fetch(`${casesUrl(base)}/${CASE_ID}/assign`, {
      method: "POST",
      headers: jsonKeyed(),
      body: JSON.stringify({ assignee_subject: "staff-2", expected_version: 0 })
    });
    assert.equal(res.status, 403);
    assert.equal((await res.json()).error.details[0].message, "Permission required: case.assign.");
  });
});

test("status transitions carry the target and require case.update", async () => {
  const { service, calls } = fakeService();
  const verifier = { verify: async () => principal() };

  await withServer(service, verifier, async (base) => {
    const res = await fetch(`${casesUrl(base)}/${CASE_ID}/status`, {
      method: "POST",
      headers: jsonKeyed(),
      body: JSON.stringify({ status: "IN_PROGRESS", expected_version: 0 })
    });
    assert.equal(res.status, 200);
  });

  const [{ command }] = calls.command;
  assert.equal(command.type, "transition");
  assert.equal(command.targetStatus, "IN_PROGRESS");
});

test("close and reopen require case.close", async () => {
  const { service, calls } = fakeService();
  const verifier = { verify: async () => principal() };

  await withServer(service, verifier, async (base) => {
    const close = await fetch(`${casesUrl(base)}/${CASE_ID}/close`, {
      method: "POST",
      headers: jsonKeyed(),
      body: JSON.stringify({ expected_version: 0 })
    });
    assert.equal(close.status, 200);

    const reopen = await fetch(`${casesUrl(base)}/${CASE_ID}/reopen`, {
      method: "POST",
      headers: jsonKeyed(),
      body: JSON.stringify({ expected_version: 0, reason: "Customer disagrees" })
    });
    assert.equal(reopen.status, 200);
  });

  assert.deepEqual(
    calls.command.map((call) => call.command.targetStatus),
    ["CLOSED", "IN_PROGRESS"]
  );

  const deniedVerifier = { verify: async () => principal({ permissions: ["case.view", "case.update"] }) };
  const denied = fakeService();
  await withServer(denied.service, deniedVerifier, async (base) => {
    const res = await fetch(`${casesUrl(base)}/${CASE_ID}/close`, {
      method: "POST",
      headers: jsonKeyed(),
      body: JSON.stringify({ expected_version: 0 })
    });
    assert.equal(res.status, 403);
  });
});

test("expected_version must be a non-negative integer", async () => {
  const { service, calls } = fakeService();
  const verifier = { verify: async () => principal() };

  await withServer(service, verifier, async (base) => {
    const res = await fetch(`${casesUrl(base)}/${CASE_ID}/close`, {
      method: "POST",
      headers: jsonKeyed(),
      body: JSON.stringify({ expected_version: -1 })
    });
    assert.equal(res.status, 400);
    assert.equal((await res.json()).error.details[0].field, "expected_version");
  });

  assert.equal(calls.command.length, 0);
});

// ── Domain error mapping ─────────────────────────────────────────────────────

test("domain errors map to the documented envelope codes", async () => {
  const verifier = { verify: async () => principal() };
  const cases = [
    [{ code: "not_found", message: "gone" }, 404, "BANKOS_CASE_NOT_FOUND"],
    [{ code: "version_conflict", message: "stale" }, 409, "BANKOS_RESOURCE_VERSION_CONFLICT"],
    [{ code: "invalid_transition", message: "A NEW case cannot move to CLOSED." }, 409, "BANKOS_INVALID_STATE"],
    [{ code: "resolution_note_required", message: "note" }, 409, "BANKOS_CASE_RESOLUTION_REQUIRED"],
    [{ code: "assignee_required", message: "assignee" }, 400, "BANKOS_VALIDATION_ERROR"],
    [{ code: "unknown_actor", message: "no staff row" }, 403, "BANKOS_AUTH_PERMISSION_DENIED"],
    [{ code: "link_target_not_found", message: "no request" }, 404, "BANKOS_REQUEST_NOT_FOUND"],
    [{ code: "idempotency_conflict", message: "reused" }, 409, "BANKOS_IDEMPOTENCY_KEY_REUSED"],
    [{ code: "idempotency_expired", message: "expired" }, 409, "BANKOS_IDEMPOTENCY_RECORD_EXPIRED"],
    [{ code: "idempotency_in_progress", message: "running" }, 409, "BANKOS_INVALID_STATE"],
    [{ code: "unknown_outcome", message: "unknown" }, 409, "BANKOS_INVALID_STATE"]
  ];

  for (const [error, status, code] of cases) {
    const { service } = fakeService({ command: { ok: false, error } });
    await withServer(service, verifier, async (base) => {
      const res = await fetch(`${casesUrl(base)}/${CASE_ID}/close`, {
        method: "POST",
        headers: jsonKeyed(),
        body: JSON.stringify({ expected_version: 0 })
      });
      assert.equal(res.status, status, `status for ${error.code}`);
      assert.equal((await res.json()).error.code, code, `code for ${error.code}`);
    });
  }
});

test("create maps an unknown actor and a missing link target", async () => {
  const verifier = { verify: async () => principal() };
  const body = { case_type: "CUSTOMER_COMPLAINT", summary: "x" };

  for (const [error, status, code] of [
    [{ code: "unknown_actor", message: "no staff row" }, 403, "BANKOS_AUTH_PERMISSION_DENIED"],
    [{ code: "link_target_not_found", message: "no request" }, 404, "BANKOS_REQUEST_NOT_FOUND"]
  ]) {
    const { service } = fakeService({ create: { ok: false, error } });
    await withServer(service, verifier, async (base) => {
      const res = await fetch(casesUrl(base), {
        method: "POST",
        headers: jsonKeyed(),
        body: JSON.stringify(body)
      });
      assert.equal(res.status, status);
      assert.equal((await res.json()).error.code, code);
    });
  }
});