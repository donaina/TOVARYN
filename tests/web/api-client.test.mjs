// Web API client against the API's real response shapes (issue #140).

import test from "node:test";
import assert from "node:assert/strict";

import { listCustomerAccounts } from "../../apps/web/lib/api.ts";

test("listCustomerAccounts unwraps the API's { items } page", async () => {
  const account = { id: "1", customer_id: "1", masked_account_number: "*****0001", status: "Active", source: { system: "cba", as_of: "2026-12-11T00:00:00Z" } };
  const original = globalThis.fetch;
  let seen;
  globalThis.fetch = async (url, init) => {
    seen = { url, init };
    return new Response(JSON.stringify({ items: [account] }), { status: 200, headers: { "Content-Type": "application/json" } });
  };
  try {
    const accounts = await listCustomerAccounts("1");
    assert.ok(Array.isArray(accounts), "the page renders an array, not the wrapper");
    assert.deepEqual(accounts, [account]);
    assert.equal(seen.url, "/web/api/v1/customers/1/accounts");
    assert.equal(seen.init.credentials, "same-origin");
  } finally {
    globalThis.fetch = original;
  }
});

test("listSavingsProducts follows the cursor and keeps only active products", async () => {
  const { listSavingsProducts } = await import("../../apps/web/lib/api.ts");
  const p = (id, isActive = true) => ({ id, name: `P${id}`, shortName: `P${id}`, currency: "USD", isActive, activationPolicy: "approval_required", source: { system: "cba", as_of: "2026-12-11T00:00:00Z" } });
  const original = globalThis.fetch;
  const urls = [];
  globalThis.fetch = async (url) => {
    urls.push(url);
    const body = url.includes("cursor=") ? { items: [p(3, false)], next_cursor: null } : { items: [p(1), p(2)], next_cursor: "abc" };
    return new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } });
  };
  try {
    const products = await listSavingsProducts();
    assert.deepEqual(products.map((x) => x.id), [1, 2]);
    assert.deepEqual(urls, ["/web/api/v1/savings-products?limit=100", "/web/api/v1/savings-products?limit=100&cursor=abc"]);
  } finally {
    globalThis.fetch = original;
  }
});

test("checkSavingsProductEligibility encodes the client id as a query parameter", async () => {
  const { checkSavingsProductEligibility } = await import("../../apps/web/lib/api.ts");
  const original = globalThis.fetch;
  let seen;
  globalThis.fetch = async (url) => {
    seen = url;
    return new Response(JSON.stringify({ productId: 1, clientId: 5, eligible: true, reason: "ok" }), { status: 200, headers: { "Content-Type": "application/json" } });
  };
  try {
    assert.equal((await checkSavingsProductEligibility(1, "5&x=1")).eligible, true);
    assert.equal(seen, "/web/api/v1/savings-products/1/eligibility?clientId=5%26x%3D1");
  } finally {
    globalThis.fetch = original;
  }
});
