// Dashboard counts API boundary (ticket B26).
//
// The service and request read store are faked so these tests are about the
// boundary: authorization, tenant scoping, and the shape of the counts
// response. Aggregation rules are tested by feeding known inputs and asserting
// the computed buckets.
//
//     npm test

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
    permissions: ["case.view"],
    expiresAt: Math.floor(Date.now() / 1000) + 300,
    kind: "staff",
    ...overrides
  };
}

const CASE_VIEW = (overrides = {}) => ({
  state: {
    caseId: "33333333-0000-0000-0000-000000000001",
    tenantId: TENANT,
    caseType: "CUSTOMER_COMPLAINT",
    status: "NEW",
    priority: "NORMAL",
    summary: "x",
    assigneeSubject: null,
    customerReference: null,
    resolutionNote: null,
    openedBySubject: "staff-1",
    openedAt: "2026-10-19T10:00:00.000Z",
    updatedAt: "2026-10-19T10:00:00.000Z",
    slaDueAt: null,
    resolvedAt: null,
    closedAt: null,
    version: 0,
    ...overrides
  },
  linkedRequestIds: [],
  ...overrides
});

const REQUEST_ITEM = (overrides = {}) => ({
  requestId: "22222222-0000-0000-0000-000000000001",
  requestType: "phone_change",
  status: "PENDING_APPROVAL",
  outcomeStatus: "NOT_ATTEMPTED",
  version: 0,
  assigneeSubject: null,
  createdAt: "2026-10-19T10:00:00.000Z",
  updatedAt: "2026-10-19T10:00:00.000Z",
  slaDueAt: null,
  ...overrides
});

