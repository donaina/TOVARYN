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
