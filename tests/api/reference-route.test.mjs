// Offices, legal forms and request reasons (issue #185): who may read them, and
// what a core banking failure looks like. Vendor mapping is in tests/contract.

import test from "node:test";
import assert from "node:assert/strict";

import { createApp } from "../../apps/api/src/app.ts";

const TENANT = "11111111-1111-1111-1111-111111111111";
const OTHER_TENANT = "99999999-9999-9999-9999-999999999999";
const silentLogger = { info: () => {}, warn: () => {}, error: () => {} };
const principal = (overrides = {}) => ({
  subject: "staff-1", clientId: "staff-web", tenantId: TENANT, branchIds: [], roles: [], permissions: ["customer.read", "request.view"],
  expiresAt: Math.floor(Date.now() / 1000) + 300, kind: "staff", ...overrides
});

async function withServer(who, run, fail = null) {
  const calls = [];
  const read = (name, items) => async (...args) => {
    calls.push([name, ...args]);
    if (fail) throw fail;
    return items;
  };
  const verifier = { verify: async () => who };
  const app = createApp({
    logger: silentLogger,
    reference: { verifier, cbaAdapter: { listOffices: read("offices", [{ id: "1", name: "Head Office" }]), listLegalForms: read("forms", [{ id: "2", name: "Entity" }]) } },
    requestReasons: { verifier, store: { list: read("reasons", [{ code: "customer_request", label: "Customer asked", active: true }]) } }
  });
  const server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  const get = async (path, headers = { authorization: "Bearer t" }) => {
    const res = await fetch(`http://127.0.0.1:${server.address().port}/api/v1/${path}`, { headers });
    return { status: res.status, body: await res.json() };
  };
  try {
    await run(get, calls);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

const reasons = (tenant = TENANT, type = "PHONE_CHANGE") => `tenants/${tenant}/request-reasons?request_type=${type}`;

test("the lists carry ids as the create command expects them", async () => {
  await withServer(principal(), async (get, calls) => {
    assert.deepEqual((await get("offices")).body, { items: [{ id: 1, name: "Head Office" }] });
    assert.deepEqual((await get("legal-forms")).body, { items: [{ id: 2, name: "Entity" }] });
    assert.deepEqual((await get(reasons())).body, { items: [{ code: "customer_request", label: "Customer asked", active: true }] });
    assert.deepEqual(calls, [["offices", { tenantId: TENANT }], ["forms", { tenantId: TENANT }], ["reasons", TENANT, "PHONE_CHANGE"]]);
  });
});

test("nothing is read without a token, the permission and the caller's own institution", async () => {
  await withServer(principal({ permissions: [] }), async (get, calls) => {
    for (const path of ["offices", "legal-forms", reasons()]) {
      assert.equal((await get(path, {})).status, 401, path);
      assert.equal((await get(path)).status, 403, path);
    }
    assert.deepEqual(calls, []);
  });
  await withServer(principal(), async (get, calls) => {
    assert.equal((await get(reasons(OTHER_TENANT))).status, 403);
    assert.equal((await get(reasons(TENANT, "LOAN"))).status, 400);
    assert.deepEqual(calls, []);
  });
  await withServer(principal({ tenantId: null }), async (get) => assert.equal((await get("offices")).status, 403));
});

test("a core banking failure is reported, not shown as an empty list", async () => {
  const down = Object.assign(new Error("secret host detail"), { type: "transport_error" });
  await withServer(principal(), async (get) => {
    const res = await get("offices");
    assert.equal(res.status, 503);
    assert.doesNotMatch(JSON.stringify(res.body), /secret host/);
  }, down);
});
