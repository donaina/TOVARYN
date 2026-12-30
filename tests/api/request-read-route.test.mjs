// Request detail and queue API boundary (ticket B04a.1).
//
// The store is faked so these tests are about the boundary: authorization,
// tenant isolation, query validation, cursor handling and the exact wire shape.
// PostgreSQL behaviour is covered in tests/db/request-read-store.test.mjs.

import test from "node:test";
import assert from "node:assert/strict";

import { createApp } from "../../apps/api/src/app.ts";
import { encodeRequestCursor, maskPhoneNumber, summarizeStoredCommand } from "../../apps/api/src/domain/request-read.ts";

const TENANT = "11111111-1111-1111-1111-111111111111";
const OTHER_TENANT = "99999999-9999-9999-9999-999999999999";
const REQUEST_ID = "22222222-0000-0000-0000-000000000002";
const OPERATION_ID = "44444444-0000-0000-0000-000000000004";
const AT = "2026-10-19T10:00:00.000Z";
const UPDATED = "2026-10-19T10:05:00.000Z";
const SLA_DUE = "2026-10-20T10:00:00.000Z";

const silentLogger = { info: () => {}, warn: () => {}, error: () => {} };

function principal(overrides = {}) {
  return {
    subject: "staff-1",
    clientId: "staff-web",
    tenantId: TENANT,
    branchIds: [],
    roles: ["staff.operations_officer"],
    permissions: ["request.view"],
    expiresAt: Math.floor(Date.now() / 1000) + 300,
    kind: "staff",
    ...overrides
  };
}

function detail(overrides = {}) {
  return {
    requestId: REQUEST_ID,
    requestType: "PHONE_CHANGE",
    version: 0,
    branchReference: null,
    makerSubject: "staff-9",
    makerName: "Synthetic Maker",
    customerReference: "CUST-1001",
    command: { new_phone_masked: "*****0000" },
    status: "PENDING_APPROVAL",
    outcomeStatus: "NOT_ATTEMPTED",
    createdAt: AT,
    updatedAt: UPDATED,
    resolvedAt: null,
    evidenceReference: null,
    reasonCode: "customer_request",
    assigneeSubject: null,
    operationId: null,
    externalReference: null,
    settledByStaff: false,
    ...overrides
  };
}

function item(overrides = {}) {
  return {
    requestId: REQUEST_ID,
    requestType: "PHONE_CHANGE",
    status: "PENDING_APPROVAL",
    outcomeStatus: "NOT_ATTEMPTED",
    version: 0,
    assigneeSubject: null,
    createdAt: AT,
    updatedAt: UPDATED,
    slaDueAt: SLA_DUE,
    makerSubject: "staff-9",
    makerName: "Synthetic Maker",
    branchReference: null,
    customerReference: "CUST-1001",
    applicantName: null,
    ...overrides
  };
}

async function withServer(store, verifier, run) {
  const app = createApp({ logger: silentLogger, requests: { verifier, store } });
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
  const calls = { get: [], list: [] };
  const store = {
    get: async (tenantId, requestId) => {
      calls.get.push({ tenantId, requestId });
      return overrides.get === undefined ? detail() : overrides.get;
    },
    list: async (query) => {
      calls.list.push(query);
      return overrides.list ?? { items: [item()], nextCursor: null };
    }
  };
  return { store, calls };
}

const detailUrl = (base, id = REQUEST_ID) => `${base}/api/v1/operational-requests/${id}`;
const queueUrl = (base, tenant = TENANT) => `${base}/api/v1/tenants/${tenant}/operational-requests`;
const auth = (correlation = "corr_request-read-1") => ({
  authorization: "Bearer test-token",
  "x-correlation-id": correlation
});

// ── Detail: authorization and identity ───────────────────────────────────────

test("an unauthenticated detail request is refused before the store", async () => {
  const { store, calls } = fakeStore();
  const verifier = { verify: async () => principal() };

  await withServer(store, verifier, async (base) => {
    const res = await fetch(detailUrl(base));
    assert.equal(res.status, 401);
    assert.equal((await res.json()).error.code, "BANKOS_AUTH_INVALID_TOKEN");
  });

  assert.equal(calls.get.length, 0);
});

test("detail requires request.view", async () => {
  const { store, calls } = fakeStore();
  const verifier = { verify: async () => principal({ permissions: [] }) };

  await withServer(store, verifier, async (base) => {
    const res = await fetch(detailUrl(base), { headers: auth() });
    assert.equal(res.status, 403);
    assert.equal((await res.json()).error.code, "BANKOS_AUTH_PERMISSION_DENIED");
  });

  assert.equal(calls.get.length, 0);
});

