// Authorized audit query route (ticket B12).
//
// The store is faked here so these tests are about the boundary: who may ask,
// what may be asked, which bounds apply, and whether access is itself recorded.
// The database guarantees are tested separately in tests/db.
//
//     npm test

import test from "node:test";
import assert from "node:assert/strict";

import { createApp } from "../../apps/api/src/app.ts";

const TENANT = "11111111-1111-1111-1111-111111111111";
const OTHER_TENANT = "99999999-9999-9999-9999-999999999999";
const REQUEST = "22222222-0000-0000-0000-000000000002";
const EVENT_ID = "33333333-0000-0000-0000-000000000003";
const AT = "2026-10-19T10:00:00.000Z";
const DAY_MS = 24 * 60 * 60 * 1000;

const silentLogger = { info: () => {}, warn: () => {}, error: () => {} };

function principal(overrides = {}) {
  return {
    subject: "staff-1",
    tenantId: TENANT,
    branchIds: [],
    roles: ["staff.compliance_officer"],
    permissions: ["audit.view"],
    expiresAt: Math.floor(Date.now() / 1000) + 300,
    kind: "staff",
    ...overrides
  };
}

function record(overrides = {}) {
  return {
    id: EVENT_ID,
    scope: "TENANT",
    tenantId: TENANT,
    eventType: "BUSINESS_CONTROL",
    action: "request.approved",
    outcome: "SUCCEEDED",
    actor: { type: "USER", id: "staff-1", effectiveId: null },
    resourceType: "OPERATIONAL_REQUEST",
    resourceId: REQUEST,
    sourceModule: "tovaryn-api",
    occurredAt: AT,
    correlationId: "corr-1",
    requestId: "req-1",
    channel: null,
    reason: null,
    workflowInstanceId: null,
    beforeState: null,
    afterState: null,
    metadata: {},
    recordedAt: "2026-10-19T10:00:01.000Z",
    ...overrides
  };
}

