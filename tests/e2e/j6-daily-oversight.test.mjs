// End-to-end journey J6: Daily oversight (dashboard counts + metrics).
//
// Dashboard: tenant-scoped case counts by status, SLA state and age bucket,
// authorized with case.view. Metrics: tenant-scoped internal view authorized
// with metrics.view; the happy path needs a real pg pool (collectDatabaseMetrics),
// so here we cover the authorization boundary and the dashboard aggregation.
//
// Synthetic fixtures only; no database or identity provider.

import test from "node:test";
import assert from "node:assert/strict";
import { createApp } from "../../apps/api/src/app.ts";

const TENANT = "11111111-1111-1111-1111-111111111111";
const silentLogger = { info: () => {}, warn: () => {}, error: () => {} };

const now = new Date().toISOString();
const dayAgo = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000).toISOString();

function auth(key, correlation, token = "Bearer dev-token-maker") {
  const headers = { authorization: token, "x-correlation-id": correlation };
  if (key !== null) headers["idempotency-key"] = key;
  return headers;
}

function officerPrincipal() {
  return {
    subject: "staff-officer-1",
    clientId: "tovaryn-web",
    tenantId: TENANT,
    branchIds: [],
    roles: ["staff.operations_officer"],
    permissions: ["case.view"],
    expiresAt: Math.floor(Date.now() / 1000) + 300,
    kind: "staff"
  };
}

function viewerPrincipal() {
  return {
    subject: "staff-viewer-1",
    clientId: "tovaryn-web",
    tenantId: TENANT,
    branchIds: [],
    roles: ["staff.operations_manager"],
    permissions: ["metrics.view"],
    expiresAt: Math.floor(Date.now() / 1000) + 300,
    kind: "staff"
  };
}

function verifier(principalsByToken) {
  return {
    verify: async (token) => {
      if (typeof token !== "string" || token.trim() === "") throw new Error("invalid token");
      const p = principalsByToken[token.trim()];
      if (!p) throw new Error("invalid token");
      return p;
    }
  };
}

function caseState(overrides) {
  return {
    caseId: "case-1",
    tenantId: TENANT,
    caseType: "CUSTOMER_COMPLAINT",
    status: "NEW",
    priority: "NORMAL",
    summary: "x",
    assigneeSubject: null,
    customerReference: null,
    resolutionNote: null,
    openedBySubject: "staff-maker-1",
    openedAt: dayAgo,
    updatedAt: dayAgo,
    slaDueAt: null,
    resolvedAt: null,
    closedAt: null,
    version: 0,
    ...overrides
  };
}

function caseService(cases = []) {
  return {
    list: async () => ({ cases: cases.map((s) => ({ state: s, linkedRequestIds: [] })), nextCursor: null })
  };
}

