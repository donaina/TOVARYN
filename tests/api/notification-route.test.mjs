// Notification API boundary (ticket B27a).
//
// The service is faked, so these tests are about the boundary: capability and
// tenant checks, the required Idempotency-Key, allowlisted bodies, correlation
// propagation and the error envelope. Persistence, dispatch and append-only
// enforcement are tested in tests/db/notification-store.test.mjs.
//
//     npm test

import test from "node:test";
import assert from "node:assert/strict";

import { createApp } from "../../apps/api/src/app.ts";

const TENANT = "11111111-1111-1111-1111-111111111111";
const OTHER_TENANT = "99999999-9999-9999-9999-999999999999";
const NOTIFICATION_ID = "66666666-0000-0000-0000-000000000006";
const REQUEST_ID = "33333333-3333-3333-3333-333333333333";
const AT = "2026-10-20T10:00:00.000Z";

const silentLogger = { info: () => {}, warn: () => {}, error: () => {} };

function principal(overrides = {}) {
  return {
    subject: "staff-1",
    tenantId: TENANT,
    branchIds: [],
    roles: ["staff.operations_officer"],
    permissions: ["notification.send", "notification.view"],
    expiresAt: Math.floor(Date.now() / 1000) + 300,
    kind: "staff",
    clientId: "tovaryn-web",
    ...overrides
  };
}

function view(overrides = {}) {
  return {
    notificationId: NOTIFICATION_ID,
    tenantId: TENANT,
    channel: "EMAIL",
    audience: "CUSTOMER",
    outcomeBasis: "KNOWN",
    recipientMasked: "s***@example.test",
    templateKey: "request.decision.approved",
    templateVersion: 1,
    status: "QUEUED",
    priority: "NORMAL",
    businessReferenceType: "OPERATIONAL_REQUEST",
    businessReferenceId: REQUEST_ID,
    expiresAt: null,
    attemptCount: 0,
    lastError: null,
    correlationId: "corr_notif-1",
    createdBySubject: "staff-1",
    createdAt: AT,
    updatedAt: AT,
    acceptedAt: null,
    deliveredAt: null,
    failedAt: null,
    expiredAt: null,
    cancelledAt: null,
    deliveries: [],
    receipt: null,
    ...overrides
  };
}

function fakeService(overrides = {}) {
  const calls = { create: [], get: [], list: [] };
  const service = {
    create: async (...args) => {
      calls.create.push(args);
      return overrides.create ?? { ok: true, view: view() };
    },
    get: async (...args) => {
      calls.get.push(args);
      return overrides.get === undefined ? view() : overrides.get;
    },
    list: async (query) => {
      calls.list.push(query);
      return overrides.list ?? { views: [view()], nextCursor: null };
    },
    recordReceipt: async () => {
      throw new Error("recordReceipt is not exposed over HTTP in B27a");
    }
  };
  return { service, calls };
}