async function withServer(audit, run) {
  const app = createApp({ logger: silentLogger, audit });
  const server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  const { port } = server.address();
  try {
    await run(`http://127.0.0.1:${port}`);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

function auditOptions(overrides = {}) {
  const calls = { queries: [], records: [] };
  const queryImpl = overrides.query ?? (async () => ({ events: [record()], nextCursor: null }));
  const recordImpl = overrides.record ?? (async () => ({ id: "audit-self" }));

  return {
    options: {
      verifier: overrides.verifier ?? { verify: async () => principal() },
      query: async (query) => {
        calls.queries.push(query);
        return queryImpl(query);
      },
      record: async (input) => {
        calls.records.push(input);
        return recordImpl(input);
      }
    },
    calls
  };
}

const url = (base, tenant = TENANT, query = "") =>
  `${base}/api/v1/tenants/${tenant}/audit-events${query === "" ? "" : `?${query}`}`;

const auth = (correlation = "corr_route-1") => ({
  authorization: "Bearer test-token",
  "x-correlation-id": correlation
});

// ── Authorization ────────────────────────────────────────────────────────────

test("an unauthenticated request is refused before anything is queried", async () => {
  const { options, calls } = auditOptions();

  await withServer(options, async (base) => {
    const res = await fetch(url(base));
    assert.equal(res.status, 401);
    assert.equal((await res.json()).error.code, "BANKOS_AUTH_INVALID_TOKEN");
  });

  assert.equal(calls.queries.length, 0);
  assert.equal(calls.records.length, 0);
});

test("a caller without audit.view is refused (§53, AUD-131)", async () => {
  const { options, calls } = auditOptions({
    verifier: { verify: async () => principal({ permissions: ["case.view"] }) }
  });

  await withServer(options, async (base) => {
    const res = await fetch(url(base), { headers: auth() });
    assert.equal(res.status, 403);
    const body = await res.json();
    assert.equal(body.error.code, "BANKOS_AUTH_PERMISSION_DENIED");
    assert.equal(body.error.details[0].message, "Permission required: audit.view.");
  });

  assert.equal(calls.queries.length, 0);
});

test("a caller cannot read another tenant's audit trail by editing the URL (§22)", async () => {
  const { options, calls } = auditOptions();

  await withServer(options, async (base) => {
    const res = await fetch(url(base, OTHER_TENANT), { headers: auth() });
    assert.equal(res.status, 403);
    assert.equal((await res.json()).error.code, "BANKOS_AUTH_TENANT_MISMATCH");
  });

  assert.equal(calls.queries.length, 0);
});

test("an explicit cross-tenant capability may read any tenant, and is still audited", async () => {
  const { options, calls } = auditOptions({
    verifier: {
      verify: async () =>
        principal({ tenantId: null, permissions: ["audit.view", "platform.cross_tenant"] })
    }
  });

  await withServer(options, async (base) => {
    const res = await fetch(url(base), { headers: auth() });
    assert.equal(res.status, 200);
  });

  assert.equal(calls.queries[0].tenantId, TENANT);
  assert.equal(calls.records[0].tenantId, TENANT);
  assert.equal(calls.records[0].actor.id, "staff-1");
});

// ── Query mapping and evidence ───────────────────────────────────────────────

test("returns the collection envelope and maps evidence to the wire contract", async () => {
  const { options, calls } = auditOptions();

  await withServer(options, async (base) => {
    const res = await fetch(url(base), { headers: auth("corr_route-9") });
    assert.equal(res.status, 200);
    const body = await res.json();

    assert.equal(body.page.next_cursor, null);
    assert.equal(body.page.has_more, false);
    assert.equal(body.page.limit, 50);
    assert.deepEqual(body.page.filters, {});
    assert.equal(body.data.length, 1);
    assert.deepEqual(body.data[0], {
      id: EVENT_ID,
      scope: "TENANT",
      tenant_id: TENANT,
      event_type: "BUSINESS_CONTROL",
      action: "request.approved",
      outcome: "SUCCEEDED",
      actor: { type: "USER", id: "staff-1", effective_id: null },
      resource_type: "OPERATIONAL_REQUEST",
      resource_id: REQUEST,
      correlation_id: "corr-1",
      request_id: "req-1",
      source_module: "tovaryn-api",
      channel: null,
      reason: null,
      workflow_instance_id: null,
      before_state: null,
      after_state: null,
      metadata: {},
      occurred_at: AT,
      recorded_at: "2026-10-19T10:00:01.000Z"
    });
  });

  const [query] = calls.queries;
  assert.equal(query.limit, 50);
  assert.equal(query.tenantId, TENANT);
  assert.equal(query.cursor, null);
  const span = query.occurredTo.getTime() - query.occurredFrom.getTime();
  assert.ok(Math.abs(span - 30 * DAY_MS) < 1000, "default range should be 30 days");
});

test("echoes the effective window and applied filters, so an empty page is not ambiguous (§54, §55)", async () => {
  const { options } = auditOptions({
    // Empty result: the answer is still a bounded page over a stated window.
    query: async () => ({ events: [], nextCursor: null })
  });

  const from = "2026-10-01T00:00:00.000Z";
  const to = "2026-10-02T00:00:00.000Z";
  const filters = "limit=10&action=request.approved&outcome=DENIED";

  await withServer(options, async (base) => {
    const res = await fetch(url(base, TENANT, `${filters}&occurred_from=${from}&occurred_to=${to}`), {
      headers: auth()
    });
    assert.equal(res.status, 200);

    const body = await res.json();
    assert.deepEqual(body.data, []);
    assert.deepEqual(body.page, {
      limit: 10,
      occurred_from: from,
      occurred_to: to,
      filters: { action: "request.approved", outcome: "DENIED" },
      next_cursor: null,
      has_more: false
    });
  });
});

test("echoes the default window even when no date parameters are supplied", async () => {
  const { options } = auditOptions();

  await withServer(options, async (base) => {
    const res = await fetch(url(base), { headers: auth() });
    const body = await res.json();

    // Without this, a client cannot distinguish "nothing in the last 30 days"
    // from "nothing at all".
    assert.equal(Date.parse(body.page.occurred_to) - Date.parse(body.page.occurred_from), 30 * DAY_MS);
    assert.equal(body.page.limit, 50);
    assert.deepEqual(body.page.filters, {});
  });
});

test("access to audit evidence is itself recorded with actor, tenant and correlation (§54)", async () => {
  const { options, calls } = auditOptions();

  await withServer(options, async (base) => {
    await fetch(url(base, TENANT, "limit=1&action=request.approved"), { headers: auth("corr_route-2") });
  });

  assert.equal(calls.records.length, 1);
  const self = calls.records[0];
  assert.equal(self.action, "audit.queried");
  assert.equal(self.eventType, "DATA_ACCESS");
  assert.equal(self.scope, "TENANT");
  assert.equal(self.tenantId, TENANT);
  assert.equal(self.actor.type, "USER");
  assert.equal(self.actor.id, "staff-1");
  assert.equal(self.resourceType, "AUDIT_LOG");
  assert.equal(self.resourceId, TENANT);
  assert.equal(self.correlationId, "corr_route-2");
  assert.match(self.requestId, /^[0-9a-f-]{36}$/);
  assert.deepEqual(self.metadata.filters, { action: "request.approved" });
  assert.equal(self.metadata.result_count, 1);
});

test("a failure to record access fails the request instead of returning untraced evidence", async () => {
  const { options } = auditOptions({
    record: async () => {
      throw new Error("audit store unavailable");
    }
  });

  await withServer(options, async (base) => {
    const res = await fetch(url(base), { headers: auth() });
    assert.equal(res.status, 500);
    const body = await res.json();
    assert.equal(body.error.code, "BANKOS_INTERNAL_ERROR");
    assert.equal("data" in body, false);
  });
});

// ── Filters and bounds ───────────────────────────────────────────────────────

test("every documented filter reaches the store with the documented name", async () => {
  const { options, calls } = auditOptions();

  const query =
    "action=request.approved&actor_id=staff-1&resource_type=OPERATIONAL_REQUEST" +
    `&resource_id=${REQUEST}&outcome=SUCCEEDED&correlation_id=corr-1`;

  await withServer(options, async (base) => {
    const res = await fetch(url(base, TENANT, query), { headers: auth() });
    assert.equal(res.status, 200);
  });

  const [parsed] = calls.queries;
  assert.equal(parsed.tenantId, TENANT);
  assert.equal(parsed.limit, 50);
  assert.equal(parsed.cursor, null);
  assert.equal(parsed.action, "request.approved");
  assert.equal(parsed.actorId, "staff-1");
  assert.equal(parsed.resourceType, "OPERATIONAL_REQUEST");
  assert.equal(parsed.resourceId, REQUEST);
  assert.equal(parsed.outcome, "SUCCEEDED");
  assert.equal(parsed.correlationId, "corr-1");
});

test("an explicit range is honoured and boundaries are half-open", async () => {
  const { options, calls } = auditOptions();
  const from = "2026-10-01T00:00:00.000Z";
  const to = "2026-10-02T00:00:00.000Z";

  await withServer(options, async (base) => {
    const res = await fetch(url(base, TENANT, `occurred_from=${from}&occurred_to=${to}`), { headers: auth() });
    assert.equal(res.status, 200);
  });

  assert.equal(calls.queries[0].occurredFrom.toISOString(), from);
  assert.equal(calls.queries[0].occurredTo.toISOString(), to);
});

test("refuses an unbounded or impossible date range (§44)", async () => {
  const cases = [
    ["occurred_from=2026-10-02T00:00:00.000Z&occurred_to=2026-10-01T00:00:00.000Z", "invalid_range"],
    ["occurred_from=2026-01-01T00:00:00.000Z&occurred_to=2026-10-01T00:00:00.000Z", "range_too_large"],
    ["occurred_from=2026-10-01", "invalid_format"],
    ["occurred_to=tomorrow", "invalid_format"]
  ];

  for (const [query, code] of cases) {
    const { options, calls } = auditOptions();
    await withServer(options, async (base) => {
      const res = await fetch(url(base, TENANT, query), { headers: auth() });
      assert.equal(res.status, 400, query);
      const body = await res.json();
      assert.equal(body.error.code, "BANKOS_VALIDATION_ERROR");
      assert.ok(body.error.details.some((detail) => detail.code === code), `${query} → ${code}`);
    });
    assert.equal(calls.queries.length, 0);
  }
});

test("caps the page size instead of allowing an unbounded scan", async () => {
  for (const [value, code] of [
    ["0", "out_of_range"],
    ["201", "out_of_range"],
    ["abc", "invalid"]
  ]) {
    const { options, calls } = auditOptions();
    await withServer(options, async (base) => {
      const res = await fetch(url(base, TENANT, `limit=${value}`), { headers: auth() });
      assert.equal(res.status, 400, `limit=${value}`);
      assert.ok((await res.json()).error.details.some((detail) => detail.code === code));
    });
    assert.equal(calls.queries.length, 0);
  }
});

test("rejects unknown query parameters (API-QUERY-PRN-002)", async () => {
  const { options, calls } = auditOptions();

  await withServer(options, async (base) => {
    const res = await fetch(url(base, TENANT, "include=everything"), { headers: auth() });
    assert.equal(res.status, 400);
    assert.ok(
      (await res.json()).error.details.some((detail) => detail.code === "unknown_parameter")
    );
  });

  assert.equal(calls.queries.length, 0);
});

test("rejects malformed filter values rather than broadening the query", async () => {
  const cases = [
    "action=Approved+Request",
    "outcome=MAYBE",
    "resource_type=operational_request",
    "resource_id=abc",
    "correlation_id=has+spaces",
    "limit=1&limit=2"
  ];

  for (const query of cases) {
    const { options, calls } = auditOptions();
    await withServer(options, async (base) => {
      const res = await fetch(url(base, TENANT, query), { headers: auth() });
      assert.equal(res.status, 400, query);
    });
    assert.equal(calls.queries.length, 0, query);
  }
});

test("a resource id requires its type, because an id alone is ambiguous", async () => {
  const { options } = auditOptions();

  await withServer(options, async (base) => {
    const res = await fetch(url(base, TENANT, `resource_id=${REQUEST}`), { headers: auth() });
    assert.equal(res.status, 400);
    assert.ok(
      (await res.json()).error.details.some(
        (detail) => detail.field === "resource_type" && detail.code === "required"
      )
    );
  });
});

// ── Pagination ───────────────────────────────────────────────────────────────

test("returns an opaque cursor and decodes it on the next request", async () => {
  const cursor = { occurredAt: AT, id: EVENT_ID };
  const { options, calls } = auditOptions({
    query: async () => ({ events: [record()], nextCursor: cursor })
  });

  await withServer(options, async (base) => {
    const first = await fetch(url(base, TENANT, "limit=1"), { headers: auth() });
    const body = await first.json();
    assert.equal(body.page.has_more, true);
    assert.equal(typeof body.page.next_cursor, "string");
    // The client must treat this as opaque: it does not contain the sort key.
    assert.doesNotMatch(body.page.next_cursor, /2026-10-19|33333333/);

    const second = await fetch(url(base, TENANT, `limit=1&cursor=${body.page.next_cursor}`), {
      headers: auth()
    });
    assert.equal(second.status, 200);
  });

  assert.deepEqual(calls.queries[1].cursor, cursor);
});

test("a malformed cursor is a validation error, not a silent first page", async () => {
  const { options, calls } = auditOptions();

  await withServer(options, async (base) => {
    const res = await fetch(url(base, TENANT, "cursor=not-a-cursor"), { headers: auth() });
    assert.equal(res.status, 400);
    assert.ok((await res.json()).error.details.some((detail) => detail.field === "cursor"));
  });

  assert.equal(calls.queries.length, 0);
});