async function withDashboard(service, run) {
  const app = createApp({ logger: silentLogger, dashboard: { verifier: verifier({ "dev-token-officer": officerPrincipal() }), caseService: service } });
  const server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  const { port } = server.address();
  try {
    await run(`http://127.0.0.1:${port}`);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

async function withMetrics(pool, run) {
  const app = createApp({ logger: silentLogger, metrics: { verifier: verifier({ "dev-token-viewer": viewerPrincipal() }), pool } });
  const server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  const { port } = server.address();
  try {
    await run(`http://127.0.0.1:${port}`);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

test("J6: dashboard counts aggregate cases by status, SLA state and age bucket", async () => {
  const cases = [
    caseState({ status: "NEW", openedAt: dayAgo }),
    caseState({ status: "NEW", openedAt: dayAgo, caseId: "case-2" }),
    caseState({ status: "ASSIGNED", openedAt: dayAgo, caseId: "case-3" }),
    caseState({ status: "IN_PROGRESS", openedAt: dayAgo, caseId: "case-4", slaDueAt: "2026-12-05T10:00:00.000Z" })
  ];
  await withDashboard(caseService(cases), async (base) => {
    const res = await fetch(`${base}/api/v1/tenants/${TENANT}/dashboard/counts`, { headers: auth("j6-dash-1", "corr-j6-dash-1", "Bearer dev-token-officer") });
    const text = await res.text();
    assert.equal(res.status, 200, text);
    const body = JSON.parse(text);
    assert.equal(body.tenant_id, TENANT);
    assert.equal(body.cases.total, 4);
    assert.equal(body.cases.by_status.NEW, 2);
    assert.equal(body.cases.by_status.ASSIGNED, 1);
    assert.equal(body.cases.by_status.IN_PROGRESS, 1);
    assert.equal(body.cases.by_status.CLOSED, 0);
    assert.ok(body.cases.by_age_bucket);
    assert.ok(body.cases.by_sla_state);
    assert.ok(body.computed_at);
  });
});

test("J6: dashboard requires case.view -> 403", async () => {
  const noPerm = { ...officerPrincipal(), permissions: [] };
  await withDashboard(caseService([]), async (base) => {
    const app = createApp({
      logger: silentLogger,
      dashboard: { verifier: verifier({ "dev-token-officer": noPerm }), caseService: caseService([]) }
    });
    const server = app.listen(0, "127.0.0.1");
    await new Promise((resolve) => server.once("listening", resolve));
    const { port } = server.address();
    try {
      const res = await fetch(`http://127.0.0.1:${port}/api/v1/tenants/${TENANT}/dashboard/counts`, { headers: auth("j6-dash-noperm-1", "corr-j6-noperm-1", "Bearer dev-token-officer") });
      const text = await res.text();
      assert.equal(res.status, 403, text);
      const error = JSON.parse(text);
      assert.equal(error.error.code, "BANKOS_AUTH_PERMISSION_DENIED");
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  });
});

test("J6: dashboard unauthenticated -> 401", async () => {
  await withDashboard(caseService([]), async (base) => {
    const app = createApp({
      logger: silentLogger,
      dashboard: { verifier: { verify: async () => { throw new Error("invalid token"); } }, caseService: caseService([]) }
    });
    const server = app.listen(0, "127.0.0.1");
    await new Promise((resolve) => server.once("listening", resolve));
    const { port } = server.address();
    try {
      const res = await fetch(`http://127.0.0.1:${port}/api/v1/tenants/${TENANT}/dashboard/counts`, { headers: auth("j6-dash-noauth-1", "corr-j6-noauth-1", "Bearer dev-token-officer") });
      const text = await res.text();
      assert.equal(res.status, 401, text);
      const error = JSON.parse(text);
      assert.equal(error.error.code, "BANKOS_AUTH_INVALID_TOKEN");
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  });
});

test("J6: metrics requires metrics.view -> 403 (pool untouched on denial)", async () => {
  let poolTouched = false;
  const pool = { query: async () => { poolTouched = true; return []; } };
  const noPerm = { ...viewerPrincipal(), permissions: [] };
  await withMetrics(pool, async (base) => {
    const app = createApp({
      logger: silentLogger,
      metrics: { verifier: verifier({ "dev-token-viewer": noPerm }), pool }
    });
    const server = app.listen(0, "127.0.0.1");
    await new Promise((resolve) => server.once("listening", resolve));
    const { port } = server.address();
    try {
      const res = await fetch(`http://127.0.0.1:${port}/api/v1/tenants/${TENANT}/metrics`, { headers: auth("j6-metrics-noperm-1", "corr-j6-noperm-1", "Bearer dev-token-viewer") });
      const text = await res.text();
      assert.equal(res.status, 403, text);
      assert.equal(poolTouched, false);
      const error = JSON.parse(text);
      assert.equal(error.error.code, "BANKOS_AUTH_PERMISSION_DENIED");
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  });
});

test("J6: metrics unauthenticated -> 401", async () => {
  const pool = { query: async () => [] };
  await withMetrics(pool, async (base) => {
    const app = createApp({
      logger: silentLogger,
      metrics: { verifier: { verify: async () => { throw new Error("invalid token"); } }, pool }
    });
    const server = app.listen(0, "127.0.0.1");
    await new Promise((resolve) => server.once("listening", resolve));
    const { port } = server.address();
    try {
      const res = await fetch(`http://127.0.0.1:${port}/api/v1/tenants/${TENANT}/metrics`, { headers: auth("j6-metrics-noauth-1", "corr-j6-noauth-1", "Bearer dev-token-viewer") });
      const text = await res.text();
      assert.equal(res.status, 401, text);
      const error = JSON.parse(text);
      assert.equal(error.error.code, "BANKOS_AUTH_INVALID_TOKEN");
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  });
});
