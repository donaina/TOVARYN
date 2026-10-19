// End-to-end audit path (ticket B12): HTTP → authorization → real store →
// PostgreSQL, including the §54 self-audit.
//
//     DATABASE_URL=... npm run test:db

import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";

import { createApp } from "../../apps/api/src/app.ts";
import { queryAuditEvents, recordAuditEvent } from "../../apps/api/src/persistence/audit-store.ts";
import { applyMigrations, createScratchDatabase, dropScratchDatabase, hasDatabase } from "./harness.mjs";

const DB = "tovaryn_audit_route_test";
const TENANT = "11111111-1111-1111-1111-111111111111";
const OTHER_TENANT = "99999999-9999-9999-9999-999999999999";
const REQUEST = "22222222-0000-0000-0000-000000000002";

const silentLogger = { info: () => {}, warn: () => {}, error: () => {} };

const PRINCIPAL = {
  subject: "staff-int",
  tenantId: TENANT,
  branchIds: [],
  roles: ["staff.compliance_officer"],
  permissions: ["audit.view"],
  expiresAt: Math.floor(Date.now() / 1000) + 300,
  kind: "staff"
};

describe("authorized audit query, end to end", { skip: !hasDatabase }, () => {
  let pool;
  let server;
  let base;
  let seeded;

  before(async () => {
    pool = await createScratchDatabase(DB);
    await applyMigrations(pool);
    await pool.query(`INSERT INTO tenant (id, code, display_name) VALUES ($1, 'T1', 'One')`, [TENANT]);

    seeded = await recordAuditEvent(pool, {
      scope: "TENANT",
      tenantId: TENANT,
      eventType: "BUSINESS_CONTROL",
      action: "request.approved",
      outcome: "SUCCEEDED",
      actor: { type: "USER", id: "staff-maker" },
      resourceType: "OPERATIONAL_REQUEST",
      resourceId: REQUEST,
      sourceModule: "tovaryn-api",
      occurredAt: new Date().toISOString(),
      correlationId: "corr-int-seed"
    });

    const app = createApp({
      logger: silentLogger,
      audit: {
        verifier: { verify: async () => PRINCIPAL },
        query: (query) => queryAuditEvents(pool, query),
        record: (input) => recordAuditEvent(pool, input)
      }
    });
    server = app.listen(0, "127.0.0.1");
    await new Promise((resolve) => server.once("listening", resolve));
    base = `http://127.0.0.1:${server.address().port}`;
  });

  after(async () => {
    if (server) await new Promise((resolve) => server.close(resolve));
    if (pool) await pool.end();
    await dropScratchDatabase(DB);
  });

  const url = (tenant = TENANT, query = "") =>
    `${base}/api/v1/tenants/${tenant}/audit-events${query === "" ? "" : `?${query}`}`;

  it("returns tenant evidence and records the access that produced it (§54)", async () => {
    const res = await fetch(url(TENANT, "correlation_id=corr-int-seed"), {
      headers: { authorization: "Bearer test-token", "x-correlation-id": "corr_int_access-1" }
    });
    assert.equal(res.status, 200);

    const body = await res.json();
    assert.equal(body.data.length, 1);
    assert.equal(body.data[0].id, seeded.id);
    assert.equal(body.data[0].actor.id, "staff-maker");
    assert.equal(body.data[0].correlation_id, "corr-int-seed");
    assert.equal(body.page.has_more, false);

    const self = await queryAuditEvents(pool, {
      tenantId: TENANT,
      occurredFrom: new Date(Date.now() - 5 * 60 * 1000),
      occurredTo: new Date(Date.now() + 60 * 1000),
      correlationId: "corr_int_access-1",
      limit: 10
    });

    assert.equal(self.events.length, 1);
    const [event] = self.events;
    assert.equal(event.action, "audit.queried");
    assert.equal(event.eventType, "DATA_ACCESS");
    assert.equal(event.actor.id, "staff-int");
    assert.equal(event.resourceType, "AUDIT_LOG");
    assert.equal(event.resourceId, TENANT);
    assert.equal(event.metadata.result_count, 1);
  });

  it("does not record access when authorization fails", async () => {
    const before = await pool.query(
      `SELECT count(*)::int AS count FROM audit_event WHERE action = 'audit.queried'`
    );

    const unauthenticated = await fetch(url(TENANT));
    assert.equal(unauthenticated.status, 401);

    const wrongTenant = await fetch(url(OTHER_TENANT), {
      headers: { authorization: "Bearer test-token", "x-correlation-id": "corr_int_access-2" }
    });
    assert.equal(wrongTenant.status, 403);

    const after = await pool.query(
      `SELECT count(*)::int AS count FROM audit_event WHERE action = 'audit.queried'`
    );
    assert.equal(after.rows[0].count, before.rows[0].count);
  });
});