async function withServer(service, verifier, run) {
  const app = createApp({ logger: silentLogger, notifications: { verifier, service } });
  const server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  const { port } = server.address();
  try {
    await run(`http://127.0.0.1:${port}`);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

const notificationsUrl = (base, tenant = TENANT) =>
  `${base}/api/v1/tenants/${tenant}/notifications`;
const auth = () => ({ authorization: "Bearer test-token", "x-correlation-id": "corr_notif-1" });
const json = () => ({ "content-type": "application/json", ...auth() });
const jsonKeyed = (key = "idem-notification-key-1") => ({ ...json(), "idempotency-key": key });

function body(overrides = {}) {
  return {
    template_key: "request.decision.approved",
    channel: "EMAIL",
    audience: "CUSTOMER",
    outcome_basis: "KNOWN",
    recipient_reference: "synthetic.customer@example.test",
    variables: { request_reference: "REQ-1001", customer_reference: "CUST-1001" },
    business_reference_type: "OPERATIONAL_REQUEST",
    business_reference_id: REQUEST_ID,
    ...overrides
  };
}

// ── Capability and tenant checks ─────────────────────────────────────────────

test("a caller without notification.send cannot request a notification", async () => {
  const { service, calls } = fakeService();
  const verifier = { verify: async () => principal({ permissions: ["notification.view"] }) };

  await withServer(service, verifier, async (base) => {
    const res = await fetch(notificationsUrl(base), {
      method: "POST",
      headers: jsonKeyed(),
      body: JSON.stringify(body())
    });
    assert.equal(res.status, 403);
    assert.equal((await res.json()).error.code, "BANKOS_AUTH_PERMISSION_DENIED");
    assert.equal(calls.create.length, 0);
  });
});

test("a caller from another tenant cannot create or read through the path tenant", async () => {
  const { service } = fakeService();
  const verifier = { verify: async () => principal({ tenantId: OTHER_TENANT }) };

  await withServer(service, verifier, async (base) => {
    const created = await fetch(notificationsUrl(base), {
      method: "POST",
      headers: jsonKeyed(),
      body: JSON.stringify(body())
    });
    assert.equal(created.status, 403);
    assert.equal((await created.json()).error.code, "BANKOS_AUTH_TENANT_MISMATCH");

    const read = await fetch(`${notificationsUrl(base)}/${NOTIFICATION_ID}`, { headers: auth() });
    assert.equal(read.status, 403);
    assert.equal((await read.json()).error.code, "BANKOS_AUTH_TENANT_MISMATCH");
  });
});

// ── Create boundary ─────────────────────────────────────────────────────────

test("the create request requires an Idempotency-Key", async () => {
  const { service, calls } = fakeService();
  const verifier = { verify: async () => principal() };

  await withServer(service, verifier, async (base) => {
    const res = await fetch(notificationsUrl(base), {
      method: "POST",
      headers: json(),
      body: JSON.stringify(body())
    });
    assert.equal(res.status, 400);
    assert.equal((await res.json()).error.code, "BANKOS_IDEMPOTENCY_KEY_REQUIRED");
    assert.equal(calls.create.length, 0);
  });
});

test("unknown fields, unsupported values and malformed variables are refused", async () => {
  const { service, calls } = fakeService();
  const verifier = { verify: async () => principal() };

  await withServer(service, verifier, async (base) => {
    const cases = [
      body({ scheduled_at: "2026-10-21T10:00:00.000Z" }),
      body({ channel: "SMS" }),
      body({ outcome_basis: "MAYBE" }),
      body({ variables: [] }),
      body({ variables: { request_reference: 1001 } }),
      body({ correlation_id: "caller-controlled" }),
      body({ recipient_reference: "x".repeat(255) })
    ];

    for (const [index, payload] of cases.entries()) {
      const res = await fetch(notificationsUrl(base), {
        method: "POST",
        headers: jsonKeyed(`idem-invalid-${index}`),
        body: JSON.stringify(payload)
      });
      assert.equal(res.status, 400, JSON.stringify(payload));
      assert.equal((await res.json()).error.code, "BANKOS_VALIDATION_ERROR");
    }

    assert.equal(calls.create.length, 0);
  });
});

test("a valid request is 201, carries the server correlation id and never returns the raw recipient", async () => {
  const { service, calls } = fakeService();
  const verifier = { verify: async () => principal() };

  await withServer(service, verifier, async (base) => {
    const res = await fetch(notificationsUrl(base), {
      method: "POST",
      headers: jsonKeyed("idem-notification-valid-1"),
      body: JSON.stringify(body())
    });

    assert.equal(res.status, 201);
    const payload = await res.json();
    assert.equal(payload.id, NOTIFICATION_ID);
    assert.equal(payload.recipient_masked, "s***@example.test");
    assert.equal(payload.status, "QUEUED");
    assert.equal(payload.template_key, "request.decision.approved");
    assert.equal(payload.template_version, 1);
    assert.equal(payload.correlation_id, "corr_notif-1");
    assert.deepEqual(payload.deliveries, []);
    assert.equal(payload.receipt, null);

    const serialized = JSON.stringify(payload);
    assert.doesNotMatch(serialized, /synthetic\.customer@example\.test/);
    assert.doesNotMatch(serialized, /REQ-1001/);
    assert.doesNotMatch(serialized, /CUST-1001/);
    assert.equal("recipient_reference" in payload, false);
    assert.equal("variables" in payload, false);

    assert.equal(calls.create.length, 1);
    const [calledPrincipal, tenantId, request, idempotency] = calls.create[0];
    assert.equal(calledPrincipal.subject, "staff-1");
    assert.equal(tenantId, TENANT);
    assert.equal(request.templateKey, "request.decision.approved");
    assert.equal(request.locale, "en");
    assert.equal(request.priority, "NORMAL");
    assert.equal(request.expiresAt, null);
    assert.equal(request.correlationId, "corr_notif-1");
    assert.deepEqual(request.variables, {
      request_reference: "REQ-1001",
      customer_reference: "CUST-1001"
    });
    assert.equal(idempotency.operation, "notification.send");
    assert.equal(idempotency.key, "idem-notification-valid-1");
    assert.equal(typeof idempotency.fingerprint, "string");
  });
});

test("a same-key replay is 200, not a second 201", async () => {
  const { service } = fakeService({ create: { ok: true, view: view(), replayed: true } });
  const verifier = { verify: async () => principal() };

  await withServer(service, verifier, async (base) => {
    const res = await fetch(notificationsUrl(base), {
      method: "POST",
      headers: jsonKeyed(),
      body: JSON.stringify(body())
    });
    assert.equal(res.status, 200);
  });
});

// ── Error mapping ───────────────────────────────────────────────────────────

test("template, recipient and provisional refusals keep their specific codes", async () => {
  const verifier = { verify: async () => principal() };
  const cases = [
    [
      { ok: false, error: { code: "template_not_found", message: "no template" } },
      400,
      "BANKOS_NOTIFICATION_TEMPLATE_NOT_FOUND"
    ],
    [
      { ok: false, error: { code: "recipient_blocked", message: "sandbox only" } },
      409,
      "BANKOS_NOTIFICATION_RECIPIENT_BLOCKED"
    ],
    [
      {
        ok: false,
        error: { code: "provisional_contact_refused", message: "staff only" }
      },
      409,
      "BANKOS_NOTIFICATION_PROVISIONAL_CONTACT_REFUSED"
    ],
    [
      { ok: false, error: { code: "variable_missing", message: "missing", field: "variables.customer_reference" } },
      400,
      "BANKOS_VALIDATION_ERROR"
    ],
    [
      { ok: false, error: { code: "idempotency_conflict", message: "reused" } },
      409,
      "BANKOS_IDEMPOTENCY_KEY_REUSED"
    ]
  ];

  for (const [result, status, code] of cases) {
    const { service } = fakeService({ create: result });
    await withServer(service, verifier, async (base) => {
      const res = await fetch(notificationsUrl(base), {
        method: "POST",
        headers: jsonKeyed(),
        body: JSON.stringify(body())
      });
      assert.equal(res.status, status);
      assert.equal((await res.json()).error.code, code);
    });
  }
});

// ── Read boundary ───────────────────────────────────────────────────────────

test("reading needs notification.view", async () => {
  const { service } = fakeService();
  const verifier = { verify: async () => principal({ permissions: ["notification.send"] }) };

  await withServer(service, verifier, async (base) => {
    const res = await fetch(`${notificationsUrl(base)}/${NOTIFICATION_ID}`, { headers: auth() });
    assert.equal(res.status, 403);
    assert.equal((await res.json()).error.code, "BANKOS_AUTH_PERMISSION_DENIED");
  });
});

test("a malformed notification id is a validation error; an unknown one is 404", async () => {
  const { service } = fakeService({ get: null });
  const verifier = { verify: async () => principal() };

  await withServer(service, verifier, async (base) => {
    const malformed = await fetch(`${notificationsUrl(base)}/not-a-uuid`, { headers: auth() });
    assert.equal(malformed.status, 400);

    const missing = await fetch(`${notificationsUrl(base)}/${NOTIFICATION_ID}`, { headers: auth() });
    assert.equal(missing.status, 404);
    assert.equal((await missing.json()).error.code, "BANKOS_NOTIFICATION_NOT_FOUND");
  });
});

test("the read model exposes delivery history and the receipt without contact data", async () => {
  const { service, calls } = fakeService({
    get: view({
      status: "PROVIDER_ACCEPTED",
      attemptCount: 1,
      acceptedAt: AT,
      deliveries: [
        {
          deliveryId: "77777777-0000-0000-0000-000000000007",
          notificationId: NOTIFICATION_ID,
          attemptNumber: 1,
          provider: "sandbox-email",
          status: "ACCEPTED",
          providerReference: "sandbox-abc123",
          errorCode: null,
          errorMessage: null,
          acceptedAt: AT,
          failedAt: null,
          createdAt: AT
        }
      ]
    })
  });
  const verifier = { verify: async () => principal() };

  await withServer(service, verifier, async (base) => {
    const res = await fetch(`${notificationsUrl(base)}/${NOTIFICATION_ID}`, { headers: auth() });
    assert.equal(res.status, 200);
    const payload = await res.json();

    assert.equal(payload.status, "PROVIDER_ACCEPTED");
    assert.equal(payload.delivered_at, null);
    assert.equal(payload.deliveries.length, 1);
    assert.equal(payload.deliveries[0].attempt, 1);
    assert.equal(payload.deliveries[0].status, "ACCEPTED");
    assert.equal(payload.deliveries[0].provider_reference, "sandbox-abc123");
    assert.equal(payload.receipt, null);

    assert.equal(calls.get[0][0], TENANT);
    assert.equal(calls.get[0][1], NOTIFICATION_ID);

    const serialized = JSON.stringify(payload);
    assert.doesNotMatch(serialized, /synthetic\.customer@example\.test/);
  });
});

// ── List (issue #183) ────────────────────────────────────────────────────────

test("listing notifications needs notification.view and the caller's own institution", async () => {
  for (const [who, tenant] of [[principal({ permissions: ["notification.send"] }), TENANT], [principal(), OTHER_TENANT]]) {
    const { service, calls } = fakeService();
    await withServer(service, { verify: async () => who }, async (base) => {
      assert.equal((await fetch(notificationsUrl(base, tenant), { headers: auth() })).status, 403);
      assert.equal((await fetch(notificationsUrl(base, tenant))).status, 401);
    });
    assert.equal(calls.list.length, 0);
  }
});

test("the list passes its filters on, pages, and shows no contact data or message values", async () => {
  const { service, calls } = fakeService({ list: { views: [view()], nextCursor: { createdAt: AT, id: NOTIFICATION_ID } } });
  await withServer(service, { verify: async () => principal() }, async (base) => {
    const first = await (await fetch(`${notificationsUrl(base)}?status=FAILED&business_reference_id=${REQUEST_ID}&limit=1`, { headers: auth() })).json();
    assert.equal(first.data[0].recipient_masked, "s***@example.test");
    assert.equal("variables" in first.data[0] || "recipient_reference" in first.data[0], false);
    assert.equal(first.page.has_more, true);
    const next = await fetch(`${notificationsUrl(base)}?cursor=${first.page.next_cursor}`, { headers: auth() });
    assert.equal(next.status, 200);
  });
  assert.deepEqual(calls.list[0], { tenantId: TENANT, limit: 1, cursor: null, status: "FAILED", businessReferenceId: REQUEST_ID });
  assert.deepEqual(calls.list[1], { tenantId: TENANT, limit: 50, cursor: { createdAt: AT, id: NOTIFICATION_ID } });
});

test("the list refuses unknown and malformed filters", async () => {
  const { service, calls } = fakeService();
  await withServer(service, { verify: async () => principal() }, async (base) => {
    for (const bad of ["status=LOST", "limit=0", "limit=201", "limit=x", "cursor=nope", "business_reference_id=1", "recipient=a", "status=FAILED&status=QUEUED"]) {
      assert.equal((await fetch(`${notificationsUrl(base)}?${bad}`, { headers: auth() })).status, 400, bad);
    }
  });
  assert.equal(calls.list.length, 0);
});