test("detail rejects a malformed request id before the store", async () => {
  const { store, calls } = fakeStore();
  const verifier = { verify: async () => principal() };

  await withServer(store, verifier, async (base) => {
    const res = await fetch(detailUrl(base, "not-a-uuid"), { headers: auth() });
    assert.equal(res.status, 400);
    const body = await res.json();
    assert.equal(body.error.code, "BANKOS_VALIDATION_ERROR");
    assert.equal(body.error.details[0].field, "requestId");
  });

  assert.equal(calls.get.length, 0);
});

test("a tenant-less principal cannot use the detail route", async () => {
  const { store, calls } = fakeStore();
  const verifier = {
    verify: async () => principal({ tenantId: null, permissions: ["request.view", "platform.cross_tenant"] })
  };

  await withServer(store, verifier, async (base) => {
    const res = await fetch(detailUrl(base), { headers: auth() });
    assert.equal(res.status, 403);
    const body = await res.json();
    assert.equal(body.error.code, "BANKOS_AUTH_TENANT_MISMATCH");
    assert.match(body.error.message, /tenant context/i);
  });

  assert.equal(calls.get.length, 0);
});

test("detail returns 404 without inventing a request", async () => {
  const { store, calls } = fakeStore({ get: null });
  const verifier = { verify: async () => principal() };

  await withServer(store, verifier, async (base) => {
    const res = await fetch(detailUrl(base), { headers: auth() });
    assert.equal(res.status, 404);
    assert.equal((await res.json()).error.code, "BANKOS_REQUEST_NOT_FOUND");
  });

  assert.deepEqual(calls.get, [{ tenantId: TENANT, requestId: REQUEST_ID }]);
});

// ── Detail: wire contract ────────────────────────────────────────────────────

test("detail returns only the documented request fields and latest operation reference", async () => {
  const { store } = fakeStore({
    get: detail({
      outcomeStatus: "UNKNOWN",
      resolvedAt: null,
      evidenceReference: "doc-ref-synthetic-1",
      operationId: OPERATION_ID,
      externalReference: "CBA-REF-SYNTHETIC-1"
    })
  });
  const verifier = { verify: async () => principal() };

  await withServer(store, verifier, async (base) => {
    const res = await fetch(detailUrl(base), { headers: auth() });
    assert.equal(res.status, 200);
    const body = await res.json();

    assert.deepEqual(body, {
      id: REQUEST_ID,
      request_type: "PHONE_CHANGE",
      version: 0,
      maker: { subject: "staff-9", display_name: "Synthetic Maker" },
      status: "PENDING_APPROVAL",
      outcome_status: "UNKNOWN",
      reason_code: "customer_request",
      assignee_subject: null,
      settled_by_staff: false,
      created_at: AT,
      updated_at: UPDATED,
      evidence_reference: "doc-ref-synthetic-1",
      operation_id: OPERATION_ID,
      external_reference: "CBA-REF-SYNTHETIC-1"
    });

    // This caller lacks customer.read, so customer data is absent. The branch
    // and decision fields are never part of the detail contract.
    for (const forbidden of [
      "customer_reference",
      "command",
      "branch_reference",
      "account_reference",
      "decision_note",
      "sla_due_at"
    ]) {
      assert.equal(forbidden in body, false, `${forbidden} leaked into the detail response`);
    }
  });
});

test("detail adds the customer and command for a caller with customer.read", async () => {
  const { store } = fakeStore();
  const verifier = { verify: async () => principal({ permissions: ["request.view", "customer.read"] }) };

  await withServer(store, verifier, async (base) => {
    const body = await (await fetch(detailUrl(base), { headers: auth() })).json();
    assert.equal(body.customer_reference, "CUST-1001");
    assert.deepEqual(body.command, { new_phone_masked: "*****0000" });
  });
});