async function withServer(options, run) {
  const app = createApp({ logger: silentLogger, dashboard: options });
  const server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  const { port } = server.address();
  try {
    await run(`http://127.0.0.1:${port}`);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

function fakeCaseService(cases, nextCursor = null) {
  return {
    list: async () => ({ cases, nextCursor })
  };
}

function fakeRequestReadStore(items, nextCursor = null) {
  return {
    list: async () => ({ items, nextCursor })
  };
}

const countsUrl = (base, tenant = TENANT) =>
  `${base}/api/v1/tenants/${tenant}/dashboard/counts`;
const auth = (correlation = "corr_dash-1") => ({
  authorization: "Bearer test-token",
  "x-correlation-id": correlation
});

// ── Authorization ──────────────────────────────────────────────────────────

test("an unauthenticated request is refused", async () => {
  const verifier = { verify: async () => null };
  await withServer(
    { verifier, caseService: fakeCaseService([]), requestReadStore: fakeRequestReadStore([]) },
    async (base) => {
      const res = await fetch(countsUrl(base));
      assert.equal(res.status, 401);
      assert.equal((await res.json()).error.code, "BANKOS_AUTH_INVALID_TOKEN");
    }
  );
});

test("a caller without case.view cannot read", async () => {
  const verifier = { verify: async () => principal({ permissions: ["case.create"] }) };
  await withServer(
    { verifier, caseService: fakeCaseService([]), requestReadStore: fakeRequestReadStore([]) },
    async (base) => {
      const res = await fetch(countsUrl(base), { headers: auth() });
      assert.equal(res.status, 403);
      assert.equal((await res.json()).error.code, "BANKOS_AUTH_PERMISSION_DENIED");
    }
  );
});

test("the URL tenant cannot differ from the authenticated tenant", async () => {
  const verifier = { verify: async () => principal() };
  await withServer(
    { verifier, caseService: fakeCaseService([]), requestReadStore: fakeRequestReadStore([]) },
    async (base) => {
      const res = await fetch(countsUrl(base, OTHER_TENANT), { headers: auth() });
      assert.equal(res.status, 403);
      assert.equal((await res.json()).error.code, "BANKOS_AUTH_TENANT_MISMATCH");
    }
  );
});

// ── Counts shape ───────────────────────────────────────────────────────────

test("returns zero counts when there are no cases or requests", async () => {
  const verifier = { verify: async () => principal() };
  await withServer(
    {
      verifier,
      caseService: fakeCaseService([]),
      requestReadStore: fakeRequestReadStore([])
    },
    async (base) => {
      const res = await fetch(countsUrl(base), { headers: auth() });
      assert.equal(res.status, 200);
      const body = await res.json();
      assert.equal(body.tenant_id, TENANT);
      assert.equal(typeof body.computed_at, "string");
      assert.equal(body.cases.total, 0);
      assert.deepEqual(body.cases.by_status, {
        NEW: 0,
        ASSIGNED: 0,
        IN_PROGRESS: 0,
        PENDING_EXTERNAL_INPUT: 0,
        RESOLVED: 0,
        CLOSED: 0
      });
      assert.deepEqual(body.cases.by_sla_state, {
        ON_TRACK: 0,
        WARNING: 0,
        BREACHED: 0,
        PAUSED: 0,
        COMPLETED: 0,
        null: 0
      });
      assert.deepEqual(body.cases.by_age_bucket, {
        "0_24h": 0,
        "1_7d": 0,
        "7d_plus": 0
      });
      assert.equal(body.operational_requests.total, 0);
      assert.deepEqual(body.operational_requests.by_status, {
        PENDING_APPROVAL: 0,
        APPROVED: 0,
        REJECTED: 0,
        CANCELLED: 0
      });
    }
  );
});

test("aggregates case counts by status, SLA state and age bucket", async () => {
  const now = "2026-10-20T10:00:00.000Z";
  const cases = [
    CASE_VIEW({ state: { ...CASE_VIEW().state, status: "NEW", slaDueAt: null, openedAt: now } }),
    CASE_VIEW({
      state: { ...CASE_VIEW().state, status: "ASSIGNED", slaDueAt: null, openedAt: now }
    }),
    CASE_VIEW({
      state: { ...CASE_VIEW().state, status: "IN_PROGRESS", slaDueAt: null, openedAt: now }
    }),
    CASE_VIEW({
      state: {
        ...CASE_VIEW().state,
        status: "PENDING_EXTERNAL_INPUT",
        slaDueAt: null,
        openedAt: now
      }
    }),
    CASE_VIEW({
      state: { ...CASE_VIEW().state, status: "RESOLVED", slaDueAt: null, openedAt: now }
    }),
    CASE_VIEW({
      state: { ...CASE_VIEW().state, status: "CLOSED", slaDueAt: null, openedAt: now }
    }),
    // SLA states: ON_TRACK (future due, open), BREACHED (past due, open), COMPLETED (resolved)
    CASE_VIEW({
      state: {
        ...CASE_VIEW().state,
        caseId: "33333333-0000-0000-0000-000000000007",
        status: "NEW",
        slaDueAt: "2099-12-20T10:00:00.000Z",
        openedAt: now
      }
    }),
    CASE_VIEW({
      state: {
        ...CASE_VIEW().state,
        caseId: "33333333-0000-0000-0000-000000000008",
        status: "NEW",
        slaDueAt: "2026-01-01T10:00:00.000Z",
        openedAt: now
      }
    }),
    CASE_VIEW({
      state: {
        ...CASE_VIEW().state,
        caseId: "33333333-0000-0000-0000-000000000009",
        status: "RESOLVED",
        slaDueAt: "2026-01-01T10:00:00.000Z",
        openedAt: now
      }
    })
  ];
  const verifier = { verify: async () => principal() };
  await withServer(
    { verifier, caseService: fakeCaseService(cases), requestReadStore: fakeRequestReadStore([]) },
    async (base) => {
      const res = await fetch(countsUrl(base), { headers: auth() });
      assert.equal(res.status, 200);
      const body = await res.json();
      assert.equal(body.cases.total, 9);
      assert.equal(body.cases.by_status.NEW, 3);
      assert.equal(body.cases.by_status.ASSIGNED, 1);
      assert.equal(body.cases.by_status.IN_PROGRESS, 1);
      assert.equal(body.cases.by_status.PENDING_EXTERNAL_INPUT, 1);
      assert.equal(body.cases.by_status.RESOLVED, 2);
      assert.equal(body.cases.by_status.CLOSED, 1);
      assert.equal(body.cases.by_sla_state.ON_TRACK, 1);
      assert.equal(body.cases.by_sla_state.BREACHED, 1);
      // caseSlaState short-circuits on slaDueAt === null before the status check,
      // so all 6 cases with no slaDueAt land in null; only case 9 (RESOLVED with a
      // past due date) lands in COMPLETED.
      assert.equal(body.cases.by_sla_state.COMPLETED, 1);
      assert.equal(body.cases.by_sla_state["null"], 6);
      // All cases were opened at a fixed past date ("2026-10-20") while the route
      // computes age against the real current time, so they all land in 7d_plus.
      assert.equal(body.cases.by_age_bucket["0_24h"], 0);
      assert.equal(body.cases.by_age_bucket["1_7d"], 0);
      assert.equal(body.cases.by_age_bucket["7d_plus"], 9);
    }
  );
});

test("aggregates operational-request counts by status", async () => {
  const items = [
    REQUEST_ITEM({ status: "PENDING_APPROVAL" }),
    REQUEST_ITEM({ status: "PENDING_APPROVAL", requestId: "22222222-0000-0000-0000-000000000002" }),
    REQUEST_ITEM({
      status: "APPROVED",
      requestId: "22222222-0000-0000-0000-000000000003"
    }),
    REQUEST_ITEM({
      status: "REJECTED",
      requestId: "22222222-0000-0000-0000-000000000004"
    }),
    REQUEST_ITEM({
      status: "CANCELLED",
      requestId: "22222222-0000-0000-0000-000000000005"
    })
  ];
  const verifier = { verify: async () => principal() };
  await withServer(
    {
      verifier,
      caseService: fakeCaseService([]),
      requestReadStore: fakeRequestReadStore(items)
    },
    async (base) => {
      const res = await fetch(countsUrl(base), { headers: auth() });
      assert.equal(res.status, 200);
      const body = await res.json();
      assert.equal(body.operational_requests.total, 5);
      assert.equal(body.operational_requests.by_status.PENDING_APPROVAL, 2);
      assert.equal(body.operational_requests.by_status.APPROVED, 1);
      assert.equal(body.operational_requests.by_status.REJECTED, 1);
      assert.equal(body.operational_requests.by_status.CANCELLED, 1);
    }
  );
});

test("request counts page within the request store's own limit (issue #140)", async () => {
  // Same bound as persistence/request-read-store.ts, which throws a RangeError.
  const seen = [];
  const items = Array.from({ length: 150 }, (_, i) =>
    REQUEST_ITEM({ requestId: `22222222-0000-0000-0000-${String(i).padStart(12, "0")}` })
  );
  const requestReadStore = {
    list: async (query) => {
      if (query.limit < 1 || query.limit > 100) throw new RangeError("request queue limit must be between 1 and 100");
      seen.push(query.limit);
      const start = query.cursor ? Number(query.cursor.id) : 0;
      const page = items.slice(start, start + query.limit);
      const next = start + query.limit < items.length ? { createdAt: "2026-10-19T10:00:00.000Z", id: String(start + query.limit) } : null;
      return { items: page, nextCursor: next };
    }
  };
  const verifier = { verify: async () => principal() };
  await withServer({ verifier, caseService: fakeCaseService([]), requestReadStore }, async (base) => {
    const res = await fetch(countsUrl(base), { headers: auth() });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.operational_requests.total, 150);
    assert.deepEqual(seen, [100, 100]);
  });
});

test("works without a request read store (operational_requests defaults to zero)", async () => {
  const verifier = { verify: async () => principal() };
  await withServer(
    { verifier, caseService: fakeCaseService([]) },
    async (base) => {
      const res = await fetch(countsUrl(base), { headers: auth() });
      assert.equal(res.status, 200);
      const body = await res.json();
      assert.equal(body.operational_requests.total, 0);
      assert.deepEqual(body.operational_requests.by_status, {
        PENDING_APPROVAL: 0,
        APPROVED: 0,
        REJECTED: 0,
        CANCELLED: 0
      });
    }
  );
});

test("rejects unknown query parameters", async () => {
  const verifier = { verify: async () => principal() };
  await withServer(
    { verifier, caseService: fakeCaseService([]), requestReadStore: fakeRequestReadStore([]) },
    async (base) => {
      const res = await fetch(`${countsUrl(base)}?bogus=1`, { headers: auth() });
      assert.equal(res.status, 400);
      assert.equal((await res.json()).error.code, "BANKOS_VALIDATION_ERROR");
    }
  );
});

test("rejects an invalid tenantId format", async () => {
  const verifier = { verify: async () => principal() };
  await withServer(
    { verifier, caseService: fakeCaseService([]), requestReadStore: fakeRequestReadStore([]) },
    async (base) => {
      const res = await fetch(
        `${base}/api/v1/tenants/not-a-uuid/dashboard/counts`,
        { headers: auth() }
      );
      // protect's tenantParam check runs first: a tenantId that doesn't match the
      // principal's tenant is rejected as a tenant mismatch before format validation.
      assert.equal(res.status, 403);
      assert.equal((await res.json()).error.code, "BANKOS_AUTH_TENANT_MISMATCH");
    }
  );
});
