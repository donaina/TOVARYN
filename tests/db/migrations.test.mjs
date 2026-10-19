// Migration test: 0002 must be correct on a database that ALREADY HAS ROWS.
//
// This test exists because the first draft of 0002 was wrong in a way that
// `npm run db:verify` can never detect. db:verify rebuilds from an empty
// database, so the data-migration UPDATE runs over zero rows and the ordering
// bug (rewriting `status` into the new vocabulary while the OLD check constraint
// was still installed) stayed invisible. Applying 0001, seeding legacy rows, and
// only then applying 0002 reproduces the real upgrade path.
//
// Requires DATABASE_URL; run with `npm run test:db`.

import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";

import { applyMigrations, createScratchDatabase, dropScratchDatabase, hasDatabase } from "./harness.mjs";

const DB = "tovaryn_migration_test";
const TENANT = "11111111-1111-1111-1111-111111111111";
const MAKER = "22222222-2222-2222-2222-222222222222";
const LEGACY_EVENT = "cccccccc-0000-0000-0000-000000000001";

const LEGACY_ROWS = [
  ["aaaaaaaa-0000-0000-0000-000000000001", "PENDING", "PENDING_APPROVAL", "NOT_ATTEMPTED"],
  ["aaaaaaaa-0000-0000-0000-000000000002", "APPROVED", "APPROVED", "NOT_ATTEMPTED"],
  ["aaaaaaaa-0000-0000-0000-000000000003", "REJECTED", "REJECTED", "NOT_ATTEMPTED"],
  ["aaaaaaaa-0000-0000-0000-000000000004", "EXECUTING", "APPROVED", "PENDING"],
  ["aaaaaaaa-0000-0000-0000-000000000005", "SUCCEEDED", "APPROVED", "SUCCEEDED"],
  ["aaaaaaaa-0000-0000-0000-000000000006", "FAILED", "APPROVED", "FAILED"],
  ["aaaaaaaa-0000-0000-0000-000000000007", "UNKNOWN", "APPROVED", "UNKNOWN"]
];

