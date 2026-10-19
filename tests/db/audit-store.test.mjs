// Append-only audit store (ticket B12), against a real PostgreSQL.
//
// A fake would prove nothing here: the guarantees under test are database
// guarantees. The append-only rule is a trigger, transactional coupling is a
// rollback, and keyset pagination is a row comparison. None of those exist in a
// stub.
//
//     DATABASE_URL=... npm run test:db

import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";

import {
  AuditEventInputError,
  REDACTED
} from "../../apps/api/src/domain/audit.ts";
import {
  appendAuditEvent,
  queryAuditEvents,
  recordAuditEvent
} from "../../apps/api/src/persistence/audit-store.ts";
import { applyMigrations, createScratchDatabase, dropScratchDatabase, hasDatabase } from "./harness.mjs";

const DB = "tovaryn_audit_test";
const TENANT = "11111111-1111-1111-1111-111111111111";
const OTHER_TENANT = "99999999-9999-9999-9999-999999999999";
const REQUEST = "22222222-0000-0000-0000-000000000002";
const AT = "2026-10-19T10:00:00.000Z";

function input(overrides = {}) {
  return {
    scope: "TENANT",
    tenantId: TENANT,
    eventType: "BUSINESS_CONTROL",
    action: "request.approved",
    outcome: "SUCCEEDED",
    actor: { type: "USER", id: "staff-1" },
    resourceType: "OPERATIONAL_REQUEST",
    resourceId: REQUEST,
    sourceModule: "tovaryn-api",
    occurredAt: AT,
    correlationId: "corr-1",
    ...overrides
  };
}

function rangeQuery(overrides = {}) {
  return {
    tenantId: TENANT,
    occurredFrom: new Date("2026-10-19T09:00:00.000Z"),
    occurredTo: new Date("2026-10-19T11:00:00.000Z"),
    limit: 50,
    ...overrides
  };
}

