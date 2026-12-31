// The customer filter on the case list (issue #179).

import test from "node:test";
import assert from "node:assert/strict";

import { createApp } from "../../apps/api/src/app.ts";
import { SESSION, verifierFor } from "../web/support/page-harness.mjs";

test("cases can be narrowed to one customer; a blank or repeated value is refused", async () => {
  const asked = [];
  const service = { list: async (_principal, q) => { asked.push(q); return { cases: [], nextCursor: null }; } };
  const server = createApp({ logger: { info() {}, warn() {}, error() {} }, cases: { verifier: verifierFor(["case.view"]), service } }).listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  try {
    const get = (query) => fetch(`http://127.0.0.1:${server.address().port}/api/v1/tenants/${SESSION.tenantId}/cases?${query}`, { headers: { authorization: "Bearer t" } });
    const ok = await get("customer_reference=1001");
    assert.equal(ok.status, 200);
    assert.deepEqual((await ok.json()).page.filters, { customer_reference: "1001" });
    assert.equal(asked[0].customerReference, "1001");
    for (const bad of ["customer_reference=", "customer_reference=1&customer_reference=2", `customer_reference=${"x".repeat(201)}`]) {
      assert.equal((await get(bad)).status, 400, bad);
    }
    assert.equal(asked.length, 1);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
