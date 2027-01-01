// Customer read API boundary (ticket B10).
//
// The adapter is faked so these tests are about the boundary: who may act, what
// may be sent, how CBA adapter errors map to the standard envelope, and what the
// wire contract looks like. Adapter→neutral mapping is covered by
// tests/contract/cba-adapter.test.mjs.
//
//     npm test

import test from "node:test";
import assert from "node:assert/strict";

import { createApp } from "../../apps/api/src/app.ts";

const TENANT = "11111111-1111-1111-1111-111111111111";
const CUSTOMER_ID = "44444444-0000-0000-0000-000000000004";

const silentLogger = { info: () => {}, warn: () => {}, error: () => {} };

function principal(overrides = {}) {
  return {
    subject: "staff-1",
    tenantId: TENANT,
    branchIds: [],
    roles: ["staff.operations_manager"],
    permissions: ["customer.read"],
    expiresAt: Math.floor(Date.now() / 1000) + 300,
    kind: "staff",
    ...overrides
  };
}

async function withServer(adapter, verifier, run) {
  const app = createApp({ logger: silentLogger, customers: { record: async () => {}, verifier, cbaAdapter: adapter } });
  const server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  const { port } = server.address();
  try {
    await run(`http://127.0.0.1:${port}`);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

function fakeAdapter(overrides = {}) {
  const calls = { search: [], read: [], accounts: [] };
  const defaultSearch = {
    items: [
      {
        id: CUSTOMER_ID,
        display_name: "A. Customer",
        identifiers: [{ type: "tax_id", masked_value: "***-**1234" }],
        source: { system: "core", as_of: "2026-01-01T00:00:00Z" }
      }
    ],
    next_cursor: null
  };
  const defaultRead = {
    id: CUSTOMER_ID,
    display_name: "A. Customer",
    identifiers: [{ type: "tax_id", masked_value: "***-**1234" }],
    source: { system: "core", as_of: "2026-01-01T00:00:00Z" },
    status: "active",
    operational_context: ["retail"]
  };
  const defaultAccounts = [
    {
      id: "55555555-0000-0000-0000-000000000005",
      customer_id: CUSTOMER_ID,
      masked_account_number: "****1234",
      product_name: "Everyday Account",
      currency: "USD",
      status: "active",
      source: { system: "core", as_of: "2026-01-01T00:00:00Z" }
    }
  ];
  const adapter = {
    descriptor: { adapterId: "test-adapter", displayName: "Test", capabilities: [] },
    health: async () => ({ status: "up" }),
    searchCustomers: async (params) => {
      calls.search.push(params);
      if (overrides.searchError) throw overrides.searchError;
      return overrides.searchResult ?? defaultSearch;
    },
    readCustomer: async (params) => {
      calls.read.push(params);
      if (overrides.readError) throw overrides.readError;
      return overrides.readResult !== undefined ? overrides.readResult : defaultRead;
    },
    listAccounts: async (params) => {
      calls.accounts.push(params);
      if (overrides.accountsError) throw overrides.accountsError;
      return overrides.accountsResult ?? defaultAccounts;
    }
  };
  return { adapter, calls };
}

const customersUrl = (base) => `${base}/api/v1/customers`;
const customerUrl = (base, customerId = CUSTOMER_ID) => `${base}/api/v1/customers/${customerId}`;
const accountsUrl = (base, customerId = CUSTOMER_ID) => `${base}/api/v1/customers/${customerId}/accounts`;
const auth = (correlation = "corr_cust-1") => ({
  authorization: "Bearer test-token",
  "x-correlation-id": correlation
});

// ── Authorization ────────────────────────────────────────────────────────────

test("an unauthenticated request is refused before any adapter call", async () => {
  const { adapter, calls } = fakeAdapter();
  const verifier = { verify: async () => principal() };

  await withServer(adapter, verifier, async (base) => {
    const res = await fetch(customersUrl(base));
    assert.equal(res.status, 401);
    assert.equal((await res.json()).error.code, "BANKOS_AUTH_INVALID_TOKEN");
  });

  assert.equal(calls.search.length, 0);
});

test("a caller without customer.read cannot search", async () => {
  const { adapter } = fakeAdapter();
  const verifier = { verify: async () => principal({ permissions: ["case.view"] }) };

  await withServer(adapter, verifier, async (base) => {
    const res = await fetch(`${customersUrl(base)}?q=smith`, { headers: auth() });
    assert.equal(res.status, 403);
    assert.equal((await res.json()).error.code, "BANKOS_AUTH_PERMISSION_DENIED");
  });
});

// ── Search ───────────────────────────────────────────────────────────────────

test("search rejects a missing or empty q", async () => {
  const { adapter, calls } = fakeAdapter();
  const verifier = { verify: async () => principal() };

  await withServer(adapter, verifier, async (base) => {
    const missing = await fetch(customersUrl(base), { headers: auth() });
    assert.equal(missing.status, 400);
    assert.equal((await missing.json()).error.code, "BANKOS_VALIDATION_ERROR");

    const empty = await fetch(`${customersUrl(base)}?q=`, { headers: auth() });
    assert.equal(empty.status, 400);
  });

  assert.equal(calls.search.length, 0);
});

test("search rejects an out-of-range limit", async () => {
  const { adapter, calls } = fakeAdapter();
  const verifier = { verify: async () => principal() };

  await withServer(adapter, verifier, async (base) => {
    const tooLarge = await fetch(`${customersUrl(base)}?q=smith&limit=500`, { headers: auth() });
    assert.equal(tooLarge.status, 400);
    assert.equal((await tooLarge.json()).error.code, "BANKOS_VALIDATION_ERROR");
  });

  assert.equal(calls.search.length, 0);
});

test("search returns mapped customer summaries and next cursor", async () => {
  const { adapter, calls } = fakeAdapter({
    searchResult: {
      items: [
        {
          id: CUSTOMER_ID,
          display_name: "A. Customer",
          identifiers: [{ type: "tax_id", masked_value: "***-**1234" }],
          source: { system: "core", as_of: "2026-01-01T00:00:00Z" }
        }
      ],
      next_cursor: "cursor-2"
    }
  });
  const verifier = { verify: async () => principal() };

  await withServer(adapter, verifier, async (base) => {
    const res = await fetch(`${customersUrl(base)}?q=smith&limit=10`, { headers: auth() });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.items.length, 1);
    assert.equal(body.items[0].id, CUSTOMER_ID);
    assert.equal(body.items[0].display_name, "A. Customer");
    assert.equal(body.next_cursor, "cursor-2");
  });

  const [params] = calls.search;
  assert.equal(params.tenantId, TENANT);
  assert.equal(params.query, "smith");
  assert.equal(params.limit, 10);
  assert.equal(params.cursor, undefined);
});

test("search applies default limit when omitted", async () => {
  const { adapter, calls } = fakeAdapter();
  const verifier = { verify: async () => principal() };

  await withServer(adapter, verifier, async (base) => {
    const res = await fetch(`${customersUrl(base)}?q=smith`, { headers: auth() });
    assert.equal(res.status, 200);
  });

  const [params] = calls.search;
  assert.equal(params.limit, 20);
});

// ── Read ─────────────────────────────────────────────────────────────────────

test("a not-found customer is a 404 with the documented code", async () => {
  const { adapter } = fakeAdapter({ readResult: null });
  const verifier = { verify: async () => principal() };

  await withServer(adapter, verifier, async (base) => {
    const res = await fetch(customerUrl(base), { headers: auth() });
    assert.equal(res.status, 404);
    assert.equal((await res.json()).error.code, "BANKOS_ROUTE_NOT_FOUND");
  });
});

test("read returns the mapped customer detail", async () => {
  const { adapter, calls } = fakeAdapter({
    readResult: {
      id: CUSTOMER_ID,
      display_name: "A. Customer",
      identifiers: [{ type: "tax_id", masked_value: "***-**1234" }],
      source: { system: "core", as_of: "2026-01-01T00:00:00Z" },
      status: "active",
      operational_context: ["retail"]
    }
  });
  const verifier = { verify: async () => principal() };

  await withServer(adapter, verifier, async (base) => {
    const res = await fetch(customerUrl(base), { headers: auth() });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.id, CUSTOMER_ID);
    assert.equal(body.display_name, "A. Customer");
    assert.equal(body.status, "active");
    assert.deepEqual(body.operational_context, ["retail"]);
    assert.deepEqual(body.source, { system: "core", as_of: "2026-01-01T00:00:00Z" });
  });

  const [params] = calls.read;
  assert.equal(params.tenantId, TENANT);
  assert.equal(params.customerId, CUSTOMER_ID);
});

