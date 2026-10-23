// Durable retention configuration, legal hold and status query (B12.2a).
//
// Requires DATABASE_URL and a disposable PostgreSQL:
//
//     DATABASE_URL=... npm run test:db
//
// These tests prove:
//   * the migration seeds no policy, duration or hold;
//   * policy versions and material changes are audited in one transaction;
//   * optimistic policy updates cannot silently overwrite another writer;
//   * holds are tenant-scoped, auditable and release once;
//   * the read-only status query respects category, resource and time scope;
//   * an active hold always wins over the archive cutoff.

import { after, before, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import {
  createRetentionStore,
  readRetentionStatus
} from "../../apps/api/src/persistence/retention-store.ts";
import {
  AUDIT_RETENTION_CATEGORY,
  RetentionValidationError
} from "../../apps/api/src/domain/retention.ts";
import {
  applyMigrations,
  createScratchDatabase,
  dropScratchDatabase,
  hasDatabase,
  truncateAll
} from "./harness.mjs";

const DB = "tovaryn_retention_test";
const TENANT = "11111111-1111-1111-1111-111111111111";
const OTHER_TENANT = "99999999-9999-9999-9999-999999999999";
const AT = "2026-10-23T00:00:00.000Z";
const AS_OF = "2026-10-31T00:00:00.000Z";
const ACTOR = { id: "user:compliance", type: "USER" };

function policy(overrides = {}) {
  return {
    dataCategory: AUDIT_RETENTION_CATEGORY,
    activeRetentionDays: 10,
    archiveRetentionDays: 30,
    enabled: true,
    ...overrides
  };
}

function hold(overrides = {}) {
  return {
    dataCategory: AUDIT_RETENTION_CATEGORY,
    reason: "Synthetic investigation hold",
    authority: "Synthetic compliance authority",
    createdBy: "user:compliance",
    effectiveFrom: "2026-10-20T00:00:00.000Z",
    ...overrides
  };
}

async function auditCount(pool) {
  const { rows } = await pool.query(`SELECT count(*)::int AS count FROM audit_event`);
  return rows[0].count;
}

async function versionRows(pool) {
  const { rows } = await pool.query(
    `SELECT version, active_retention_days, archive_retention_days, enabled, created_by
       FROM retention_policy_version
      ORDER BY version`
  );
  return rows;
}

/**
 * Insert a synthetic event with explicit business and ingestion times. The
 * public writer always lets the database set `recorded_at`; these fixtures need
 * an old ingestion time to exercise retention, so they use a direct insert with
 * synthetic values. Redaction is irrelevant to these plain test fields.
 */
async function insertAudit(pool, resourceId, { occurredAt, recordedAt = occurredAt, tenant = TENANT }) {
  await pool.query(
    `INSERT INTO audit_event
       (id, scope, tenant_id, event_type, action, outcome, actor_type, actor_id,
        resource_type, resource_id, source_module, occurred_at, recorded_at)
     VALUES ($1, 'TENANT', $2, 'BUSINESS_CONTROL', 'test.event', 'SUCCEEDED',
             'SERVICE', 'synthetic-service', 'OPERATIONAL_REQUEST', $3,
             'synthetic-test', $4, $5)`,
    [randomUUID(), tenant, resourceId, new Date(occurredAt), new Date(recordedAt)]
  );
}

describe("retention store and status (PostgreSQL)", { skip: !hasDatabase }, () => {
  let pool;
  let store;
  let seededCounts;

  before(async () => {
    pool = await createScratchDatabase(DB);
    await applyMigrations(pool);
    seededCounts = (
      await pool.query(
        `SELECT
           (SELECT count(*)::int FROM retention_policy) AS policies,
           (SELECT count(*)::int FROM retention_policy_version) AS versions,
           (SELECT count(*)::int FROM retention_hold) AS holds`
      )
    ).rows[0];
    store = createRetentionStore(pool);
  });

  after(async () => {
    if (pool) await pool.end();
    await dropScratchDatabase(DB);
  });

  beforeEach(async () => {
    await truncateAll(
      pool,
      `retention_policy_version, retention_hold, retention_policy,
       idempotency_record, processed_event, audit_event, outbox_event, operational_request,
       operation, workflow_approval, workflow_task, workflow_instance, case_record,
       staff_user, tenant`
    );
    await pool.query(
      `INSERT INTO tenant (id, code, display_name) VALUES
         ($1, 'T1', 'Test Bank'),
         ($2, 'T2', 'Other Bank')`,
      [TENANT, OTHER_TENANT]
    );
  });

  it("ships with no policy, version or hold seeded", () => {
    assert.deepEqual(seededCounts, { policies: 0, versions: 0, holds: 0 });
  });

  it("creates a disabled-by-default policy, version 1 and an administrative audit event", async () => {
    const created = await store.createPolicy(
      TENANT,
      policy({ enabled: false }),
      ACTOR,
      AT
    );
    assert.equal(created.ok, true);
    assert.equal(created.policy.version, 1);
    assert.equal(created.policy.enabled, false);
    assert.equal(created.policy.archiveRetentionDays, 30);

    assert.deepEqual(await versionRows(pool), [
      {
        version: 1,
        active_retention_days: 10,
        archive_retention_days: 30,
        enabled: false,
        created_by: ACTOR.id
      }
    ]);
    const { rows } = await pool.query(
      `SELECT action, event_type, actor_id, resource_type, resource_id
         FROM audit_event ORDER BY recorded_at`
    );
    assert.deepEqual(rows, [
      {
        action: "retention.policy_created",
        event_type: "ADMINISTRATIVE",
        actor_id: ACTOR.id,
        resource_type: "RETENTION_POLICY",
        resource_id: created.policy.id
      }
    ]);
  });

  it("refuses a duplicate category without creating a second version or event", async () => {
    assert.equal((await store.createPolicy(TENANT, policy(), ACTOR, AT)).ok, true);
    const duplicate = await store.createPolicy(TENANT, policy(), ACTOR, AT);
    assert.equal(duplicate.ok, false);
    assert.equal(duplicate.reason, "exists");
    assert.equal((await versionRows(pool)).length, 1);
    assert.equal(await auditCount(pool), 1);
  });

  it("updates with an optimistic version and records the previous and new policy", async () => {
    const created = await store.createPolicy(TENANT, policy(), ACTOR, AT);
    assert.equal(created.ok, true);

    const updated = await store.updatePolicy(
      TENANT,
      AUDIT_RETENTION_CATEGORY,
      1,
      policy({ activeRetentionDays: 20, archiveRetentionDays: 40, enabled: false }),
      ACTOR,
      "2026-10-24T00:00:00.000Z"
    );
    assert.equal(updated.ok, true);
    assert.equal(updated.policy.version, 2);
    assert.equal(updated.policy.archiveRetentionDays, 40);

    assert.deepEqual(
      (await versionRows(pool)).map((row) => row.version),
      [1, 2]
    );
    const { rows } = await pool.query(
      `SELECT action, before_state, after_state
         FROM audit_event ORDER BY recorded_at, id`
    );
    assert.equal(rows.length, 2);
    assert.equal(rows[1].action, "retention.policy_updated");
    assert.equal(rows[1].before_state.version, 1);
    assert.equal(rows[1].after_state.version, 2);
  });

  it("refuses a stale policy update and leaves the current row and history unchanged", async () => {
    await store.createPolicy(TENANT, policy(), ACTOR, AT);
    const stale = await store.updatePolicy(
      TENANT,
      AUDIT_RETENTION_CATEGORY,
      99,
      policy({ archiveRetentionDays: 60 }),
      ACTOR,
      AT
    );
    assert.equal(stale.ok, false);
    assert.equal(stale.reason, "version_conflict");
    assert.equal((await store.getPolicy(TENANT, AUDIT_RETENTION_CATEGORY)).version, 1);
    assert.equal((await versionRows(pool)).length, 1);
    assert.equal(await auditCount(pool), 1);
  });

  it("does not let an update change the policy category", async () => {
    await store.createPolicy(TENANT, policy(), ACTOR, AT);
    await assert.rejects(
      store.updatePolicy(
        TENANT,
        AUDIT_RETENTION_CATEGORY,
        1,
        policy({ dataCategory: "case_record" }),
        ACTOR,
        AT
      ),
      RetentionValidationError
    );
    assert.equal((await store.listPolicies(TENANT)).length, 1);
    assert.equal((await versionRows(pool)).length, 1);
  });

  it("isolates policies by tenant and lists versions newest first", async () => {
    await store.createPolicy(TENANT, policy(), ACTOR, AT);
    await store.updatePolicy(
      TENANT,
      AUDIT_RETENTION_CATEGORY,
      1,
      policy({ archiveRetentionDays: 45 }),
      ACTOR,
      AT
    );
    assert.equal(await store.getPolicy(OTHER_TENANT, AUDIT_RETENTION_CATEGORY), null);
    assert.deepEqual(await store.listPolicies(OTHER_TENANT), []);
    assert.deepEqual(
      (await store.listPolicyVersions(TENANT, AUDIT_RETENTION_CATEGORY)).map((row) => row.version),
      [2, 1]
    );
  });

  it("creates a scoped hold with audit evidence and releases it once", async () => {
    const created = await store.createHold(
      TENANT,
      hold({
        resourceType: "OPERATIONAL_REQUEST",
        resourceId: "REQ-1",
        scopeFrom: "2026-09-01T00:00:00.000Z",
        scopeTo: "2026-10-01T00:00:00.000Z"
      }),
      ACTOR
    );
    assert.equal(created.resourceType, "OPERATIONAL_REQUEST");
    assert.equal(created.resourceId, "REQ-1");
    assert.equal(created.releasedAt, null);

    const active = await store.listHolds(TENANT, {
      dataCategory: AUDIT_RETENTION_CATEGORY,
      activeOnly: true,
      asOf: AS_OF
    });
    assert.equal(active.length, 1);
    assert.equal(active[0].id, created.id);

    const released = await store.releaseHold(TENANT, created.id, ACTOR, "Investigation closed", AT);
    assert.equal(released.ok, true);
    assert.equal(released.hold.releasedAt, AT);
    assert.equal(released.hold.releaseReason, "Investigation closed");

    const second = await store.releaseHold(TENANT, created.id, ACTOR, "Again", AT);
    assert.equal(second.ok, false);
    assert.equal(second.reason, "already_released");

    const { rows } = await pool.query(
      `SELECT action, reason FROM audit_event ORDER BY recorded_at, id`
    );
    assert.deepEqual(
      rows.map((row) => row.action),
      ["retention.hold_created", "retention.hold_released"]
    );
  });

  it("refuses cross-tenant hold release and leaves the hold active", async () => {
    const created = await store.createHold(TENANT, hold(), ACTOR);
    const result = await store.releaseHold(OTHER_TENANT, created.id, ACTOR, "Wrong tenant", AT);
    assert.equal(result.ok, false);
    assert.equal(result.reason, "not_found");
    const active = await store.listHolds(TENANT, { activeOnly: true, asOf: AS_OF });
    assert.equal(active.length, 1);
    assert.equal(active[0].releasedAt, null);
  });

  it("reports no policy for an unconfigured tenant and never invents a cutoff", async () => {
    const status = await store.status(TENANT, AUDIT_RETENTION_CATEGORY, AS_OF);
    assert.equal(status.configured, false);
    assert.equal(status.enabled, false);
    assert.equal(status.policyVersion, null);
    assert.equal(status.archiveCutoff, null);
    assert.equal(status.dueCount, 0);
    assert.equal(status.eligibleCount, 0);
    assert.equal(status.activeHoldCount, 0);
  });

  it("reports unsupported categories without pretending to count them", async () => {
    await store.createPolicy(TENANT, policy({ dataCategory: "case_record" }), ACTOR, AT);
    const status = await store.status(TENANT, "case_record", AS_OF);
    assert.equal(status.configured, true);
    assert.equal(status.supported, false);
    assert.equal(status.archiveCutoff, null);
    assert.equal(status.dueCount, 0);
  });

  it("uses ingestion time, not producer event time, for eligibility", async () => {
    await store.createPolicy(TENANT, policy(), ACTOR, AT);
    await insertAudit(pool, "REQ-BACKDATED", {
      occurredAt: "2026-01-01T00:00:00.000Z",
      recordedAt: "2026-10-20T00:00:00.000Z"
    });
    await insertAudit(pool, "REQ-LATE-INGEST", {
      occurredAt: "2026-10-20T00:00:00.000Z",
      recordedAt: "2026-09-01T00:00:00.000Z"
    });

    const status = await store.status(TENANT, AUDIT_RETENTION_CATEGORY, AS_OF);
    assert.equal(status.archiveCutoff, "2026-10-01T00:00:00.000Z");
    assert.equal(status.dueCount, 1);
    assert.equal(status.heldCount, 0);
    assert.equal(status.eligibleCount, 1);
  });

  it("applies a time-scoped hold to ingestion time, not producer event time", async () => {
    await store.createPolicy(TENANT, policy(), ACTOR, AT);
    await insertAudit(pool, "REQ-1", {
      occurredAt: "2026-10-20T00:00:00.000Z",
      recordedAt: "2026-09-01T00:00:00.000Z"
    });
    await insertAudit(pool, "REQ-2", {
      occurredAt: "2026-09-02T00:00:00.000Z",
      recordedAt: "2026-09-02T00:00:00.000Z"
    });
    await store.createHold(
      TENANT,
      hold({
        scopeFrom: "2026-09-01T00:00:00.000Z",
        scopeTo: "2026-09-02T00:00:00.000Z"
      }),
      ACTOR
    );

    const status = await store.status(TENANT, AUDIT_RETENTION_CATEGORY, AS_OF);
    assert.equal(status.dueCount, 2);
    assert.equal(status.heldCount, 1);
    assert.equal(status.eligibleCount, 1);
  });

  it("counts due audit evidence at the archive cutoff and a category hold protects all of it", async () => {
    await store.createPolicy(TENANT, policy(), ACTOR, AT);
    await insertAudit(pool, "REQ-1", { occurredAt: "2026-09-01T00:00:00.000Z" });
    await insertAudit(pool, "REQ-2", { occurredAt: "2026-09-02T00:00:00.000Z" });
    await insertAudit(pool, "REQ-3", { occurredAt: "2026-10-15T00:00:00.000Z" });

    const beforeHold = await store.status(TENANT, AUDIT_RETENTION_CATEGORY, AS_OF);
    assert.equal(beforeHold.archiveCutoff, "2026-10-01T00:00:00.000Z");
    assert.equal(beforeHold.dueCount, 2);
    assert.equal(beforeHold.heldCount, 0);
    assert.equal(beforeHold.eligibleCount, 2);

    await store.createHold(TENANT, hold(), ACTOR);
    const held = await store.status(TENANT, AUDIT_RETENTION_CATEGORY, AS_OF);
    assert.equal(held.dueCount, 2);
    assert.equal(held.heldCount, 2);
    assert.equal(held.eligibleCount, 0);
  });

  it("matches a resource hold only to that resource and ignores a future hold", async () => {
    await store.createPolicy(TENANT, policy(), ACTOR, AT);
    await insertAudit(pool, "REQ-1", { occurredAt: "2026-09-01T00:00:00.000Z" });
    await insertAudit(pool, "REQ-2", { occurredAt: "2026-09-02T00:00:00.000Z" });
    await insertAudit(pool, "REQ-3", { occurredAt: "2026-09-03T00:00:00.000Z" });

    await store.createHold(
      TENANT,
      hold({ resourceType: "OPERATIONAL_REQUEST", resourceId: "REQ-1" }),
      ACTOR
    );
    const resource = await store.status(TENANT, AUDIT_RETENTION_CATEGORY, AS_OF);
    assert.equal(resource.dueCount, 3);
    assert.equal(resource.heldCount, 1);
    assert.equal(resource.eligibleCount, 2);

    await store.releaseHold(
      TENANT,
      (await store.listHolds(TENANT, { activeOnly: true, asOf: AS_OF }))[0].id,
      ACTOR,
      "Released",
      AT
    );
    await store.createHold(
      TENANT,
      hold({ effectiveFrom: "2026-12-01T00:00:00.000Z" }),
      ACTOR
    );
    const future = await store.status(TENANT, AUDIT_RETENTION_CATEGORY, AS_OF);
    assert.equal(future.activeHoldCount, 0);
    assert.equal(future.heldCount, 0);
    assert.equal(future.eligibleCount, 3);
  });

  it("isolates status by tenant and does not count another tenant's evidence or holds", async () => {
    await store.createPolicy(TENANT, policy(), ACTOR, AT);
    await store.createPolicy(OTHER_TENANT, policy(), ACTOR, AT);
    await insertAudit(pool, "REQ-OTHER", { occurredAt: "2026-09-01T00:00:00.000Z", tenant: OTHER_TENANT });
    await store.createHold(OTHER_TENANT, hold(), ACTOR);

    const status = await store.status(TENANT, AUDIT_RETENTION_CATEGORY, AS_OF);
    assert.equal(status.dueCount, 0);
    assert.equal(status.heldCount, 0);
    assert.equal(status.activeHoldCount, 0);
  });

  it("does not let the read-only status path write", async () => {
    await store.createPolicy(TENANT, policy(), ACTOR, AT);
    assert.equal(await auditCount(pool), 1);
    await readRetentionStatus(pool, TENANT, AUDIT_RETENTION_CATEGORY, AS_OF);
    assert.equal(await auditCount(pool), 1);
  });

  it("keeps policy version history append-only in the database", async () => {
    await store.createPolicy(TENANT, policy(), ACTOR, AT);
    await assert.rejects(
      pool.query(`UPDATE retention_policy_version SET archive_retention_days = 999`),
      /append-only/
    );
    await assert.rejects(pool.query(`DELETE FROM retention_policy_version`), /append-only/);
  });

  it("keeps hold scope immutable, deletes refused and release one-way", async () => {
    const created = await store.createHold(TENANT, hold(), ACTOR);

    await assert.rejects(
      pool.query(`UPDATE retention_hold SET reason = 'narrowed' WHERE id = $1`, [created.id]),
      /scope is immutable/
    );
    await assert.rejects(
      pool.query(`UPDATE retention_hold SET released_at = $2, released_by = $3 WHERE id = $1`, [
        created.id,
        new Date(AT),
        ACTOR.id
      ]),
      /released_at requires released_by and release_reason/
    );
    await assert.rejects(pool.query(`DELETE FROM retention_hold WHERE id = $1`, [created.id]), /append-only/);

    const released = await store.releaseHold(TENANT, created.id, ACTOR, "Closed", AT);
    assert.equal(released.ok, true);

    await assert.rejects(
      pool.query(`UPDATE retention_hold SET release_reason = 'rewritten' WHERE id = $1`, [created.id]),
      /released retention_hold is immutable/
    );
  });
});