describe("append-only audit store", { skip: !hasDatabase }, () => {
  let pool;

  before(async () => {
    pool = await createScratchDatabase(DB);
    await applyMigrations(pool);
    await pool.query(
      `INSERT INTO tenant (id, code, display_name) VALUES ($1, 'T1', 'One'), ($2, 'T2', 'Two')`,
      [TENANT, OTHER_TENANT]
    );
  });

  after(async () => {
    if (pool) await pool.end();
    await dropScratchDatabase(DB);
  });

  /** Append the way a material action must: inside its own transaction. */
  async function append(overrides = {}) {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const record = await appendAuditEvent(client, input(overrides));
      await client.query("COMMIT");
      return record;
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  }

  it("stores an event and returns the database-recorded time (§7)", async () => {
    const record = await append({ correlationId: "corr-store-1" });

    assert.match(record.id, /^[0-9a-f-]{36}$/);
    assert.equal(record.occurredAt, AT);
    assert.ok(Date.parse(record.recordedAt) >= Date.parse(AT));
    assert.equal(record.scope, "TENANT");
    assert.equal(record.tenantId, TENANT);
    assert.equal(record.actor.type, "USER");
    assert.equal(record.actor.id, "staff-1");
    assert.equal(record.resourceType, "OPERATIONAL_REQUEST");
    assert.equal(record.resourceId, REQUEST);
    assert.equal(record.correlationId, "corr-store-1");
    assert.equal(record.metadata.password, undefined);
  });

  it("redacts secrets before they reach the table, not on read (§24)", async () => {
    const record = await append({
      correlationId: "corr-redact-1",
      beforeState: { password: "old-secret", phone: "+10000000000" },
      afterState: { password: "new-secret", phone: "+10000000001" },
      metadata: { nested: { access_token: "token-value" }, note: "kept" }
    });

    assert.deepEqual(record.beforeState, { password: REDACTED, phone: "+10000000000" });
    assert.deepEqual(record.afterState, { password: REDACTED, phone: "+10000000001" });
    assert.deepEqual(record.metadata, { nested: { access_token: REDACTED }, note: "kept" });

    // Read the raw columns too, so this cannot pass merely because the mapper
    // redacted on the way out.
    const { rows } = await pool.query(
      `SELECT before_state, after_state, metadata FROM audit_event WHERE id = $1`,
      [record.id]
    );
    assert.deepEqual(rows[0], {
      before_state: { password: REDACTED, phone: "+10000000000" },
      after_state: { password: REDACTED, phone: "+10000000001" },
      metadata: { nested: { access_token: REDACTED }, note: "kept" }
    });
  });

  it("loses the evidence when the business transaction rolls back (§41)", async () => {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      await appendAuditEvent(client, input({ correlationId: "corr-rollback-1" }));
      await client.query("ROLLBACK");
    } finally {
      client.release();
    }

    const { rows } = await pool.query(
      `SELECT count(*)::int AS count FROM audit_event WHERE correlation_id = 'corr-rollback-1'`
    );
    assert.equal(rows[0].count, 0);
  });

  it("reconstructs actor, tenant, resource and correlation (§56.1-2)", async () => {
    await append({
      correlationId: "corr-reconstruct-1",
      actor: { type: "USER", id: "staff-9" },
      resourceId: "44444444-0000-0000-0000-000000000004"
    });

    const page = await queryAuditEvents(pool, rangeQuery({ correlationId: "corr-reconstruct-1" }));
    assert.equal(page.events.length, 1);
    const [event] = page.events;
    assert.equal(event.tenantId, TENANT);
    assert.equal(event.actor.id, "staff-9");
    assert.equal(event.actor.type, "USER");
    assert.equal(event.resourceType, "OPERATIONAL_REQUEST");
    assert.equal(event.resourceId, "44444444-0000-0000-0000-000000000004");
    assert.equal(event.correlationId, "corr-reconstruct-1");
    assert.equal(event.action, "request.approved");
    assert.equal(event.outcome, "SUCCEEDED");
  });

  it("filters by every documented attribute", async () => {
    await append({
      correlationId: "corr-filter-1",
      action: "request.rejected",
      outcome: "DENIED",
      actor: { type: "USER", id: "staff-filter" },
      resourceId: "55555555-0000-0000-0000-000000000005"
    });

    const cases = [
      { action: "request.rejected" },
      { actorId: "staff-filter" },
      { resourceType: "OPERATIONAL_REQUEST" },
      { resourceId: "55555555-0000-0000-0000-000000000005" },
      { outcome: "DENIED" },
      { correlationId: "corr-filter-1" }
    ];

    for (const filter of cases) {
      const page = await queryAuditEvents(pool, rangeQuery({ correlationId: "corr-filter-1", ...filter }));
      assert.equal(page.events.length, 1, JSON.stringify(filter));
      assert.equal(page.events[0].correlationId, "corr-filter-1");
    }

    const mismatch = await queryAuditEvents(pool, rangeQuery({ correlationId: "corr-filter-1", outcome: "FAILED" }));
    assert.equal(mismatch.events.length, 0);
  });

  it("keeps tenants apart even when every other value matches", async () => {
    await append({ correlationId: "corr-iso-1" });
    await append({ tenantId: OTHER_TENANT, correlationId: "corr-iso-1" });

    const page = await queryAuditEvents(pool, rangeQuery({ correlationId: "corr-iso-1" }));
    assert.equal(page.events.length, 1);
    assert.equal(page.events[0].tenantId, TENANT);
  });

  it("treats the time range as [from, to)", async () => {
    const from = "2026-10-19T09:00:00.000Z";
    const to = "2026-10-19T10:00:00.000Z";

    await append({ correlationId: "corr-range-1", occurredAt: from });
    await append({ correlationId: "corr-range-1", occurredAt: "2026-10-19T09:59:59.999Z" });
    await append({ correlationId: "corr-range-1", occurredAt: to });

    const page = await queryAuditEvents(
      pool,
      rangeQuery({ correlationId: "corr-range-1", occurredFrom: new Date(from), occurredTo: new Date(to) })
    );

    assert.deepEqual(page.events.map((event) => event.occurredAt).sort(), [from, "2026-10-19T09:59:59.999Z"].sort());
  });

  it("pages on (occurred_at, id) without gaps or duplicates when timestamps collide", async () => {
    const ids = [];
    for (let i = 0; i < 5; i += 1) {
      const record = await append({ correlationId: "corr-page-1", occurredAt: AT });
      ids.push(record.id);
    }

    const seen = [];
    let cursor = null;
    for (let guard = 0; guard < 10; guard += 1) {
      const page = await queryAuditEvents(
        pool,
        rangeQuery({ correlationId: "corr-page-1", limit: 2, cursor })
      );
      seen.push(...page.events.map((event) => event.id));
      cursor = page.nextCursor;
      if (cursor === null) break;
    }

    assert.equal(seen.length, 5);
    assert.equal(new Set(seen).size, 5);
    // All five share a timestamp, so the id is the only stable tiebreaker (§9).
    assert.deepEqual(seen, [...ids].sort().reverse());
  });

  it("allows an explicitly platform-scoped event without inventing a tenant (§16)", async () => {
    const record = await append({
      scope: "PLATFORM",
      tenantId: null,
      eventType: "ADMINISTRATIVE",
      action: "configuration.changed",
      resourceType: "CONFIGURATION",
      resourceId: "profile.default",
      correlationId: "corr-platform-1"
    });

    assert.equal(record.scope, "PLATFORM");
    assert.equal(record.tenantId, null);

    // A tenant-scoped query must not see platform evidence.
    const page = await queryAuditEvents(pool, rangeQuery({ correlationId: "corr-platform-1" }));
    assert.equal(page.events.length, 0);
  });

  it("refuses to write an invalid event and leaves no row behind", async () => {
    await assert.rejects(
      () => append({ correlationId: "corr-invalid-1", action: "Not A Verb" }),
      (error) => error instanceof AuditEventInputError
    );

    const { rows } = await pool.query(
      `SELECT count(*)::int AS count FROM audit_event WHERE correlation_id = 'corr-invalid-1'`
    );
    assert.equal(rows[0].count, 0);
  });

  it("can append a standalone event where there is no business transaction", async () => {
    const record = await recordAuditEvent(pool, input({ correlationId: "corr-standalone-1" }));

    const page = await queryAuditEvents(pool, rangeQuery({ correlationId: "corr-standalone-1" }));
    assert.equal(page.events.length, 1);
    assert.equal(page.events[0].id, record.id);
  });

  it("refuses query bounds the store cannot honour", async () => {
    await assert.rejects(() => queryAuditEvents(pool, rangeQuery({ limit: 0 })), RangeError);
    await assert.rejects(
      () =>
        queryAuditEvents(
          pool,
          rangeQuery({ occurredFrom: new Date(AT), occurredTo: new Date(AT) })
        ),
      RangeError
    );
  });

  // ── Append-only enforcement (§38/§39) ──────────────────────────────────────

  it("the database refuses to rewrite, delete or truncate history", async () => {
    const { rows } = await pool.query(
      `SELECT id FROM audit_event WHERE correlation_id = 'corr-store-1' LIMIT 1`
    );
    const id = rows[0].id;

    await assert.rejects(
      pool.query(`UPDATE audit_event SET action = 'tampered.action' WHERE id = $1`, [id]),
      /audit_event is append-only: UPDATE/
    );
    await assert.rejects(
      pool.query(`DELETE FROM audit_event WHERE id = $1`, [id]),
      /audit_event is append-only: DELETE/
    );
    await assert.rejects(
      pool.query(`TRUNCATE audit_event`),
      /audit_event is append-only: TRUNCATE/
    );

    // The evidence is still there and unchanged.
    const after = await pool.query(`SELECT action FROM audit_event WHERE id = $1`, [id]);
    assert.equal(after.rows[0].action, "request.approved");
  });
});