// ── Accounts ─────────────────────────────────────────────────────────────────

test("list accounts returns masked account summaries", async () => {
  const { adapter, calls } = fakeAdapter();
  const verifier = { verify: async () => principal() };

  await withServer(adapter, verifier, async (base) => {
    const res = await fetch(accountsUrl(base), { headers: auth() });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.items.length, 1);
    assert.equal(body.items[0].id, "55555555-0000-0000-0000-000000000005");
    assert.equal(body.items[0].customer_id, CUSTOMER_ID);
    assert.equal(body.items[0].masked_account_number, "****1234");
    assert.equal(body.items[0].product_name, "Everyday Account");
    assert.equal(body.items[0].currency, "USD");
    assert.equal(body.items[0].status, "active");
    assert.deepEqual(body.items[0].source, { system: "core", as_of: "2026-01-01T00:00:00Z" });
  });

  const [params] = calls.accounts;
  assert.equal(params.tenantId, TENANT);
  assert.equal(params.customerId, CUSTOMER_ID);
});

// ── Adapter error mapping ────────────────────────────────────────────────────

test("transport errors map to 503", async () => {
  const transportError = new Error("core banking is unreachable");
  transportError.type = "transport_error";
  const { adapter } = fakeAdapter({
    searchError: transportError
  });
  const verifier = { verify: async () => principal() };

  await withServer(adapter, verifier, async (base) => {
    const res = await fetch(`${customersUrl(base)}?q=smith`, { headers: auth() });
    assert.equal(res.status, 503);
    assert.equal((await res.json()).error.code, "BANKOS_PROVIDER_UNAVAILABLE");
  });
});

test("not_found adapter errors map to 404", async () => {
  const notFoundError = new Error("customer does not exist");
  notFoundError.type = "not_found";
  const { adapter } = fakeAdapter({
    readError: notFoundError
  });
  const verifier = { verify: async () => principal() };

  await withServer(adapter, verifier, async (base) => {
    const res = await fetch(customerUrl(base), { headers: auth() });
    assert.equal(res.status, 404);
  });
});

test("validation adapter errors map to 400", async () => {
  const validationError = new Error("bad search text");
  validationError.type = "validation";
  const { adapter } = fakeAdapter({
    searchError: validationError
  });
  const verifier = { verify: async () => principal() };

  await withServer(adapter, verifier, async (base) => {
    const res = await fetch(`${customersUrl(base)}?q=smith`, { headers: auth() });
    assert.equal(res.status, 400);
    assert.equal((await res.json()).error.code, "BANKOS_VALIDATION_ERROR");
  });
});
