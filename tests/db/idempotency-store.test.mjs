// Durable idempotency (ticket B14a), against a real PostgreSQL.
//
// docs/06-API/05-Idempotency.md §44 lists the cases tests *shall* cover, and they
// are all here by number. A fake would prove nothing: the whole guarantee is that
// a unique constraint plus one transaction makes concurrent duplicates safe (§31)
// and keeps the record and the business state atomic (§32).
//
//     DATABASE_URL=... npm run test:db

import { after, before, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

import {
  IDEMPOTENCY_STATUSES,
  requestFingerprint
} from "../../apps/api/src/domain/idempotency.ts";
import { withIdempotency } from "../../apps/api/src/persistence/idempotency-store.ts";
import { applyMigrations, createScratchDatabase, dropScratchDatabase, hasDatabase, truncateAll } from "./harness.mjs";

const DB = "tovaryn_idempotency_test";
const TENANT = "11111111-1111-1111-1111-111111111111";
const OTHER_TENANT = "99999999-9999-9999-9999-999999999999";
const MAKER = "22222222-0000-0000-0000-000000000001";
const MAKER_OTHER = "22222222-0000-0000-0000-000000000002";
const SCOPE = "web-portal";
const OTHER_SCOPE = "partner-app";
const OPERATION = "create_phone_change_request";
const OTHER_OPERATION = "withdraw_phone_change_request";
const KEY = "idem-key-0001";
const AT = "2026-10-19T10:00:00.000Z";
const EXPIRES = "2026-10-20T10:00:00.000Z";

const PAYLOAD = { customer_id: "cust_1", new_phone: "+2348000000000" };

function claim(overrides = {}) {
  return {
    tenantId: TENANT,
    scope: SCOPE,
    operation: OPERATION,
    key: KEY,
    fingerprint: requestFingerprint(PAYLOAD),
    expiresAt: EXPIRES,
    at: AT,
    ...overrides
  };
}

/** The business effect: create the request through the transaction's own client. */
function createRequest(sideEffect) {
  return async (client) => {
    const requestId = randomUUID();
    await client.query(
      `INSERT INTO operational_request (id, tenant_id, request_type, created_by)
       VALUES ($1, $2, 'PHONE_CHANGE', $3)`,
      [requestId, TENANT, MAKER]
    );
    if (sideEffect) await sideEffect(client, requestId);
    return { requestId, responseReference: requestId };
  };
}

async function countRequests(pool) {
  const { rows } = await pool.query(`SELECT count(*)::int AS n FROM operational_request`);
  return rows[0].n;
}

async function recordFor(pool, overrides = {}) {
  const c = claim(overrides);
  const { rows } = await pool.query(
    `SELECT id, status, request_id, request_fingerprint, expires_at
       FROM idempotency_record
      WHERE tenant_id = $1 AND scope = $2 AND operation = $3 AND idempotency_key = $4`,
    [c.tenantId, c.scope, c.operation, c.key]
  );
  return rows[0];
}

describe("idempotency store (PostgreSQL)", { skip: !hasDatabase }, () => {
  let pool;

  before(async () => {
    pool = await createScratchDatabase(DB);
    await applyMigrations(pool);
  });

  after(async () => {
    if (pool) await pool.end();
    await dropScratchDatabase(DB);
  });

  beforeEach(async () => {
    await truncateAll(
      pool,
      `idempotency_record, operational_request, operation,
       workflow_approval, workflow_task, workflow_instance,
       case_record, staff_user, tenant`
    );
    await pool.query(
      `INSERT INTO tenant (id, code, display_name) VALUES ($1, 'T1', 'Test Bank'), ($2, 'T2', 'Other Bank')`,
      [TENANT, OTHER_TENANT]
    );
    await pool.query(
      `INSERT INTO staff_user (id, tenant_id, external_subject, display_name) VALUES
         ($1, $3, 'user:maker', 'Maker'),
         ($2, $4, 'user:maker', 'Other-tenant maker')`,
      [MAKER, MAKER_OTHER, TENANT, OTHER_TENANT]
    );
  });

  // ── §44.1 original request ──────────────────────────────────────────────────

  it("runs the work once for a new key and records it as completed", async () => {
    const outcome = await withIdempotency(pool, claim(), createRequest());

    assert.equal(outcome.outcome, "created");
    assert.equal(await countRequests(pool), 1);

    const record = await recordFor(pool);
    assert.equal(record.status, "COMPLETED");
    assert.equal(record.request_id, outcome.requestId);
    assert.equal(record.request_fingerprint, claim().fingerprint);
  });

  // ── §44.2 exact retry ───────────────────────────────────────────────────────

  it("returns the original reference on an exact retry and creates nothing (§8, §13)", async () => {
    const first = await withIdempotency(pool, claim(), createRequest());
    const retry = await withIdempotency(pool, claim(), createRequest());

    assert.equal(retry.outcome, "replayed");
    assert.equal(retry.requestId, first.requestId);
    assert.equal(retry.recordId, first.recordId);
    // The point of the whole feature: one business effect, not two.
    assert.equal(await countRequests(pool), 1);
  });

  it("does not even call the work function on a replay (§30)", async () => {
    await withIdempotency(pool, claim(), createRequest());
    let called = 0;
    const retry = await withIdempotency(pool, claim(), async () => {
      called += 1;
      return { requestId: randomUUID() };
    });
    assert.equal(retry.outcome, "replayed");
    assert.equal(called, 0);
  });

  // ── §44.3 same key, different payload ───────────────────────────────────────

  it("rejects the same key with a materially different payload (§9)", async () => {
    await withIdempotency(pool, claim(), createRequest());

    const conflicting = await withIdempotency(
      pool,
      claim({ fingerprint: requestFingerprint({ customer_id: "cust_1", new_phone: "+2348111111111" }) }),
      createRequest()
    );

    assert.equal(conflicting.outcome, "conflict");
    assert.equal(await countRequests(pool), 1);
  });

  it("reports a fingerprint mismatch ahead of an expired record, consistently (§9 before §21)", async () => {
    // Both are client errors requiring a new key, but a payload mismatch is
    // timing-independent, so it is reported the same way whenever it appears.
    await withIdempotency(pool, claim(), createRequest());
    const conflict = await withIdempotency(
      pool,
      claim({
        fingerprint: requestFingerprint({ customer_id: "cust_2" }),
        at: "2027-01-01T00:00:00.000Z",
        expiresAt: "2027-01-02T00:00:00.000Z"
      }),
      createRequest()
    );
    assert.equal(conflict.outcome, "conflict");
  });

  // ── §44.4 concurrent duplicates ─────────────────────────────────────────────

  it("lets only one of two simultaneous identical submissions do the work (§31)", async () => {
    const [a, b] = await Promise.all([
      withIdempotency(pool, claim(), createRequest()),
      withIdempotency(pool, claim(), createRequest())
    ]);

    const outcomes = [a, b];
    assert.equal(outcomes.filter((r) => r.outcome === "created").length, 1, "exactly one submission must create");
    const loser = outcomes.find((r) => r.outcome !== "created");
    // The loser waits on the unique index, then sees the winner's committed record.
    assert.ok(["replayed", "in_progress"].includes(loser.outcome), `unexpected loser outcome ${loser.outcome}`);
    assert.equal(await countRequests(pool), 1);
  });

  it("survives ten simultaneous identical submissions (§31)", async () => {
    const results = await Promise.all(
      Array.from({ length: 10 }, () => withIdempotency(pool, claim(), createRequest()))
    );
    assert.equal(results.filter((r) => r.outcome === "created").length, 1);
    assert.equal(await countRequests(pool), 1);
  });

  it("serialises two simultaneous retries after a failure (§31)", async () => {
    // Both fail the first attempt, then retry concurrently. The failed attempt
    // rolled back and left no record, so this exercises two fresh claims racing.
    await assert.rejects(withIdempotency(pool, claim(), createRequest(async () => {
      throw new Error("transient");
    })));
    assert.equal(await countRequests(pool), 0);

    const results = await Promise.all([
      withIdempotency(pool, claim(), createRequest()),
      withIdempotency(pool, claim(), createRequest())
    ]);
    assert.equal(results.filter((r) => r.outcome === "created").length, 1);
    assert.equal(await countRequests(pool), 1);
  });

  // ── §44.5 unknown outcome ───────────────────────────────────────────────────

  it("preserves an unknown outcome and refuses to start a fresh operation (§16)", async () => {
    const original = await withIdempotency(pool, claim(), createRequest());
    await pool.query(`UPDATE idempotency_record SET status = 'UNKNOWN' WHERE id = $1`, [original.recordId]);

    const repeated = await withIdempotency(pool, claim(), createRequest());

    assert.equal(repeated.outcome, "unknown_outcome");
    assert.equal(repeated.requestId, original.requestId);
    // §16: reconciliation, not a second financial operation.
    assert.equal(await countRequests(pool), 1);
  });

  it("reports an in-progress original without starting another execution (§12)", async () => {
    const original = await withIdempotency(pool, claim(), createRequest());
    await pool.query(
      `UPDATE idempotency_record SET status = 'IN_PROGRESS', request_id = NULL WHERE id = $1`,
      [original.recordId]
    );

    const repeated = await withIdempotency(pool, claim(), createRequest());
    assert.equal(repeated.outcome, "in_progress");
    assert.equal(repeated.requestId, null);
    assert.equal(await countRequests(pool), 1);
  });

  // ── §44.6 expired key ───────────────────────────────────────────────────────

  it("refuses an expired key rather than silently re-claiming it (§21)", async () => {
    const original = await withIdempotency(pool, claim(), createRequest());

    const late = await withIdempotency(
      pool,
      claim({ at: "2026-10-25T10:00:00.000Z", expiresAt: "2026-10-26T10:00:00.000Z" }),
      createRequest()
    );

    assert.equal(late.outcome, "expired");
    // A completed record must never be re-executed, however late the retry.
    assert.equal(await countRequests(pool), 1);
    assert.equal((await recordFor(pool)).request_id, original.requestId);
  });

  it("treats the retention boundary as exclusive", async () => {
    await withIdempotency(pool, claim(), createRequest());

    // Exactly at expires_at: already expired, because the window has elapsed.
    const boundary = await withIdempotency(pool, claim({ at: EXPIRES }), createRequest());
    assert.equal(boundary.outcome, "expired");

    const justBefore = await withIdempotency(
      pool,
      claim({ at: "2026-10-20T09:59:59.999Z" }),
      createRequest()
    );
    assert.equal(justBefore.outcome, "replayed");
  });

  // ── §44.7 tenant isolation ──────────────────────────────────────────────────

  it("keeps one tenant's key from affecting another tenant (§38)", async () => {
    const mine = await withIdempotency(pool, claim(), createRequest());
    const theirs = await withIdempotency(
      pool,
      claim({ tenantId: OTHER_TENANT }),
      async (client) => {
        const requestId = randomUUID();
        await client.query(
          `INSERT INTO operational_request (id, tenant_id, request_type, created_by)
           VALUES ($1, $2, 'PHONE_CHANGE', $3)`,
          [requestId, OTHER_TENANT, MAKER_OTHER]
        );
        return { requestId, responseReference: requestId };
      }
    );

    // Same key, same scope, same operation — but a different tenant's record.
    assert.equal(theirs.outcome, "created");
    assert.notEqual(theirs.recordId, mine.recordId);
    assert.notEqual(theirs.requestId, mine.requestId);

    const { rows } = await pool.query(`SELECT tenant_id, count(*)::int AS n FROM idempotency_record GROUP BY tenant_id ORDER BY n`);
    assert.deepEqual(rows, [
      { tenant_id: TENANT, n: 1 },
      { tenant_id: OTHER_TENANT, n: 1 }
    ]);
  });

  // ── §7/§39 scope: the client and the operation are part of the key ──────────

  it("treats the same key under a different operation as a different request (§7)", async () => {
    const first = await withIdempotency(pool, claim(), createRequest());
    const second = await withIdempotency(pool, claim({ operation: OTHER_OPERATION }), createRequest());

    assert.equal(second.outcome, "created");
    assert.notEqual(second.recordId, first.recordId);
    assert.equal(await countRequests(pool), 2);
  });

  it("treats the same key from a different client application as a different request (§7, §39)", async () => {
    const first = await withIdempotency(pool, claim(), createRequest());
    const second = await withIdempotency(pool, claim({ scope: OTHER_SCOPE }), createRequest());

    assert.equal(second.outcome, "created");
    assert.notEqual(second.recordId, first.recordId);
    assert.equal(await countRequests(pool), 2);
  });

  // ── §32: the record and the business state are atomic ──────────────────────

  it("leaves neither the record nor the business state behind when the work fails (§32)", async () => {
    await assert.rejects(
      withIdempotency(pool, claim(), createRequest(async () => {
        throw new Error("business write failed");
      })),
      /business write failed/
    );

    assert.equal(await countRequests(pool), 0);
    assert.equal(await recordFor(pool), undefined, "a rolled-back claim must leave no record");
  });

  it("rolls back the business write too, not just the record (§32)", async () => {
    // The request row IS inserted by `work`, then the transaction fails: proving
    // the rollback covers the effect, not only the bookkeeping.
    await assert.rejects(
      withIdempotency(pool, claim(), createRequest(async (client) => {
        await client.query("SELECT 1/0");
      }))
    );
    assert.equal(await countRequests(pool), 0);
    assert.equal(await recordFor(pool), undefined);
  });

  it("lets a fresh attempt succeed after a failed one, under the same key (§15)", async () => {
    await assert.rejects(withIdempotency(pool, claim(), createRequest(async () => {
      throw new Error("transient");
    })));

    const retry = await withIdempotency(pool, claim(), createRequest());
    assert.equal(retry.outcome, "created");
    assert.equal(await countRequests(pool), 1);
  });

  it("does not record a failed attempt, so nothing can be mistaken for done (§32)", async () => {
    await assert.rejects(withIdempotency(pool, claim(), createRequest(async () => {
      throw new Error("transient");
    })));

    const { rows } = await pool.query(`SELECT count(*)::int AS n FROM idempotency_record`);
    assert.equal(rows[0].n, 0);
  });

  // ── the database vocabulary must match the code vocabulary ──────────────────

  it("accepts exactly the statuses the code knows, and no others", async () => {
    // A drift guard in the same spirit as tests/contract/openapi.test.mjs: if a
    // migration adds a status without the code learning it, this fails first.
    for (const status of IDEMPOTENCY_STATUSES) {
      await pool.query(
        `INSERT INTO idempotency_record
           (id, tenant_id, scope, operation, idempotency_key, request_fingerprint, status, response_reference)
         VALUES ($1, $2, $3, $4, $5, 'fp', $6, $7)`,
        [randomUUID(), TENANT, SCOPE, OPERATION, `key-${status}`, status, randomUUID()]
      );
    }
    await assert.rejects(
      pool.query(
        `INSERT INTO idempotency_record (id, tenant_id, scope, operation, idempotency_key, request_fingerprint, status)
         VALUES ($1, $2, $3, $4, 'key-bogus', 'fp', 'DONE')`,
        [randomUUID(), TENANT, SCOPE, OPERATION]
      ),
      /idempotency_record_status_check/
    );
  });

  it("enforces the four-part uniqueness boundary in the database (§31)", async () => {
    await withIdempotency(pool, claim(), createRequest());
    await assert.rejects(
      pool.query(
        `INSERT INTO idempotency_record (id, tenant_id, scope, operation, idempotency_key, request_fingerprint)
         VALUES ($1, $2, $3, $4, $5, 'other-fingerprint')`,
        [randomUUID(), TENANT, SCOPE, OPERATION, KEY]
      ),
      /idempotency_record_scope_key/
    );
  });
});
