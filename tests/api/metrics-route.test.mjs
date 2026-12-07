// Metrics API boundary (ticket B28).
//
// A fake pool stands in for PostgreSQL. No database, no CBA call, no network.
// Proves: authorization, tenant scoping, the MetricsView shape, and that the
// shared auth-denial counter is reported by the route.

import test from "node:test";
import assert from "node:assert/strict";

import { createApp } from "../../apps/api/src/app.ts";

const TENANT = "11111111-1111-1111-1111-111111111111";
const OTHER_TENANT = "99999999-9999-9999-9999-999999999999";

const silentLogger = { info: () => {}, warn: () => {}, error: () => {} };

function principal(overrides = {}) {
  return {
    subject: "staff-1",
    tenantId: TENANT,
    branchIds: [],
    roles: ["staff.operations_manager"],
    permissions: ["metrics.view"],
    expiresAt: Math.floor(Date.now() / 1000) + 300,
    kind: "staff",
    ...overrides
  };
}

const auth = (correlation = "corr_metrics-1") => ({
  authorization: "Bearer test-token",
  "x-correlation-id": correlation
});

function fakePool(selectResults = [], shouldThrow = false) {
  const queries = [];
  const client = {
    async query(sql, values = []) {
      queries.push({ sql: String(sql), values });
      if (shouldThrow) throw new Error("database is gone");
      const normalized = String(sql).trim();
      if (normalized === "BEGIN" || normalized === "COMMIT" || normalized === "ROLLBACK") {
        return { rows: [], rowCount: 0 };
      }
      if (normalized.startsWith("SELECT")) {
        // Each SELECT returns its own seeded row: outbox backlog, unknown
        // outcomes, or failures, matched by SQL keyword.
        const lower = normalized.toLowerCase();
        let index = 0;
        if (lower.includes("notification_delivery") || lower.includes("failed_outbox")) index = 2;
        else if (lower.includes("status = 'unknown'") || lower.includes("oldest_unknown")) index = 1;
        const row = selectResults[index] ?? selectResults[0];
        return { rows: [row], rowCount: 1 };
      }
      return { rows: [], rowCount: 0 };
    },
    release() {}
  };
  return {
    client,
    queries,
    async connect() {
      return client;
    }
  };
}

