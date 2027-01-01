// Failure injection (B32).
//
// Verifies the boundary degrades gracefully instead of failing open or leaking
// state: CBA transport failure -> 503, unexpected service failure -> 500,
// concurrent mutation -> one winner plus version conflicts, and idempotency-key
// reuse with a different body -> 409. Synthetic fixtures only.

import test from "node:test";
import assert from "node:assert/strict";
import { createApp } from "../../apps/api/src/app.ts";

const TENANT = "11111111-1111-1111-1111-111111111111";
const silentLogger = { info: () => {}, warn: () => {}, error: () => {} };

function auth(key, correlation, token = "Bearer dev-token-maker") {
  const headers = { authorization: token, "x-correlation-id": correlation };
  if (key !== null) headers["idempotency-key"] = key;
  return headers;
}

function principal(permissions) {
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

test("failure: CBA transport failure on customer search -> 503 BANKOS_PROVIDER_UNAVAILABLE", async () => {
  const adapter = {
    health: async () => ({ status: "up" }),
    searchCustomers: async () => { throw Object.assign(new Error("connection refused"), { type: "transport_error" }); }
  };
  const verifier = { verify: async () => principal(["customer.read"]) };
  await withApp({ customers: { record: async () => {}, verifier, cbaAdapter: adapter } }, async (base) => {
    const res = await fetch(`${base}/api/v1/customers?q=Jane`, { headers: auth("fi-cba-1", "corr-fi-cba-1") });
    const text = await res.text();
    assert.equal(res.status, 503, text);
    const error = JSON.parse(text);
    assert.equal(error.error.code, "BANKOS_PROVIDER_UNAVAILABLE");
  });
});

test("failure: unexpected service error -> 500 BANKOS_INTERNAL_ERROR", async () => {
  const service = { create: async () => { throw new Error("unexpected store failure"); } };
  const verifier = { verify: async () => principal(["request.create"]) };
  await withApp({ savingsCommands: { verifier, service } }, async (base) => {
    const res = await fetch(`${base}/api/v1/savings-applications`, {
      method: "POST",
      headers: { ...auth("fi-unexpected-1", "corr-fi-unexpected-1"), "content-type": "application/json" },
      body: JSON.stringify({ clientId: 1001, productId: 201, dateFormat: "dd MM yyyy", locale: "en", submittedOnDate: "2026-12-06", evidence_reference: "E-1", reason_code: "NEW_ACCOUNT" })
    });
    const text = await res.text();
    assert.equal(res.status, 500, text);
    const error = JSON.parse(text);
    assert.equal(error.error.code, "BANKOS_INTERNAL_ERROR");
  });
});

test("failure: concurrent assigns on same case -> one 200 plus version conflicts", async () => {
  let version = 0;
  const service = {
    create: async () => ({ ok: true, view: { state: { caseId: "33333333-0000-0000-0000-000000000001", version: 0, status: "NEW" }, linkedRequestIds: [] }, replayed: false }),
    command: async (_p, _t, _c, command, _idem) => {
      if (command.expectedVersion !== version) {
        return { ok: false, error: { code: "version_conflict", message: "case has moved on" } };
      }
      version += 1;
      return { ok: true, view: { state: { caseId: "33333333-0000-0000-0000-000000000001", version, status: "ASSIGNED" }, linkedRequestIds: [] }, replayed: false };
    }
  };
  const verifier = { verify: async () => principal(["case.assign"]) };
  await withApp({ cases: { verifier, service } }, async (base) => {
    await fetch(`${base}/api/v1/tenants/${TENANT}/cases`, {
      method: "POST",
      headers: { ...auth("fi-cc-create-1", "corr-fi-cc-create-1"), "content-type": "application/json" },
      body: JSON.stringify({ case_type: "CUSTOMER_COMPLAINT", summary: "x" })
    });

    const results = await Promise.all([
      fetch(`${base}/api/v1/tenants/${TENANT}/cases/33333333-0000-0000-0000-000000000001/assign`, {
        method: "POST",
        headers: { authorization: "Bearer dev-token-maker", "idempotency-key": "fi-cc-a-1", "content-type": "application/json" },
        body: JSON.stringify({ expected_version: 0, assignee_subject: "user:a" })
      }),
      fetch(`${base}/api/v1/tenants/${TENANT}/cases/33333333-0000-0000-0000-000000000001/assign`, {
        method: "POST",
        headers: { authorization: "Bearer dev-token-maker", "idempotency-key": "fi-cc-a-2", "content-type": "application/json" },
        body: JSON.stringify({ expected_version: 0, assignee_subject: "user:b" })
      })
    ]);

    const statuses = results.map((r) => r.status);
    const okCount = statuses.filter((s) => s === 200).length;
    const conflictCount = statuses.filter((s) => s === 409).length;
    assert.equal(okCount, 1, `expected exactly one 200, got ${statuses.join(",")}`);
    assert.equal(conflictCount, 1, `expected exactly one 409, got ${statuses.join(",")}`);
  });
});

test("failure: idempotency key reused with different body -> 409 BANKOS_IDEMPOTENCY_KEY_REUSED", async () => {
  const seen = new Map();
  const service = {
    create: async (_p, _t, _r, idem) => {
      if (seen.has(idem.key)) {
        const before = seen.get(idem.key);
        if (before !== idem.fingerprint) {
          return { ok: false, error: { kind: "idempotency", outcome: "conflict" } };
        }
        return { ok: true, state: { requestId: "r1", status: "PENDING_APPROVAL", version: 1, createdAt: "2026-12-06T10:00:00.000Z" }, replayed: true };
      }
      seen.set(idem.key, idem.fingerprint);
      return { ok: true, state: { requestId: "r1", status: "PENDING_APPROVAL", version: 1, createdAt: "2026-12-06T10:00:00.000Z" }, replayed: false };
    }
  };
  const verifier = { verify: async () => principal(["request.create"]) };
  const body = { clientId: 1001, productId: 201, dateFormat: "dd MM yyyy", locale: "en", submittedOnDate: "2026-12-06", evidence_reference: "E-1", reason_code: "NEW_ACCOUNT" };
  await withApp({ savingsCommands: { verifier, service } }, async (base) => {
    const first = await fetch(`${base}/api/v1/savings-applications`, {
      method: "POST",
      headers: { ...auth("fi-idem-1", "corr-fi-idem-1"), "content-type": "application/json" },
      body: JSON.stringify(body)
    });
    assert.equal(first.status, 201, await first.text());

    const reused = await fetch(`${base}/api/v1/savings-applications`, {
      method: "POST",
      headers: { ...auth("fi-idem-1", "corr-fi-idem-2"), "content-type": "application/json" },
      body: JSON.stringify({ ...body, productId: 999 })
    });
    const reusedText = await reused.text();
    assert.equal(reused.status, 409, reusedText);
    const error = JSON.parse(reusedText);
    assert.equal(error.error.code, "BANKOS_IDEMPOTENCY_KEY_REUSED");
  });
});
