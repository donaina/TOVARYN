// Measured concurrent load (B32).
//
// Fires concurrent requests against faked services and asserts the boundary
// stays responsive under load: every request gets a definitive status (no
// hangs or crashes), successful creates are counted, and version conflicts
// under concurrent mutation are bounded. Timing is measured and reported to
// the test output. Synthetic fixtures only; no real CBA or database.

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

function stats(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const sum = values.reduce((a, b) => a + b, 0);
  return { min: sorted[0], max: sorted[sorted.length - 1], mean: sum / values.length };
}

test("load: concurrent savings creates with unique idempotency keys all complete", async () => {
  const concurrency = 30;
  const service = {
    create: async () => ({ ok: true, state: { requestId: "r1", status: "PENDING_APPROVAL", version: 1, createdAt: "2026-12-06T10:00:00.000Z" }, replayed: false })
  };
  const verifier = { verify: async () => principal(["request.create"]) };
  await withApp({ savingsCommands: { verifier, service } }, async (base) => {
    const start = Date.now();
    const results = await Promise.all(
      Array.from({ length: concurrency }, (_, i) =>
        fetch(`${base}/api/v1/savings-applications`, {
          method: "POST",
          headers: { ...auth(`load-sav-${i}`, `corr-load-sav-${i}`), "content-type": "application/json" },
          body: JSON.stringify({ clientId: 1001, productId: 201, dateFormat: "dd MM yyyy", locale: "en", submittedOnDate: "2026-12-06", evidence_reference: "E-1", reason_code: "NEW_ACCOUNT" })
        })
      )
    );
    const totalMs = Date.now() - start;

    const statuses = results.map((r) => r.status);
    const created = statuses.filter((s) => s === 201).length;
    assert.equal(created, concurrency, `expected ${concurrency} creates, got statuses ${statuses.join(",")}`);
    assert.ok(totalMs < 60000, `load took too long: ${totalMs}ms`);

    const perRequest = totalMs / concurrency;
    console.log(`load: ${concurrency} concurrent creates in ${totalMs}ms (~${perRequest.toFixed(1)}ms/request)`);
  });
});

test("load: concurrent customer searches all complete", async () => {
  const concurrency = 25;
  const adapter = {
    health: async () => ({ status: "up" }),
    searchCustomers: async () => ({ items: [{ id: "1001", display_name: "Jane Doe", identifiers: [], source: { system: "fineract", as_of: "2026-12-06T10:00:00.000Z", stale: false } }], next_cursor: null })
  };
  const verifier = { verify: async () => principal(["customer.read"]) };
  await withApp({ customers: { record: async () => {}, verifier, cbaAdapter: adapter } }, async (base) => {
    const start = Date.now();
    const results = await Promise.all(
      Array.from({ length: concurrency }, (_, i) =>
        fetch(`${base}/api/v1/customers?q=Jane`, { headers: auth(`load-cust-${i}`, `corr-load-cust-${i}`) })
      )
    );
    const totalMs = Date.now() - start;
    const statuses = results.map((r) => r.status);
    assert.ok(statuses.every((s) => s === 200), `expected all 200, got ${statuses.join(",")}`);
    assert.ok(totalMs < 60000, `load took too long: ${totalMs}ms`);
    console.log(`load: ${concurrency} concurrent searches in ${totalMs}ms`);
  });
});

test("load: concurrent assigns on one case bound version conflicts to one winner", async () => {
  const concurrency = 12;
  let version = 0;
  const service = {
    create: async () => ({ ok: true, view: { state: { caseId: "33333333-0000-0000-0000-000000000001", version: 0, status: "NEW" }, linkedRequestIds: [] }, replayed: false }),
    command: async (_p, _t, _c, command, _idem) => {
      // Yield to the event loop so concurrent calls genuinely interleave.
      await new Promise((resolve) => setTimeout(resolve, 0));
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
      headers: { ...auth("load-case-create-1", "corr-load-case-create-1"), "content-type": "application/json" },
      body: JSON.stringify({ case_type: "CUSTOMER_COMPLAINT", summary: "x" })
    });

    const start = Date.now();
    const results = await Promise.all(
      Array.from({ length: concurrency }, (_, i) =>
        fetch(`${base}/api/v1/tenants/${TENANT}/cases/33333333-0000-0000-0000-000000000001/assign`, {
          method: "POST",
          headers: { authorization: "Bearer dev-token-maker", "idempotency-key": `load-case-assign-${i}`, "content-type": "application/json" },
          body: JSON.stringify({ expected_version: 0, assignee_subject: `user:${i}` })
        })
      )
    );
    const totalMs = Date.now() - start;

    const statuses = results.map((r) => r.status);
    const okCount = statuses.filter((s) => s === 200).length;
    const conflictCount = statuses.filter((s) => s === 409).length;
    assert.equal(okCount + conflictCount, concurrency, `every request definitive: ${statuses.join(",")}`);
    assert.equal(okCount, 1, `exactly one winner, got ${statuses.join(",")}`);
    assert.ok(totalMs < 60000, `load took too long: ${totalMs}ms`);
    console.log(`load: ${concurrency} concurrent assigns -> ${okCount} succeeded, ${conflictCount} version conflicts in ${totalMs}ms`);
  });
});