test("detail refuses a request outside the caller's branches", async () => {
  const { store } = fakeStore({ get: detail({ branchReference: "branch-2" }) });
  for (const [branchIds, status] of [[["branch-1"], 403], [["branch-2"], 200], [[], 200]]) {
    const verifier = { verify: async () => principal({ branchIds, permissions: ["request.view", "customer.read"] }) };
    await withServer(store, verifier, async (base) => {
      const res = await fetch(detailUrl(base), { headers: auth() });
      assert.equal(res.status, status, JSON.stringify(branchIds));
      if (status === 403) {
        const body = await res.json();
        assert.equal(body.error.details[0].code, "out_of_scope_branch");
        assert.doesNotMatch(JSON.stringify(body), /CUST-1001|0000"/);
      }
    });
  }
});

test("a stored command is summarized with the phone masked, or not at all", () => {
  const phone = summarizeStoredCommand("PHONE_CHANGE", "CUST-1", { mobile_no: "+2348000001234" });
  assert.deepEqual(phone, { new_phone_masked: "*****1234" });
  assert.equal(maskPhoneNumber("12345"), "*****", "a short number is hidden completely");
  assert.deepEqual(
    summarizeStoredCommand("SAVINGS_APPLICATION", "7", {
      client_id: 7, product_id: 3, date_format: "yyyy-MM-dd", locale: "en", submitted_on_date: "2026-12-30"
    }),
    { product_id: 3, submitted_on_date: "2026-12-30" }
  );
  assert.equal(summarizeStoredCommand("PHONE_CHANGE", "CUST-1", null), null);
  assert.equal(summarizeStoredCommand("OTHER", "CUST-1", { mobile_no: "+2348000001234" }), null);
});

// ── Queue: authorization and tenant isolation ────────────────────────────────

test("an unauthenticated queue request is refused before the store", async () => {
  const { store, calls } = fakeStore();
  const verifier = { verify: async () => principal() };

  await withServer(store, verifier, async (base) => {
    const res = await fetch(queueUrl(base));
    assert.equal(res.status, 401);
  });

  assert.equal(calls.list.length, 0);
});

test("the queue requires request.view", async () => {
  const { store, calls } = fakeStore();
  const verifier = { verify: async () => principal({ permissions: [] }) };

  await withServer(store, verifier, async (base) => {
    const res = await fetch(queueUrl(base), { headers: auth() });
    assert.equal(res.status, 403);
  });

  assert.equal(calls.list.length, 0);
});

test("the queue URL tenant cannot differ from the authenticated tenant", async () => {
  const { store, calls } = fakeStore();
  const verifier = { verify: async () => principal() };

  await withServer(store, verifier, async (base) => {
    const res = await fetch(queueUrl(base, OTHER_TENANT), { headers: auth() });
    assert.equal(res.status, 403);
    assert.equal((await res.json()).error.code, "BANKOS_AUTH_TENANT_MISMATCH");
  });

  assert.equal(calls.list.length, 0);
});

// ── Queue: query validation ──────────────────────────────────────────────────

test("the queue rejects unknown and invalid query values before the store", async () => {
  const { store, calls } = fakeStore();
  const verifier = { verify: async () => principal() };

  await withServer(store, verifier, async (base) => {
    const cases = [
      [`${queueUrl(base)}?unknown=1`, "unknown_parameter", "unknown"],
      [`${queueUrl(base)}?status=SUCCEEDED`, "not_allowed", "status"],
      [`${queueUrl(base)}?limit=0`, "out_of_range", "limit"],
      [`${queueUrl(base)}?limit=101`, "out_of_range", "limit"],
      [`${queueUrl(base)}?limit=two`, "invalid", "limit"],
      [`${queueUrl(base)}?request_type=`, "invalid", "request_type"],
      [`${queueUrl(base)}?assignee_subject=`, "invalid", "assignee_subject"],
      [`${queueUrl(base)}?outcome_status=DONE`, "not_allowed", "outcome_status"],
      [`${queueUrl(base)}?customer_reference=`, "invalid", "customer_reference"],
      [`${queueUrl(base)}?cursor=not-a-cursor`, "invalid", "cursor"]
    ];

    for (const [url, code, field] of cases) {
      const res = await fetch(url, { headers: auth() });
      assert.equal(res.status, 400, url);
      const body = await res.json();
      assert.equal(body.error.code, "BANKOS_VALIDATION_ERROR", url);
      assert.ok(
        body.error.details.some((detail) => detail.code === code && detail.field === field),
        `${url} did not report ${field}/${code}: ${JSON.stringify(body.error.details)}`
      );
    }
  });

  assert.equal(calls.list.length, 0);
});

// ── Queue: mapping and wire contract ────────────────────────────────────────

test("the queue maps filters, limit and cursor to the store and returns the page envelope", async () => {
  const cursor = { createdAt: AT, id: REQUEST_ID };
  const next = { createdAt: UPDATED, id: "33333333-0000-0000-0000-000000000003" };
  const { store, calls } = fakeStore({
    list: {
      items: [
        item({
          requestType: "PHONE_CHANGE",
          status: "APPROVED",
          outcomeStatus: "SUCCEEDED",
          version: 3,
          assigneeSubject: "staff-2",
          slaDueAt: null
        })
      ],
      nextCursor: next
    }
  });
  const verifier = { verify: async () => principal() };

  await withServer(store, verifier, async (base) => {
    const url = new URL(queueUrl(base));
    url.searchParams.set("status", "APPROVED");
    url.searchParams.set("request_type", "PHONE_CHANGE");
    url.searchParams.set("assignee_subject", "staff-2");
    url.searchParams.set("limit", "10");
    url.searchParams.set("cursor", encodeRequestCursor(cursor));

    const res = await fetch(url, { headers: auth() });
    assert.equal(res.status, 200);
    const body = await res.json();

    assert.deepEqual(calls.list, [
      {
        tenantId: TENANT,
        limit: 10,
        cursor,
        status: "APPROVED",
        requestType: "PHONE_CHANGE",
        assigneeSubject: "staff-2"
      }
    ]);

    assert.deepEqual(body, {
      items: [
        {
          id: REQUEST_ID,
          status: "APPROVED",
          outcome_status: "SUCCEEDED",
          created_at: AT,
          updated_at: UPDATED,
          request_type: "PHONE_CHANGE",
          version: 3,
          assignee_subject: "staff-2",
          sla_due_at: null,
          maker: { subject: "staff-9", display_name: "Synthetic Maker" }
        }
      ],
      next_cursor: encodeRequestCursor(next)
    });

    // This caller lacks customer.read.
    for (const forbidden of [
      "customer_reference",
      "applicant_name",
      "branch_reference",
      "account_reference",
      "operation_id",
      "external_reference",
      "decision_note",
      "evidence_reference"
    ]) {
      assert.equal(forbidden in body.items[0], false, `${forbidden} leaked into the queue response`);
    }
  });
});

test("an empty queue returns an empty items array and a null cursor", async () => {
  const { store } = fakeStore({ list: { items: [], nextCursor: null } });
  const verifier = { verify: async () => principal() };

  await withServer(store, verifier, async (base) => {
    const res = await fetch(queueUrl(base), { headers: auth() });
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { items: [], next_cursor: null });
  });
});

