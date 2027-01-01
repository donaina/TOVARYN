// Cross-cutting authorization matrix (B32).
//
// For each route family, a request missing the required capability returns
// 403 BANKOS_AUTH_PERMISSION_DENIED before reaching the service; a positive
// control confirms a granted capability proceeds past authorization. Synthetic
// fixtures only; no database, identity provider or real CBA.

import test from "node:test";
import assert from "node:assert/strict";
import { createApp } from "../../apps/api/src/app.ts";

const TENANT = "11111111-1111-1111-1111-111111111111";
const silentLogger = { info: () => {}, warn: () => {}, error: () => {} };

function principalWith(permissions) {
  return {
    subject: "staff-actor-1",
    clientId: "tovaryn-web",
    tenantId: TENANT,
    branchIds: [],
    roles: [],
    permissions,
    expiresAt: Math.floor(Date.now() / 1000) + 300,
    kind: "staff"
  };
}

function verifier(principal) {
  return { verify: async () => principal };
}

async function withApp(options, run) {
  const app = createApp({ logger: silentLogger, ...options });
  const server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  const { port } = server.address();
  try {
    await run(`http://127.0.0.1:${port}`);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

async function assertForbidden(base, { method, path, headers = {}, body }) {
  const res = await fetch(`${base}${path}`, {
    method,
    headers: { authorization: "Bearer dev-token-maker", "content-type": "application/json", ...headers },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {})
  });
  const text = await res.text();
  assert.equal(res.status, 403, text);
  const error = JSON.parse(text);
  assert.equal(error.error.code, "BANKOS_AUTH_PERMISSION_DENIED");
}

test("permissions: onboarding create requires request.create -> 403", async () => {
  const service = { create: async () => ({ ok: true, state: { requestId: "r1", status: "PENDING_APPROVAL", version: 1, createdAt: "2026-12-06T10:00:00.000Z" }, replayed: false }) };
  await withApp(
    { onboardingCommands: { verifier: verifier(principalWith([])), service } },
    async (base) => {
      await assertForbidden(base, {
        method: "POST",
        path: "/api/v1/onboarding/clients",
        body: { firstname: "Jane", lastname: "Doe", active: true, officeId: 1, legalFormId: 1, dateFormat: "dd MM yyyy", activationDate: "2026-12-06", locale: "en", evidence_reference: "E-1", reason_code: "NEW_CUSTOMER" }
      });
    }
  );
});

test("permissions: savings create requires request.create -> 403", async () => {
  const service = { create: async () => ({ ok: true, state: { requestId: "r1", status: "PENDING_APPROVAL", version: 1, createdAt: "2026-12-06T10:00:00.000Z" }, replayed: false }) };
  await withApp(
    { savingsCommands: { verifier: verifier(principalWith([])), service } },
    async (base) => {
      await assertForbidden(base, {
        method: "POST",
        path: "/api/v1/savings-applications",
        headers: { "idempotency-key": "perm-sav-1" },
        body: { clientId: 1001, productId: 201, dateFormat: "dd MM yyyy", locale: "en", submittedOnDate: "2026-12-06", evidence_reference: "E-1", reason_code: "NEW_ACCOUNT" }
      });
    }
  );
});

test("permissions: case create requires case.create -> 403", async () => {
  const service = { create: async () => ({ ok: true, state: { state: { caseId: "c1", version: 0, status: "NEW" }, linkedRequestIds: [] }, replayed: false }) };
  await withApp(
    { cases: { verifier: verifier(principalWith([])), service } },
    async (base) => {
      await assertForbidden(base, {
        method: "POST",
        path: `/api/v1/tenants/${TENANT}/cases`,
        headers: { "idempotency-key": "perm-case-1" },
        body: { case_type: "CUSTOMER_COMPLAINT", summary: "x" }
      });
    }
  );
});

test("permissions: dashboard counts requires case.view -> 403", async () => {
  const service = { list: async () => ({ cases: [], nextCursor: null }) };
  await withApp(
    { dashboard: { verifier: verifier(principalWith([])), caseService: service } },
    async (base) => {
      await assertForbidden(base, { method: "GET", path: `/api/v1/tenants/${TENANT}/dashboard/counts` });
    }
  );
});

test("permissions: metrics requires metrics.view -> 403", async () => {
  const pool = { query: async () => [] };
  await withApp(
    { metrics: { verifier: verifier(principalWith([])), pool } },
    async (base) => {
      await assertForbidden(base, { method: "GET", path: `/api/v1/tenants/${TENANT}/metrics` });
    }
  );
});

test("permissions: customer search requires customer.read -> 403", async () => {
  const adapter = { searchCustomers: async () => ({ items: [], next_cursor: null }), health: async () => ({ status: "up" }) };
  await withApp(
    { customers: { record: async () => {}, verifier: verifier(principalWith([])), cbaAdapter: adapter } },
    async (base) => {
      await assertForbidden(base, { method: "GET", path: "/api/v1/customers?q=Jane" });
    }
  );
});

test("permissions: granted request.create proceeds past authorization (201)", async () => {
  const service = { create: async () => ({ ok: true, state: { requestId: "r1", status: "PENDING_APPROVAL", version: 1, createdAt: "2026-12-06T10:00:00.000Z" }, replayed: false }) };
  const ver = verifier(principalWith(["request.create", "request.view"]));
  await withApp({ savingsCommands: { verifier: ver, service } }, async (base) => {
    const res = await fetch(`${base}/api/v1/savings-applications`, {
      method: "POST",
      headers: { authorization: "Bearer dev-token-maker", "content-type": "application/json", "idempotency-key": "perm-ok-1" },
      body: JSON.stringify({ clientId: 1001, productId: 201, dateFormat: "dd MM yyyy", locale: "en", submittedOnDate: "2026-12-06", evidence_reference: "E-1", reason_code: "NEW_ACCOUNT" })
    });
    assert.equal(res.status, 201, await res.text());
  });
});
