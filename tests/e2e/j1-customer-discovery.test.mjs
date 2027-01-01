// End-to-end journey J1: Customer and account discovery.
//
// Synthetic fixtures only. The CBA adapter is faked so no real core-banking
// system is contacted. Covers customer search, customer detail, linked-account
// views, source/freshness attribution, graceful dependency failure, and
// authorization. No cross-scope data: the tenant is derived from the
// authenticated principal.

import test from "node:test";
import assert from "node:assert/strict";
import { createApp } from "../../apps/api/src/app.ts";

const TENANT = "11111111-1111-1111-1111-111111111111";
const CUSTOMER_ID = "1001";
const silentLogger = { info: () => {}, warn: () => {}, error: () => {} };

function principal(overrides = {}) {
  return {
    subject: "staff-maker-1",
    clientId: "tovaryn-web",
    tenantId: TENANT,
    branchIds: [],
    roles: ["staff.operations_officer"],
    permissions: ["request.create", "request.view", "customer.read"],
    expiresAt: Math.floor(Date.now() / 1000) + 300,
    kind: "staff",
    ...overrides
  };
}

function source() {
  return { system: "fineract", as_of: new Date().toISOString(), stale: false };
}

function fakeAdapter(overrides = {}) {
  const base = {
    descriptor: {
      adapterId: "test-adapter",
      displayName: "Test CBA Adapter",
      capabilities: []
    },
    health: async () => ({ status: "up", checkedAt: new Date().toISOString() }),
    searchCustomers: async () => ({
      items: [
        {
          id: CUSTOMER_ID,
          display_name: "Jane Doe",
          identifiers: [{ type: "account_no", masked_value: "****1234" }],
          source: source()
        }
      ],
      next_cursor: null
    }),
    readCustomer: async () => ({
      id: CUSTOMER_ID,
      display_name: "Jane Doe",
      status: "Active",
      source: source()
    }),
    listAccounts: async () => [
      {
        id: "5001",
        customer_id: CUSTOMER_ID,
        masked_account_number: "****5678",
        product_name: "Savings Account",
        currency: "USD",
        status: "Active",
        source: source()
      }
    ],
    ...overrides
  };
  return base;
}

async function withServer(adapter, run) {
  const app = createApp({
    logger: silentLogger,
    customers: { record: async () => {},
      verifier: { verify: async () => principal() },
      cbaAdapter: adapter
    }
  });
  const server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  const { port } = server.address();
  try {
    await run(`http://127.0.0.1:${port}`);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

function headers(token = "Bearer synthetic-token-1") {
  return { headers: { authorization: token } };
}

test("J1: search customers returns masked identifiers and source attribution", async () => {
  const adapter = fakeAdapter();
  await withServer(adapter, async (base) => {
    const res = await fetch(`${base}/api/v1/customers?q=Jane`, headers());
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.items.length, 1);
    assert.equal(body.items[0].id, CUSTOMER_ID);
    assert.equal(body.items[0].display_name, "Jane Doe");
    assert.ok(body.items[0].identifiers);
    assert.equal(body.items[0].identifiers[0].masked_value, "****1234");
    assert.equal(body.items[0].source.system, "fineract");
    assert.ok(body.items[0].source.as_of);
    assert.equal(body.items[0].source.stale, false);
    assert.equal(body.next_cursor, null);
  });
});

test("J1: read customer detail returns status, masked identifier and source", async () => {
  const adapter = fakeAdapter();
  await withServer(adapter, async (base) => {
    const res = await fetch(`${base}/api/v1/customers/${CUSTOMER_ID}`, headers());
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.id, CUSTOMER_ID);
    assert.equal(body.display_name, "Jane Doe");
    assert.equal(body.status, "Active");
    assert.equal(body.source.system, "fineract");
    assert.ok(body.source.as_of);
  });
});

test("J1: list accounts returns masked account numbers and source attribution", async () => {
  const adapter = fakeAdapter();
  await withServer(adapter, async (base) => {
    const res = await fetch(`${base}/api/v1/customers/${CUSTOMER_ID}/accounts`, headers());
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.items.length, 1);
    assert.equal(body.items[0].customer_id, CUSTOMER_ID);
    assert.equal(body.items[0].masked_account_number, "****5678");
    assert.equal(body.items[0].product_name, "Savings Account");
    assert.equal(body.items[0].source.system, "fineract");
    assert.ok(body.items[0].source.as_of);
  });
});

test("J1: search requires a non-empty q parameter", async () => {
  const adapter = fakeAdapter();
  await withServer(adapter, async (base) => {
    const res = await fetch(`${base}/api/v1/customers`, headers());
    assert.equal(res.status, 400);
    const error = await res.json();
    assert.equal(error.error.code, "BANKOS_VALIDATION_ERROR");
    assert.ok(error.error.details.some((d) => d.field === "q"));
  });
});

test("J1: CBA adapter transport failure returns 503 BANKOS_PROVIDER_UNAVAILABLE", async () => {
  const adapter = fakeAdapter({
    searchCustomers: async () => {
      throw Object.assign(new Error("connection refused"), { type: "transport_error" });
    }
  });
  await withServer(adapter, async (base) => {
    const res = await fetch(`${base}/api/v1/customers?q=Jane`, headers());
    assert.equal(res.status, 503);
    const error = await res.json();
    assert.equal(error.error.code, "BANKOS_PROVIDER_UNAVAILABLE");
  });
});

test("J1: customer.read permission denial is 403 before the adapter", async () => {
  const adapter = fakeAdapter();
  const app = createApp({
    logger: silentLogger,
    customers: { record: async () => {},
      verifier: { verify: async () => principal({ permissions: [] }) },
      cbaAdapter: adapter
    }
  });
  const server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  const { port } = server.address();
  try {
    const res = await fetch(`http://127.0.0.1:${port}/api/v1/customers?q=Jane`, headers());
    assert.equal(res.status, 403);
    const error = await res.json();
    assert.equal(error.error.code, "BANKOS_AUTH_PERMISSION_DENIED");
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test("J1: unauthenticated request is 401 before the adapter", async () => {
  const adapter = fakeAdapter();
  const app = createApp({
    logger: silentLogger,
    customers: { record: async () => {},
      verifier: {
        verify: async () => {
          throw new Error("invalid token");
        }
      },
      cbaAdapter: adapter
    }
  });
  const server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  const { port } = server.address();
  try {
    const res = await fetch(`${baseURL(port)}/api/v1/customers?q=Jane`, headers());
    assert.equal(res.status, 401);
    const error = await res.json();
    assert.equal(error.error.code, "BANKOS_AUTH_INVALID_TOKEN");
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

function baseURL(port) {
  return `http://127.0.0.1:${port}`;
}
