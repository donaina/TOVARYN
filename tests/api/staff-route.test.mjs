// Who is signed in, and the staff directory (issue #179).

import test from "node:test";
import assert from "node:assert/strict";

import { createApp } from "../../apps/api/src/app.ts";
import { PROVISIONAL_ROLES } from "../../apps/api/src/auth/model.ts";

const TENANT = "11111111-1111-1111-1111-111111111111";
const OTHER_TENANT = "99999999-9999-9999-9999-999999999999";

async function withApi({ permissions = ["staff.view", "case.view"], tenantId = TENANT, signedIn = true } = {}, fn) {
  const asked = [];
  const verifier = {
    verify: async () => {
      if (!signedIn) throw new Error("bad token");
      return { subject: "staff-1", clientId: null, tenantId, branchIds: [], roles: [], permissions, expiresAt: Math.floor(Date.now() / 1000) + 300, kind: "staff" };
    }
  };
  const store = {
    get: async (tenant, subject) => { asked.push([tenant, subject]); return subject === "staff-1" ? { subject, displayName: "Ada Maker" } : null; },
    list: async (tenant) => { asked.push([tenant]); return [{ subject: "staff-1", displayName: "Ada Maker", status: "ACTIVE", email: "not-for-the-wire" }]; }
  };
  const server = createApp({ logger: { info() {}, warn() {}, error() {} }, staff: { verifier, store } }).listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  try {
    const call = async (path, headers = { authorization: "Bearer t" }) => {
      const res = await fetch(`http://127.0.0.1:${server.address().port}${path}`, { headers });
      return { status: res.status, body: await res.json() };
    };
    await fn(call, asked);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

test("me returns the caller's own identity and permissions, and no token claims beyond them", async () => {
  await withApi({}, async (call, asked) => {
    const { status, body } = await call("/api/v1/me");
    assert.equal(status, 200);
    assert.deepEqual(body, { subject: "staff-1", tenant_id: TENANT, display_name: "Ada Maker", permissions: ["staff.view", "case.view"] });
    assert.deepEqual(asked, [[TENANT, "staff-1"]]);
  });
});

test("me works for an account with no institution, without a lookup", async () => {
  await withApi({ tenantId: null }, async (call, asked) => {
    const { body } = await call("/api/v1/me");
    assert.equal(body.tenant_id, null);
    assert.equal(body.display_name, null);
    assert.deepEqual(asked, []);
  });
});

test("me and the directory refuse a caller without a valid token", async () => {
  await withApi({ signedIn: false }, async (call) => {
    for (const path of ["/api/v1/me", `/api/v1/tenants/${TENANT}/staff`]) {
      assert.equal((await call(path)).status, 401);
      assert.equal((await call(path, {})).status, 401);
    }
  });
});

test("the directory returns names and ids only", async () => {
  await withApi({}, async (call) => {
    const { status, body } = await call(`/api/v1/tenants/${TENANT}/staff`);
    assert.equal(status, 200);
    assert.deepEqual(body, { items: [{ subject: "staff-1", display_name: "Ada Maker" }] });
  });
});

test("the directory needs staff.view and the caller's own institution", async () => {
  await withApi({ permissions: ["case.view"] }, async (call, asked) => {
    assert.equal((await call(`/api/v1/tenants/${TENANT}/staff`)).status, 403);
    assert.deepEqual(asked, []);
  });
  await withApi({}, async (call, asked) => {
    assert.equal((await call(`/api/v1/tenants/${OTHER_TENANT}/staff`)).status, 403);
    assert.deepEqual(asked, []);
  });
});

test("every provisional role may see who their colleagues are", () => {
  for (const [role, permissions] of Object.entries(PROVISIONAL_ROLES)) {
    if (role === "staff.all_branches") continue; // Always held beside another role.
    assert.ok(permissions.includes("staff.view"), role);
  }
});
