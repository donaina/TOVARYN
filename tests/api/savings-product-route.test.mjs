// Savings product catalogue read API boundary (issue #141).
//
// The adapter is faked: these tests cover who may read, what may be sent,
// paging, the wire shape and how adapter errors map to the envelope. The
// vendor mapping is covered in tests/contract/cba-adapter.test.mjs.

import test from "node:test";
import assert from "node:assert/strict";

import { createApp } from "../../apps/api/src/app.ts";
import { encodeProductCursor } from "../../apps/api/src/http/savings-product-routes.ts";

const TENANT = "11111111-1111-1111-1111-111111111111";
const silentLogger = { info: () => {}, warn: () => {}, error: () => {} };
const SOURCE = { system: "core", as_of: "2026-12-11T00:00:00Z", stale: false };

function principal(overrides = {}) {
  return {
    subject: "staff-1",
    tenantId: TENANT,
    branchIds: [],
    roles: ["staff.maker"],
    permissions: ["customer.read"],
    expiresAt: Math.floor(Date.now() / 1000) + 300,
    kind: "staff",
    ...overrides
  };
}

const product = (id, extra = {}) => ({
  id: String(id),
  name: `Product ${id}`,
  short_name: `P${id}`,
  currency: "USD",
  interest_rate: 1.5,
  is_active: true,
  activation_policy: "approval_required",
  source: SOURCE,
  ...extra
});

function fakeAdapter(overrides = {}) {
  const calls = { list: [], read: [], eligibility: [] };
  const adapter = {
    descriptor: { adapterId: "test", displayName: "Test", capabilities: [] },
    health: async () => ({ status: "up" }),
    listSavingsProducts: async (params) => {
      calls.list.push(params);
      if (overrides.listError) throw overrides.listError;
      return overrides.products ?? [product(2), product(1)];
    },
    readSavingsProduct: async (params) => {
      calls.read.push(params);
      if (overrides.readError) throw overrides.readError;
      return product(params.productId);
    },
    checkSavingsEligibility: async (params) => {
      calls.eligibility.push(params);
      if (overrides.eligibilityError) throw overrides.eligibilityError;
      return overrides.eligibility ?? { eligible: true, reason_code: "eligible", source: SOURCE };
    }
  };
  return { adapter, calls };
}