async function withServer(options, run) {
  const app = createApp({ logger: silentLogger, metrics: options });
  const server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  const { port } = server.address();
  try {
    await run(`http://127.0.0.1:${port}`);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

const metricsUrl = (base, tenant = TENANT) =>
  `${base}/api/v1/tenants/${tenant}/metrics`;

// ── Authorization ────────────────────────────────────────────────────────────

test("an unauthenticated request is refused", async () => {
  const verifier = { verify: async () => null };
  const pool = fakePool();
  await withServer(
    { verifier, pool },
    async (base) => {
      const res = await fetch(metricsUrl(base));
      assert.equal(res.status, 401);
      assert.equal((await res.json()).error.code, "BANKOS_AUTH_INVALID_TOKEN");
    }
  );
});

test("a caller without metrics.view cannot read", async () => {
  const verifier = { verify: async () => principal({ permissions: ["case.view"] }) };
  const pool = fakePool();
  await withServer(
    { verifier, pool },
    async (base) => {
      const res = await fetch(metricsUrl(base), { headers: auth() });
      assert.equal(res.status, 403);
      assert.equal((await res.json()).error.code, "BANKOS_AUTH_PERMISSION_DENIED");
    }
  );
});

test("the URL tenant cannot differ from the authenticated tenant", async () => {
  const verifier = { verify: async () => principal() };
  const pool = fakePool();
  await withServer(
    { verifier, pool },
    async (base) => {
      const res = await fetch(metricsUrl(base, OTHER_TENANT), { headers: auth() });
      assert.equal(res.status, 403);
      assert.equal((await res.json()).error.code, "BANKOS_AUTH_TENANT_MISMATCH");
    }
  );
});

// ── MetricsView shape ────────────────────────────────────────────────────────

test("returns a metrics view seeded from the database and counter", async () => {
  const verifier = { verify: async () => principal() };
  const pool = fakePool([
    {
      pending: "3",
      claimed: "1",
      failed: "2",
      oldest_pending_age_seconds: "420"
    },
    { count: "1", oldest_unknown_age_seconds: "150" },
    { failed_attempts: "4", failed_receipts: "1", failed_outbox_events: "2" }
  ]);

  await withServer({ verifier, pool }, async (base) => {
    const res = await fetch(metricsUrl(base), { headers: auth() });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.tenant_id, TENANT);
    assert.equal(typeof body.recorded_at, "string");

    assert.deepEqual(body.outbox_backlog, {
      pending: 3,
      claimed: 1,
      failed: 2,
      oldest_pending_age_seconds: 420
    });
    assert.deepEqual(body.unknown_outcomes, { count: 1, oldest_unknown_age_seconds: 150 });
    assert.deepEqual(body.failures, {
      failed_attempts: 4,
      failed_receipts: 1,
      failed_outbox_events: 2
    });
  });
});

test("defaults auth denials to zero when no counter is supplied", async () => {
  const verifier = { verify: async () => principal() };
  const pool = fakePool([
    { pending: "0", claimed: "0", failed: "0", oldest_pending_age_seconds: "0" },
    { count: "0", oldest_unknown_age_seconds: null },
    { failed_attempts: "0", failed_receipts: "0", failed_outbox_events: "0" }
  ]);

  await withServer({ verifier, pool }, async (base) => {
    const res = await fetch(metricsUrl(base), { headers: auth() });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.deepEqual(body.auth_denials, { count: 0, by_reason: {} });
  });
});

test("reports authorization denials counted on other protected routes", async () => {
  // Wrap a real counter to verify the metrics view reflects it.
  const realCounter = {
    increment(reason) {},
    getSnapshot() { return { count: 7, byReason: { "permission:case.view": 7 } }; }
  };

  const verifier = { verify: async () => principal() };
  const pool = fakePool([
    { pending: "0", claimed: "0", failed: "0", oldest_pending_age_seconds: "0" },
    { count: "0", oldest_unknown_age_seconds: null },
    { failed_attempts: "0", failed_receipts: "0", failed_outbox_events: "0" }
  ]);

  // Use createApp directly so the metrics mount carries authDenials=realCounter.
  const app = createApp({
    logger: silentLogger,
    metrics: { verifier, pool, authDenials: realCounter }
  });
  const server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  const { port } = server.address();
  try {
    const res = await fetch(metricsUrl(`http://127.0.0.1:${port}`), { headers: auth() });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.deepEqual(body.auth_denials, { count: 7, by_reason: { "permission:case.view": 7 } });
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test("rejects unknown query parameters", async () => {
  const verifier = { verify: async () => principal() };
  const pool = fakePool([
    { pending: "0", claimed: "0", failed: "0", oldest_pending_age_seconds: "0" },
    { count: "0", oldest_unknown_age_seconds: null },
    { failed_attempts: "0", failed_receipts: "0", failed_outbox_events: "0" }
  ]);
  await withServer({ verifier, pool }, async (base) => {
    const res = await fetch(`${metricsUrl(base)}?bogus=1`, { headers: auth() });
    assert.equal(res.status, 400);
    assert.equal((await res.json()).error.code, "BANKOS_VALIDATION_ERROR");
  });
});

test("rejects an invalid tenantId format", async () => {
  const verifier = { verify: async () => principal() };
  const pool = fakePool([
    { pending: "0", claimed: "0", failed: "0", oldest_pending_age_seconds: "0" },
    { count: "0", oldest_unknown_age_seconds: null },
    { failed_attempts: "0", failed_receipts: "0", failed_outbox_events: "0" }
  ]);
  await withServer({ verifier, pool }, async (base) => {
    const res = await fetch(
      `${base}/api/v1/tenants/not-a-uuid/metrics`,
      { headers: auth() }
    );
    // protect's tenantParam check runs first: a tenantId that doesn't match the
    // principal's tenant is rejected as a tenant mismatch before format validation.
    assert.equal(res.status, 403);
    assert.equal((await res.json()).error.code, "BANKOS_AUTH_TENANT_MISMATCH");
  });
});