// ── Queue: customer context (issue #171) ────────────────────────────────────

test("the queue names the customer only to a caller who may open that request", async () => {
  const { store } = fakeStore({
    list: {
      items: [
        item({ branchReference: null }),
        item({ branchReference: "branch-1", customerReference: null, applicantName: "Amara Synthetic" }),
        item({ branchReference: "branch-2" })
      ],
      nextCursor: null
    }
  });
  const read = async (overrides) => {
    let body;
    await withServer(store, { verify: async () => principal(overrides) }, async (base) => {
      body = await (await fetch(queueUrl(base), { headers: auth() })).json();
    });
    return body.items.map((i) => [i.customer_reference, i.applicant_name]);
  };
  const permissions = ["request.view", "customer.read"];

  assert.deepEqual(await read({ permissions }), [["CUST-1001", null], [null, "Amara Synthetic"], ["CUST-1001", null]]);
  assert.deepEqual(
    await read({ permissions, branchIds: ["branch-1"] }),
    [["CUST-1001", null], [null, "Amara Synthetic"], [undefined, undefined]],
    "a request in another branch stays listed, without its customer"
  );
  assert.deepEqual(await read({}), [[undefined, undefined], [undefined, undefined], [undefined, undefined]]);
});

test("filtering by customer needs customer.read and stays inside the caller's branches", async () => {
  const { store, calls } = fakeStore();
  const ask = async (overrides) => {
    let status;
    await withServer(store, { verify: async () => principal(overrides) }, async (base) => {
      status = (await fetch(`${queueUrl(base)}?customer_reference=CUST-1001&outcome_status=UNKNOWN`, { headers: auth() })).status;
    });
    return status;
  };
  const permissions = ["request.view", "customer.read"];

  assert.equal(await ask({}), 403);
  assert.equal(calls.list.length, 0, "a refused filter never reaches the store");

  assert.equal(await ask({ permissions }), 200);
  assert.equal(await ask({ permissions, branchIds: ["branch-1"] }), 200);
  const filters = { tenantId: TENANT, limit: 25, cursor: null, outcomeStatus: "UNKNOWN", customerReference: "CUST-1001" };
  assert.deepEqual(calls.list, [filters, { ...filters, branchReferences: ["branch-1"] }]);
});