async function withServer(adapter, verifier, run) {
  const app = createApp({ logger: silentLogger, savingsProducts: { verifier, cbaAdapter: adapter } });
  const server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  try {
    await run(`http://127.0.0.1:${server.address().port}`);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

const auth = { authorization: "Bearer test-token" };
const allowed = { verify: async () => principal() };
const adapterError = (type) => Object.assign(new Error(type), { type });

test("an unauthenticated request is refused before any adapter call", async () => {
  const { adapter, calls } = fakeAdapter();
  await withServer(adapter, allowed, async (base) => {
    for (const path of ["/api/v1/savings-products", "/api/v1/savings-products/1", "/api/v1/savings-products/1/eligibility?clientId=1", "/api/v1/offices/1/savings-products"]) {
      const res = await fetch(base + path);
      assert.equal(res.status, 401, path);
    }
  });
  assert.equal(calls.list.length + calls.read.length + calls.eligibility.length, 0);
});

test("a caller without customer.read is refused on every route", async () => {
  const { adapter, calls } = fakeAdapter();
  const verifier = { verify: async () => principal({ permissions: ["case.view"] }) };
  await withServer(adapter, verifier, async (base) => {
    for (const path of ["/api/v1/savings-products", "/api/v1/savings-products/1", "/api/v1/savings-products/1/eligibility?clientId=1", "/api/v1/offices/1/savings-products"]) {
      const res = await fetch(base + path, { headers: auth });
      assert.equal(res.status, 403, path);
      assert.equal((await res.json()).error.code, "BANKOS_AUTH_PERMISSION_DENIED");
    }
  });
  assert.equal(calls.list.length + calls.read.length + calls.eligibility.length, 0);
});

test("a principal without a tenant is refused", async () => {
  const { adapter, calls } = fakeAdapter();
  const verifier = { verify: async () => principal({ tenantId: null }) };
  await withServer(adapter, verifier, async (base) => {
    const res = await fetch(`${base}/api/v1/savings-products`, { headers: auth });
    assert.equal(res.status, 403);
  });
  assert.equal(calls.list.length, 0);
});

test("the list is sorted, mapped to the contract and carries source", async () => {
  const { adapter, calls } = fakeAdapter();
  await withServer(adapter, allowed, async (base) => {
    const res = await fetch(`${base}/api/v1/savings-products`, { headers: auth });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.deepEqual(body.items.map((p) => p.id), [1, 2]);
    assert.deepEqual(body.items[0], {
      id: 1,
      name: "Product 1",
      shortName: "P1",
      currency: "USD",
      isActive: true,
      activationPolicy: "approval_required",
      source: SOURCE,
      interestRate: 1.5
    });
    assert.equal(body.next_cursor, null);
  });
  assert.deepEqual(calls.list, [{ tenantId: TENANT, officeId: undefined }]);
});

test("pages are cut with an opaque cursor and end with null", async () => {
  const products = Array.from({ length: 5 }, (_, i) => product(i + 1));
  const { adapter } = fakeAdapter({ products });
  await withServer(adapter, allowed, async (base) => {
    const first = await (await fetch(`${base}/api/v1/savings-products?limit=2`, { headers: auth })).json();
    assert.deepEqual(first.items.map((p) => p.id), [1, 2]);
    const second = await (await fetch(`${base}/api/v1/savings-products?limit=2&cursor=${first.next_cursor}`, { headers: auth })).json();
    assert.deepEqual(second.items.map((p) => p.id), [3, 4]);
    const third = await (await fetch(`${base}/api/v1/savings-products?limit=2&cursor=${second.next_cursor}`, { headers: auth })).json();
    assert.deepEqual(third.items.map((p) => p.id), [5]);
    assert.equal(third.next_cursor, null);
  });
});

test("invalid limit, cursor and ids are 400 without an adapter call", async () => {
  const { adapter, calls } = fakeAdapter();
  await withServer(adapter, allowed, async (base) => {
    for (const path of [
      "/api/v1/savings-products?limit=0",
      "/api/v1/savings-products?limit=101",
      "/api/v1/savings-products?limit=abc",
      "/api/v1/savings-products?cursor=not!valid",
      `/api/v1/savings-products?cursor=${Buffer.from("x:1").toString("base64url")}`,
      "/api/v1/savings-products?officeId=0",
      "/api/v1/savings-products?officeId=1%20OR%201",
      "/api/v1/savings-products/abc",
      "/api/v1/savings-products/0",
      "/api/v1/savings-products/1/eligibility",
      "/api/v1/savings-products/1/eligibility?clientId=-1",
      "/api/v1/offices/abc/savings-products"
    ]) {
      const res = await fetch(base + path, { headers: auth });
      assert.equal(res.status, 400, path);
      assert.equal((await res.json()).error.code, "BANKOS_VALIDATION_ERROR", path);
    }
  });
  assert.equal(calls.list.length + calls.read.length + calls.eligibility.length, 0);
});

test("a cursor this API issued is accepted", async () => {
  const { adapter } = fakeAdapter();
  await withServer(adapter, allowed, async (base) => {
    const res = await fetch(`${base}/api/v1/savings-products?cursor=${encodeProductCursor(1)}`, { headers: auth });
    assert.deepEqual((await res.json()).items.map((p) => p.id), [2]);
  });
});

test("office routes pass the office to the adapter and map an unknown office to 404", async () => {
  const { adapter, calls } = fakeAdapter();
  await withServer(adapter, allowed, async (base) => {
    assert.equal((await fetch(`${base}/api/v1/offices/7/savings-products`, { headers: auth })).status, 200);
    assert.equal((await fetch(`${base}/api/v1/savings-products?officeId=7`, { headers: auth })).status, 200);
  });
  assert.deepEqual(calls.list.map((c) => c.officeId), ["7", "7"]);

  const missing = fakeAdapter({ listError: adapterError("not_found") });
  await withServer(missing.adapter, allowed, async (base) => {
    assert.equal((await fetch(`${base}/api/v1/offices/9/savings-products`, { headers: auth })).status, 404);
  });
});

test("a single product is read and an unknown one is 404", async () => {
  const { adapter, calls } = fakeAdapter();
  await withServer(adapter, allowed, async (base) => {
    const res = await fetch(`${base}/api/v1/savings-products/3`, { headers: auth });
    assert.equal(res.status, 200);
    assert.equal((await res.json()).id, 3);
  });
  assert.deepEqual(calls.read, [{ tenantId: TENANT, productId: "3" }]);

  const missing = fakeAdapter({ readError: adapterError("not_found") });
  await withServer(missing.adapter, allowed, async (base) => {
    assert.equal((await fetch(`${base}/api/v1/savings-products/3`, { headers: auth })).status, 404);
  });
});

test("eligibility reports eligible and not-active customers with a neutral reason", async () => {
  const yes = fakeAdapter();
  await withServer(yes.adapter, allowed, async (base) => {
    const body = await (await fetch(`${base}/api/v1/savings-products/1/eligibility?clientId=5`, { headers: auth })).json();
    assert.deepEqual(Object.keys(body).sort(), ["clientId", "eligible", "productId", "reason"]);
    assert.equal(body.eligible, true);
    assert.equal(body.productId, 1);
    assert.equal(body.clientId, 5);
  });
  assert.deepEqual(yes.calls.eligibility, [{ tenantId: TENANT, productId: "1", customerId: "5" }]);

  const no = fakeAdapter({ eligibility: { eligible: false, reason_code: "customer_not_active", source: SOURCE } });
  await withServer(no.adapter, allowed, async (base) => {
    const body = await (await fetch(`${base}/api/v1/savings-products/1/eligibility?clientId=5`, { headers: auth })).json();
    assert.equal(body.eligible, false);
    assert.match(body.reason, /only for active customers/);
  });
});

test("CBA failures map to 503 and unknown errors to 500 without leaking detail", async () => {
  const down = fakeAdapter({ listError: adapterError("transport_error"), eligibilityError: adapterError("server_error") });
  await withServer(down.adapter, allowed, async (base) => {
    const list = await fetch(`${base}/api/v1/savings-products`, { headers: auth });
    assert.equal(list.status, 503);
    assert.equal((await list.json()).error.code, "BANKOS_PROVIDER_UNAVAILABLE");
    assert.equal((await fetch(`${base}/api/v1/savings-products/1/eligibility?clientId=1`, { headers: auth })).status, 503);
  });
  const odd = fakeAdapter({ readError: new Error("vendor stack trace") });
  await withServer(odd.adapter, allowed, async (base) => {
    const res = await fetch(`${base}/api/v1/savings-products/1`, { headers: auth });
    assert.equal(res.status, 500);
    assert.doesNotMatch(await res.text(), /vendor stack trace/);
  });
});