describe("migrations applied to a database that already has data", { skip: !hasDatabase }, () => {
  let pool;

  before(async () => {
    pool = await createScratchDatabase(DB);

    // Only 0001: reproduce a database already running the old vocabulary.
    const applied = await applyMigrations(pool, (file) => file.startsWith("0001"));
    assert.deepEqual(applied, ["0001_init.sql"]);

    await pool.query(
      `INSERT INTO tenant (id, code, display_name) VALUES ($1, 'T1', 'Test Bank')`,
      [TENANT]
    );
    await pool.query(
      `INSERT INTO staff_user (id, tenant_id, external_subject, display_name)
       VALUES ($1, $2, 'user:maker', 'Maker')`,
      [MAKER, TENANT]
    );
    for (const [id, legacyStatus] of LEGACY_ROWS) {
      await pool.query(
        `INSERT INTO operational_request (id, tenant_id, request_type, status, created_by)
         VALUES ($1, $2, 'PHONE_CHANGE', $3, $4)`,
        [id, TENANT, legacyStatus, MAKER]
      );
    }
    await pool.query(
      `INSERT INTO operation (id, tenant_id, request_id, operation_type, status)
       VALUES ('33333333-3333-3333-3333-333333333333', $1, $2, 'PHONE_CHANGE', 'EXECUTING')`,
      [TENANT, LEGACY_ROWS[3][0]]
    );
    // Legacy idempotency rows: one that plainly completed, one that is unknowable.
    // 0004 has to add `operation` (required), `status` and `expires_at` to them.
    await pool.query(
      `INSERT INTO idempotency_record (id, tenant_id, scope, idempotency_key, request_fingerprint, request_id) VALUES
         ('bbbbbbbb-0000-0000-0000-000000000001', $1, 'web', 'key-completed-1', 'fp1', $2),
         ('bbbbbbbb-0000-0000-0000-000000000002', $1, 'web', 'key-unclear-1',   'fp2', NULL)`,
      [TENANT, LEGACY_ROWS[0][0]]
    );

    // A legacy outbox row: 0001 stored the dispatch machinery but only part of the
    // §5 envelope. 0005 has to add the missing required metadata to it.
    await pool.query(
      `INSERT INTO outbox_event (id, tenant_id, aggregate_type, aggregate_id, event_type, payload)
       VALUES ($1, $2, 'operational_request', $3, 'request.created', '{"request_id":"x"}')`,
      [LEGACY_EVENT, TENANT, LEGACY_ROWS[0][0]]
    );

    // Now upgrade the populated database with everything after 0001.
    const upgrade = await applyMigrations(pool, (file) => !file.startsWith("0001"));
    assert.deepEqual(upgrade, [
      "0002_request_status_alignment.sql",
      "0003_request_workflow_locking.sql",
      "0004_idempotency_scope.sql",
      "0005_outbox_envelope_and_inbox.sql",
      "0006_audit_event.sql"
    ]);
  });

  after(async () => {
    if (pool) await pool.end();
    await dropScratchDatabase(DB);
  });

  it("migrates every legacy request status into the contract vocabulary", async () => {
    const { rows } = await pool.query(
      `SELECT id, status, outcome_status FROM operational_request ORDER BY id`
    );
    const expected = LEGACY_ROWS.map(([id, , status, outcome]) => [id, status, outcome]);
    assert.deepEqual(
      rows.map((row) => [row.id, row.status, row.outcome_status]),
      expected
    );
  });

  it("splits the old conflated status into approval status plus execution outcome", async () => {
    const { rows } = await pool.query(`SELECT outcome_status FROM operational_request WHERE id = $1`, [
      "aaaaaaaa-0000-0000-0000-000000000002"
    ]);
    // A previously APPROVED row has still attempted nothing.
    assert.equal(rows[0].outcome_status, "NOT_ATTEMPTED");
  });

  it("adds the optimistic-lock version to pre-existing rows", async () => {
    const { rows } = await pool.query(`SELECT DISTINCT version FROM operational_request`);
    assert.deepEqual(rows.map((row) => row.version), [0]);
  });

  it("renames the operation EXECUTING status to RUNNING", async () => {
    const { rows } = await pool.query(`SELECT status FROM operation`);
    assert.deepEqual(rows.map((row) => row.status), ["RUNNING"]);
  });

  it("no longer accepts the retired request vocabulary", async () => {
    for (const retired of ["PENDING", "EXECUTING", "SUCCEEDED", "FAILED", "UNKNOWN"]) {
      await assert.rejects(
        pool.query(`UPDATE operational_request SET status = $1 WHERE id = $2`, [
          retired,
          "aaaaaaaa-0000-0000-0000-000000000001"
        ]),
        /operational_request_status_check/
      );
    }
  });

  it("no longer accepts the retired operation vocabulary", async () => {
    await assert.rejects(
      pool.query(`UPDATE operation SET status = 'EXECUTING'`),
      /operation_status_check/
    );
  });

  it("defaults a new request to PENDING_APPROVAL with no outcome attempted", async () => {
    await pool.query(
      `INSERT INTO operational_request (id, tenant_id, request_type, created_by)
       VALUES ('aaaaaaaa-0000-0000-0000-0000000000ff', $1, 'PHONE_CHANGE', $2)`,
      [TENANT, MAKER]
    );
    const { rows } = await pool.query(
      `SELECT status, outcome_status, version FROM operational_request WHERE id = 'aaaaaaaa-0000-0000-0000-0000000000ff'`
    );
    assert.deepEqual(rows[0], { status: "PENDING_APPROVAL", outcome_status: "NOT_ATTEMPTED", version: 0 });
  });

  it("enforces the outcome_status vocabulary independently of the workflow status", async () => {
    await assert.rejects(
      pool.query(`UPDATE operational_request SET outcome_status = 'APPROVED' WHERE id = $1`, [
        "aaaaaaaa-0000-0000-0000-000000000001"
      ]),
      /operational_request_outcome_status_check/
    );
  });

  // ── 0004: idempotency scope and lifecycle ──────────────────────────────────

  it("0004 gives pre-existing idempotency rows an operation without inventing one", async () => {
    const { rows } = await pool.query(
      `SELECT idempotency_key, operation FROM idempotency_record ORDER BY idempotency_key`
    );
    assert.deepEqual(rows, [
      { idempotency_key: "key-completed-1", operation: "unspecified" },
      { idempotency_key: "key-unclear-1", operation: "unspecified" }
    ]);
  });

  it("0004 infers COMPLETED only where a request reference already exists", async () => {
    const { rows } = await pool.query(
      `SELECT idempotency_key, status FROM idempotency_record ORDER BY idempotency_key`
    );
    assert.deepEqual(rows, [
      // It plainly completed, so guessing nothing is required.
      { idempotency_key: "key-completed-1", status: "COMPLETED" },
      // Unknowable, so it is left as in-progress rather than guessed at either way.
      { idempotency_key: "key-unclear-1", status: "IN_PROGRESS" }
    ]);
  });

  it("0004 widens the uniqueness boundary to tenant+scope+operation+key", async () => {
    const { rows } = await pool.query(
      `SELECT pg_get_constraintdef(oid) AS def FROM pg_constraint WHERE conname = 'idempotency_record_scope_key'`
    );
    assert.match(rows[0].def, /UNIQUE \(tenant_id, scope, operation, idempotency_key\)/);

    // The same key may now be reused for a different operation, which the old
    // three-part constraint would have rejected.
    await pool.query(
      `INSERT INTO idempotency_record (id, tenant_id, scope, operation, idempotency_key, request_fingerprint)
       VALUES ('bbbbbbbb-0000-0000-0000-000000000003', $1, 'web', 'withdraw_phone_change_request', 'key-completed-1', 'fp1')`,
      [TENANT]
    );
  });

  it("0004 refuses an idempotency status the code does not know", async () => {
    await assert.rejects(
      pool.query(
        `INSERT INTO idempotency_record (id, tenant_id, scope, operation, idempotency_key, request_fingerprint, status)
         VALUES ('bbbbbbbb-0000-0000-0000-000000000004', $1, 'web', 'op', 'key-bad-status', 'fp', 'DONE')`,
        [TENANT]
      ),
      /idempotency_record_status_check/
    );
  });

  it("0004 requires an operation on every new row", async () => {
    await assert.rejects(
      pool.query(
        `INSERT INTO idempotency_record (id, tenant_id, scope, idempotency_key, request_fingerprint)
         VALUES ('bbbbbbbb-0000-0000-0000-000000000005', $1, 'web', 'key-no-operation', 'fp')`,
        [TENANT]
      ),
      /operation/
    );
  });

  // ── 0005: the outbox envelope and the consumer inbox ────────────────────────

  it("0005 gives a pre-existing outbox row the envelope metadata it could not have had", async () => {
    const { rows } = await pool.query(
      `SELECT event_version, producer, occurred_at, created_at
         FROM outbox_event WHERE id = $1`,
      [LEGACY_EVENT]
    );

    // §17: a row that predates versioning is recorded as the initial version.
    assert.equal(rows[0].event_version, "1.0");
    // §5/§6: unknowable for a legacy row, and `unknown` cannot be mistaken for a
    // real producer name.
    assert.equal(rows[0].producer, "unknown");
    // §8 wants the moment the business fact occurred. For an outbox row written in
    // the same transaction as the state change (§22) `created_at` is the closest
    // available evidence, so the backfill uses it rather than the migration time.
    assert.equal(rows[0].occurred_at.getTime(), rows[0].created_at.getTime());
  });

  it("0005 leaves the new envelope columns required, so nothing can omit them again", async () => {
    await assert.rejects(
      pool.query(
        `INSERT INTO outbox_event (id, tenant_id, aggregate_type, aggregate_id, event_type, payload)
         VALUES ('cccccccc-0000-0000-0000-000000000002', $1, 'operational_request', $2, 'request.created', '{}')`,
        [TENANT, LEGACY_ROWS[0][0]]
      ),
      /event_version/
    );
  });

  it("0005 indexes only the live part of the outbox (§19, §20)", async () => {
    const { rows } = await pool.query(
      `SELECT indexname FROM pg_indexes
        WHERE tablename = 'outbox_event' AND indexdef LIKE '%WHERE%'
        ORDER BY indexname`
    );
    // `outbox_event_dispatch_idx` is 0001's; 0005 adds the claimed and failed
    // subsets, and deliberately does not duplicate the pending one.
    assert.deepEqual(rows.map((row) => row.indexname), [
      "outbox_event_dispatch_idx",
      "outbox_event_failed_idx",
      "outbox_event_lease_idx"
    ]);
  });

  it("0005 creates the consumer inbox with a per-consumer deduplication key (LDM §66)", async () => {
    await pool.query(
      `INSERT INTO processed_event (consumer, event_id, tenant_id) VALUES ('notifier', 'evt-1', $1)`,
      [TENANT]
    );

    await assert.rejects(
      pool.query(
        `INSERT INTO processed_event (consumer, event_id, tenant_id) VALUES ('notifier', 'evt-1', $1)`,
        [TENANT]
      ),
      /processed_event_pkey/
    );

    // §27: deduplication is per consumer, so a second consumer must still be able
    // to process the same event.
    await pool.query(
      `INSERT INTO processed_event (consumer, event_id, tenant_id) VALUES ('indexer', 'evt-1', $1)`,
      [TENANT]
    );
  });

  it("0006 installs the append-only audit guards (§38, §39)", async () => {
    const { rows } = await pool.query(
      `SELECT tgname FROM pg_trigger
        WHERE tgrelid = 'audit_event'::regclass AND NOT tgisinternal
        ORDER BY tgname`
    );
    assert.deepEqual(rows.map((row) => row.tgname), [
      "audit_event_no_delete",
      "audit_event_no_truncate",
      "audit_event_no_update"
    ]);

    // The guard is a database rule, not a convention: history cannot be removed
    // through the ordinary write path.
    await assert.rejects(pool.query("TRUNCATE audit_event"), /audit_event is append-only/);
  });

  it("0006 pins occurred_at to the precision a keyset cursor can round-trip", async () => {
    const { rows } = await pool.query(
      `SELECT datetime_precision FROM information_schema.columns
        WHERE table_name = 'audit_event' AND column_name = 'occurred_at'`
    );
    // The cursor carries an ISO string from a JavaScript Date (millisecond
    // precision). Microseconds would let it round down and skip events.
    assert.equal(Number(rows[0].datetime_precision), 3);
  });
});
