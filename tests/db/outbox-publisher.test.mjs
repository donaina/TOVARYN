// Transactional outbox publisher and consumer inbox (ticket B14b), against a
// real PostgreSQL.
//
// Grounded in docs/05-Engineering/06-Event_Engineering_Standards.md and
// docs/04-Architecture/07-Event_Architecture.md. A fake would prove nothing here:
// every guarantee under test is a database guarantee. The lease is a row lock and
// a timestamp, `SKIP LOCKED` is what makes several workers safe, the atomicity of
// §22 is a transaction, and deduplication is a primary key. None of those exist
// in a stub.
//
//     DATABASE_URL=... npm run test:db

import { after, before, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

import { buildEventEnvelope, OUTBOX_STATUSES, exponentialBackoff } from "../../apps/api/src/domain/outbox.ts";
import { enqueueEvent, OutboxEventInputError, toOutboxEventRecord } from "../../apps/api/src/persistence/outbox-store.ts";
import {
  claimOutboxEvents,
  dispatchOutboxBatch,
  markFailed,
  markPublished
} from "../../apps/api/src/persistence/outbox-publisher.ts";
import { withConsumerInbox } from "../../apps/api/src/persistence/consumer-inbox.ts";
import { applyMigrations, createScratchDatabase, dropScratchDatabase, hasDatabase } from "./harness.mjs";

const DB = "tovaryn_outbox_test";
const TENANT = "11111111-1111-1111-1111-111111111111";
const OTHER_TENANT = "99999999-9999-9999-9999-999999999999";
const MAKER = "22222222-0000-0000-0000-000000000001";
const AGGREGATE = "33333333-0000-0000-0000-000000000001";

const AT = "2026-10-19T10:00:00.000Z";
const atPlus = (ms) => new Date(Date.parse(AT) + ms).toISOString();

function options(overrides = {}) {
  return {
    workerId: "worker-a",
    leaseMs: 30_000,
    maxAttempts: 3,
    retryDelayMs: exponentialBackoff({ baseMs: 1000, factor: 2, maxMs: 60_000 }),
    ...overrides
  };
}

function eventInput(overrides = {}) {
  return {
    tenantId: TENANT,
    aggregateType: "operational_request",
    aggregateId: AGGREGATE,
    eventType: "workflow.instance.approved",
    eventVersion: "1.0",
    producer: "workflow-service",
    occurredAt: AT,
    correlationId: "corr-1",
    payload: { request_id: AGGREGATE },
    ...overrides
  };
}

const delivered = () => ({ delivered: true });
const retryable = (error) => ({ delivered: false, retryable: true, error });
const permanent = (error) => ({ delivered: false, retryable: false, error });

/** Record an event the way a producer must: inside a transaction of its own. */
async function enqueue(pool, overrides = {}) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const id = await enqueueEvent(client, eventInput(overrides));
    // `available_at` defaults to the server's `now()`, but every assertion here is
    // against the fixed clock above. Pinning it keeps the tests deterministic
    // instead of quietly depending on the wall clock being before 10:00Z.
    await client.query(`UPDATE outbox_event SET available_at = $1 WHERE id = $2`, [new Date(AT), id]);
    await client.query("COMMIT");
    return id;
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

async function rowFor(pool, id) {
  const { rows } = await pool.query(`SELECT * FROM outbox_event WHERE id = $1`, [id]);
  return rows[0];
}

const TABLES = ["outbox_event", "processed_event", "operational_request"];
async function countOf(pool, table) {
  if (!TABLES.includes(table)) throw new Error(`unexpected table ${table}`);
  const { rows } = await pool.query(`SELECT count(*)::int AS n FROM ${table}`);
  return rows[0].n;
}

function message(eventId, consumer = "notification-service") {
  return { consumer, eventId, tenantId: TENANT };
}

describe("outbox publisher and consumer inbox (PostgreSQL)", { skip: !hasDatabase }, () => {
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
    await pool.query(
      `TRUNCATE outbox_event, processed_event, operational_request, operation,
                workflow_approval, workflow_task, workflow_instance, case_record,
                staff_user, tenant CASCADE`
    );
    await pool.query(
      `INSERT INTO tenant (id, code, display_name) VALUES ($1, 'T1', 'Test Bank'), ($2, 'T2', 'Other Bank')`,
      [TENANT, OTHER_TENANT]
    );
    await pool.query(
      `INSERT INTO staff_user (id, tenant_id, external_subject, display_name)
       VALUES ($1, $2, 'user:maker', 'Maker')`,
      [MAKER, TENANT]
    );
  });

  // ── §22 the outbox is written in the producer's transaction ──────────────────

  it("writes nothing when the producing transaction rolls back (§22)", async () => {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      await client.query(
        `INSERT INTO operational_request (id, tenant_id, request_type, created_by)
         VALUES ($1, $2, 'PHONE_CHANGE', $3)`,
        [AGGREGATE, TENANT, MAKER]
      );
      await enqueueEvent(client, eventInput());
      await client.query("ROLLBACK");
    } finally {
      client.release();
    }

    // This is the failure §21 exists to prevent: state saved, event lost.
    assert.equal(await countOf(pool, "operational_request"), 0);
    assert.equal(await countOf(pool, "outbox_event"), 0);
  });

  it("writes the state change and the event together when the transaction commits (§22)", async () => {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      await client.query(
        `INSERT INTO operational_request (id, tenant_id, request_type, created_by)
         VALUES ($1, $2, 'PHONE_CHANGE', $3)`,
        [AGGREGATE, TENANT, MAKER]
      );
      await enqueueEvent(client, eventInput());
      await client.query("COMMIT");
    } finally {
      client.release();
    }

    assert.equal(await countOf(pool, "operational_request"), 1);
    assert.equal(await countOf(pool, "outbox_event"), 1);
  });

  it("refuses an event the publisher could never dispatch, and writes nothing", async () => {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      await assert.rejects(
        enqueueEvent(client, eventInput({ eventType: "not-a-valid-name" })),
        OutboxEventInputError
      );
      // Validation happens before the statement, so the transaction is still usable.
      await client.query("ROLLBACK");
    } finally {
      client.release();
    }
    assert.equal(await countOf(pool, "outbox_event"), 0);
  });

  it("mints a distinct event id for every recorded fact (§6)", async () => {
    const first = await enqueue(pool);
    const second = await enqueue(pool);
    assert.notEqual(first, second);
  });

  it("stores a top-level array payload as jsonb, not as a Postgres array literal", async () => {
    // node-postgres would render a bare array as `{1,two}`, which a jsonb column
    // rejects. The store serialises explicitly; without it this event fails for a
    // reason that has nothing to do with events.
    const id = await enqueue(pool, { payload: [1, "two", { three: 3 }] });
    assert.deepEqual((await rowFor(pool, id)).payload, [1, "two", { three: 3 }]);
  });

  it("round-trips the §5 envelope through storage", async () => {
    const id = await enqueue(pool);
    const envelope = buildEventEnvelope(toOutboxEventRecord(await rowFor(pool, id)));
    assert.deepEqual(envelope, {
      event_id: id,
      event_type: "workflow.instance.approved",
      event_version: "1.0",
      occurred_at: AT,
      producer: "workflow-service",
      correlation_id: "corr-1",
      causation_id: null,
      tenant_id: TENANT,
      aggregate_type: "operational_request",
      aggregate_id: AGGREGATE,
      data: { request_id: AGGREGATE }
    });
  });

  // ── claiming ────────────────────────────────────────────────────────────────

  it("claims a due event for one worker, and only once", async () => {
    const id = await enqueue(pool);

    const first = await claimOutboxEvents(pool, options(), AT, 10);
    assert.equal(first.recovered, 0);
    assert.deepEqual(first.events.map((event) => event.id), [id]);

    const row = await rowFor(pool, id);
    assert.equal(row.status, "CLAIMED");
    assert.equal(row.claimed_by, "worker-a");
    assert.equal(row.claimed_at.toISOString(), AT);

    // A claim is exclusive: a second pass by the same worker gets nothing.
    assert.equal((await claimOutboxEvents(pool, options(), AT, 10)).events.length, 0);
  });

  it("claims the events that have been waiting longest, so a backlog cannot starve", async () => {
    const latest = await enqueue(pool);
    const middle = await enqueue(pool);
    const earliest = await enqueue(pool);
    for (const [id, offset] of [
      [latest, 2000],
      [middle, 1000],
      [earliest, 0]
    ]) {
      await pool.query(`UPDATE outbox_event SET available_at = $1 WHERE id = $2`, [
        new Date(Date.parse(AT) + offset),
        id
      ]);
    }

    // The batch limit is smaller than the backlog, so the ORDER BY decides *which*
    // events a worker takes. It does not promise the order they come back in: an
    // UPDATE's RETURNING has no defined order, and the publisher dispatches a batch
    // as a set anyway. So this asserts the selection, which is the guarantee.
    const batch = await claimOutboxEvents(pool, options(), atPlus(2000), 2);
    assert.deepEqual(
      batch.events.map((event) => event.id).sort(),
      [earliest, middle].sort()
    );

    // The one left behind is the event that became available most recently.
    const { rows } = await pool.query(`SELECT id FROM outbox_event WHERE status = 'PENDING'`);
    assert.deepEqual(rows.map((row) => row.id), [latest]);
  });

  it("claims no more than the batch limit", async () => {
    await Promise.all([enqueue(pool), enqueue(pool), enqueue(pool)]);
    const batch = await claimOutboxEvents(pool, options(), AT, 2);
    assert.equal(batch.events.length, 2);
    assert.equal(await countOf(pool, "outbox_event"), 3);
    const { rows } = await pool.query(
      `SELECT count(*)::int AS n FROM outbox_event WHERE status = 'PENDING'`
    );
    assert.equal(rows[0].n, 1);
  });

  it("does not claim an event whose backoff has not elapsed (§31)", async () => {
    const id = await enqueue(pool);
    await claimOutboxEvents(pool, options(), AT, 10);
    await markFailed(pool, {
      id,
      workerId: "worker-a",
      at: AT,
      error: "broker unavailable",
      retryable: true,
      maxAttempts: 3,
      nextAvailableAt: atPlus(5000)
    });

    assert.equal((await claimOutboxEvents(pool, options(), atPlus(4999), 10)).events.length, 0);
    // The boundary is inclusive: at `available_at` the event is due.
    assert.equal((await claimOutboxEvents(pool, options(), atPlus(5000), 10)).events.length, 1);
  });

  it("lets two workers take disjoint sets of events", async () => {
    const expected = await Promise.all(Array.from({ length: 6 }, () => enqueue(pool)));

    const [a, b] = await Promise.all([
      claimOutboxEvents(pool, options({ workerId: "worker-a" }), AT, 6),
      claimOutboxEvents(pool, options({ workerId: "worker-b" }), AT, 6)
    ]);

    const aIds = a.events.map((event) => event.id);
    const bIds = b.events.map((event) => event.id);
    assert.equal(aIds.length + bIds.length, expected.length);
    assert.deepEqual(aIds.filter((id) => bIds.includes(id)), [], "no event may be claimed twice");
  });

  it("skips an event another transaction is holding, instead of blocking (§28)", async () => {
    const held = await enqueue(pool);
    const free = await enqueue(pool);

    const hoarder = await pool.connect();
    try {
      await hoarder.query("BEGIN");
      await hoarder.query(`SELECT * FROM outbox_event WHERE id = $1 FOR UPDATE`, [held]);

      // Without SKIP LOCKED this call would wait for the hoarder's transaction, and
      // one stuck event would halt every worker. §28 forbids exactly that.
      const batch = await claimOutboxEvents(pool, options(), AT, 10);
      assert.deepEqual(batch.events.map((event) => event.id), [free]);
    } finally {
      await hoarder.query("ROLLBACK");
      hoarder.release();
    }
  });

  // ── the lease is the crash recovery ─────────────────────────────────────────

  it("recovers an event whose worker died before recording an outcome", async () => {
    const id = await enqueue(pool);
    await claimOutboxEvents(pool, options({ workerId: "worker-a" }), AT, 10);
    // worker-a dies here: the row stays CLAIMED with claimed_at = AT.

    const withinLease = await claimOutboxEvents(pool, options({ workerId: "worker-b" }), atPlus(30_000), 10);
    assert.equal(
      withinLease.events.length,
      0,
      "a lease that has not lapsed must not be taken from a worker that may still be publishing"
    );

    const afterLease = await claimOutboxEvents(pool, options({ workerId: "worker-b" }), atPlus(30_001), 10);
    assert.equal(afterLease.recovered, 1);
    assert.deepEqual(afterLease.events.map((event) => event.id), [id]);

    const row = await rowFor(pool, id);
    assert.equal(row.status, "CLAIMED");
    assert.equal(row.claimed_by, "worker-b");
    // The abandoned attempt is counted: a crash is evidence about the event, and
    // §32's bound has to apply to it or a poison event retries for ever.
    assert.equal(row.attempt_count, 1);
    assert.match(row.last_error, /lease expired/);
  });

  it("sends an event that keeps killing its worker to the failure store, not round again (§28, §32)", async () => {
    const id = await enqueue(pool);
    const opts = options({ maxAttempts: 2, leaseMs: 1000 });

    await claimOutboxEvents(pool, opts, AT, 10); // attempt 1 begins; the worker dies
    const recovered = await claimOutboxEvents(pool, opts, atPlus(1001), 10); // attempt 2 begins; dies again
    assert.equal(recovered.recovered, 1);
    assert.equal(recovered.events.length, 1);

    const exhausted = await claimOutboxEvents(pool, opts, atPlus(2002), 10);
    assert.equal(exhausted.events.length, 0, "the event must not be claimed a third time");

    const row = await rowFor(pool, id);
    assert.equal(row.status, "FAILED");
    assert.equal(row.attempt_count, 2);
    assert.ok(row.first_failed_at instanceof Date);
    assert.ok(row.last_failed_at instanceof Date);
  });

  // ── outcomes ────────────────────────────────────────────────────────────────

  it("records a delivered event and never offers it again (§28)", async () => {
    const id = await enqueue(pool);
    await claimOutboxEvents(pool, options(), AT, 10);

    assert.equal(await markPublished(pool, { id, workerId: "worker-a", at: atPlus(100) }), true);

    const row = await rowFor(pool, id);
    assert.equal(row.status, "PUBLISHED");
    assert.equal(row.published_at.toISOString(), atPlus(100));
    assert.equal(row.claimed_by, null);
    assert.equal(row.claimed_at, null);
    assert.equal(row.attempt_count, 1);

    // Far in the future, once any lease has long lapsed.
    assert.equal((await claimOutboxEvents(pool, options(), atPlus(86_400_000), 10)).events.length, 0);
  });

  it("refuses to record an outcome for a claim another worker has taken over", async () => {
    const id = await enqueue(pool);

    await claimOutboxEvents(pool, options({ workerId: "worker-a", leaseMs: 1000 }), AT, 10);
    await claimOutboxEvents(pool, options({ workerId: "worker-b", leaseMs: 1000 }), atPlus(1001), 10);

    assert.equal(await markPublished(pool, { id, workerId: "worker-a", at: AT }), false);

    const row = await rowFor(pool, id);
    assert.equal(row.status, "CLAIMED");
    assert.equal(row.claimed_by, "worker-b");
  });

  it("does not retry a permanent failure, however many attempts remain (§30)", async () => {
    const id = await enqueue(pool);
    const opts = options({ maxAttempts: 10 });

    const summary = await dispatchOutboxBatch(
      pool,
      opts,
      async () => permanent("payload failed schema validation"),
      AT,
      10
    );

    assert.equal(summary.failed, 1);
    assert.equal(summary.retried, 0);

    const row = await rowFor(pool, id);
    assert.equal(row.status, "FAILED");
    assert.equal(row.attempt_count, 1);
    assert.equal(row.last_error, "payload failed schema validation");

    // Nine attempts remain and none of them will be used.
    assert.equal((await claimOutboxEvents(pool, opts, atPlus(86_400_000), 10)).events.length, 0);
  });

  it("stops at maxAttempts and moves the event to the failure store (§29, §32)", async () => {
    const id = await enqueue(pool);
    const opts = options({ maxAttempts: 3, retryDelayMs: () => 1000 });

    const totals = { delivered: 0, retried: 0, failed: 0 };
    for (let attempt = 1; attempt <= 3; attempt++) {
      const summary = await dispatchOutboxBatch(
        pool,
        opts,
        async () => retryable(`attempt ${attempt} failed`),
        atPlus((attempt - 1) * 1000),
        10
      );
      totals.delivered += summary.delivered;
      totals.retried += summary.retried;
      totals.failed += summary.failed;
    }

    assert.deepEqual(totals, { delivered: 0, retried: 2, failed: 1 });

    const row = await rowFor(pool, id);
    assert.equal(row.status, "FAILED");
    assert.equal(row.attempt_count, 3);
    assert.equal(row.last_error, "attempt 3 failed");
  });

  it("retains the first failure, the latest failure and the latest error (§33)", async () => {
    const id = await enqueue(pool);
    const opts = options({ maxAttempts: 5, retryDelayMs: () => 1000 });

    await dispatchOutboxBatch(pool, opts, async () => retryable("connection reset"), AT, 10);
    await dispatchOutboxBatch(pool, opts, async () => retryable("timeout after 5s"), atPlus(1000), 10);

    const row = await rowFor(pool, id);
    assert.equal(row.first_failed_at.toISOString(), AT);
    assert.equal(row.last_failed_at.toISOString(), atPlus(1000));
    assert.equal(row.last_error, "timeout after 5s");
    assert.equal(row.attempt_count, 2);
  });

  it("treats a dispatcher that throws as a failed attempt, not a lost event", async () => {
    const id = await enqueue(pool);

    const summary = await dispatchOutboxBatch(
      pool,
      options(),
      async () => {
        throw new Error("broker client exploded");
      },
      AT,
      10
    );

    assert.deepEqual(
      { delivered: summary.delivered, retried: summary.retried, failed: summary.failed },
      { delivered: 0, retried: 1, failed: 0 }
    );

    const row = await rowFor(pool, id);
    assert.equal(row.status, "PENDING");
    assert.equal(row.last_error, "broker client exploded");
    assert.equal(row.attempt_count, 1);
  });

  it("does not record an outcome for a claim taken over while the dispatch was still running", async () => {
    await enqueue(pool);
    const opts = options({ workerId: "worker-a", leaseMs: 1000 });

    // The dispatch outlives the lease, so worker-b legitimately takes the event over
    // while worker-a is still waiting on the broker.
    const summary = await dispatchOutboxBatch(
      pool,
      opts,
      async () => {
        await claimOutboxEvents(pool, options({ workerId: "worker-b", leaseMs: 1000 }), atPlus(1001), 10);
        return delivered();
      },
      AT,
      10
    );

    assert.equal(summary.delivered, 0);
    assert.equal(summary.superseded, 1);

    const { rows } = await pool.query(`SELECT status, claimed_by FROM outbox_event`);
    // worker-b owns it now and will dispatch it again: a duplicate, not a loss.
    assert.deepEqual(rows, [{ status: "CLAIMED", claimed_by: "worker-b" }]);
  });

  // ── the consumer inbox: §26/§27 deduplication ───────────────────────────────

  it("processes an event once and records the consumer that processed it (§27)", async () => {
    const eventId = await enqueue(pool);

    const outcome = await withConsumerInbox(pool, message(eventId), async () => "notified");
    assert.deepEqual(outcome, { outcome: "processed", result: "notified" });

    const { rows } = await pool.query(
      `SELECT consumer, event_id, tenant_id, result, processed_at FROM processed_event`
    );
    assert.equal(rows.length, 1);
    assert.equal(rows[0].consumer, "notification-service");
    assert.equal(rows[0].event_id, eventId);
    assert.equal(rows[0].tenant_id, TENANT);
    assert.equal(rows[0].result, "notified");
    assert.ok(rows[0].processed_at instanceof Date);
  });

  it("skips an already-processed event without calling the handler (§26, §55)", async () => {
    const eventId = await enqueue(pool);
    let calls = 0;
    const handler = async () => {
      calls += 1;
      return null;
    };

    assert.equal((await withConsumerInbox(pool, message(eventId), handler)).outcome, "processed");
    assert.deepEqual(await withConsumerInbox(pool, message(eventId), handler), {
      outcome: "duplicate"
    });
    assert.equal(calls, 1, "the effect must not run twice");
  });

  it("lets a second consumer process the same event (§27)", async () => {
    const eventId = await enqueue(pool);

    const notifier = await withConsumerInbox(pool, message(eventId, "notification-service"), async () => null);
    const indexer = await withConsumerInbox(pool, message(eventId, "search-indexer"), async () => null);

    assert.equal(notifier.outcome, "processed");
    assert.equal(indexer.outcome, "processed");
    assert.equal(await countOf(pool, "processed_event"), 2);
  });

  it("records nothing when the handler fails, so a redelivery can still process it (§28)", async () => {
    const eventId = await enqueue(pool);

    await assert.rejects(
      withConsumerInbox(pool, message(eventId), async () => {
        throw new Error("downstream unavailable");
      }),
      /downstream unavailable/
    );

    // Acknowledging work that never happened is the one direction an inbox must not
    // get wrong, so the failed delivery leaves no trace.
    assert.equal(await countOf(pool, "processed_event"), 0);

    const redelivery = await withConsumerInbox(pool, message(eventId), async () => "ok");
    assert.equal(redelivery.outcome, "processed");
  });

  it("rolls back the consumer's own effect too (§28)", async () => {
    const eventId = await enqueue(pool);

    await assert.rejects(
      withConsumerInbox(pool, message(eventId), async (client) => {
        await client.query(
          `INSERT INTO operational_request (id, tenant_id, request_type, created_by)
           VALUES ($1, $2, 'PHONE_CHANGE', $3)`,
          [randomUUID(), TENANT, MAKER]
        );
        throw new Error("failed after the write");
      }),
      /failed after the write/
    );

    assert.equal(await countOf(pool, "operational_request"), 0);
    assert.equal(await countOf(pool, "processed_event"), 0);
  });

  it("processes one of two concurrent deliveries of the same event (§26)", async () => {
    const eventId = await enqueue(pool);
    let calls = 0;
    const handler = async () => {
      calls += 1;
      return null;
    };

    const results = await Promise.all([
      withConsumerInbox(pool, message(eventId), handler),
      withConsumerInbox(pool, message(eventId), handler)
    ]);

    assert.equal(results.filter((r) => r.outcome === "processed").length, 1);
    assert.equal(results.filter((r) => r.outcome === "duplicate").length, 1);
    assert.equal(calls, 1);
    assert.equal(await countOf(pool, "processed_event"), 1);
  });

  it("refuses an inbox record for a tenant that does not exist (§12)", async () => {
    const eventId = await enqueue(pool);
    await assert.rejects(
      withConsumerInbox(
        pool,
        { consumer: "notification-service", eventId, tenantId: "00000000-0000-0000-0000-000000000000" },
        async () => null
      ),
      /processed_event_tenant_id_fkey/
    );
  });

  // ── the whole guarantee, end to end ─────────────────────────────────────────

  it("delivers at least once and absorbs the duplicate in the inbox (§25, §26)", async () => {
    const eventId = await enqueue(pool);
    const effects = [];

    // A broker hands the envelope to a consumer. The consumer projects the event
    // into a request row, recording its progress in the inbox.
    const dispatcher = async ({ envelope }) => {
      await withConsumerInbox(
        pool,
        { consumer: "request-projector", eventId: envelope.event_id, tenantId: envelope.tenant_id },
        async (client) => {
          effects.push(envelope.event_id);
          await client.query(
            `INSERT INTO operational_request (id, tenant_id, request_type, created_by)
             VALUES ($1, $2, 'PHONE_CHANGE', $3)`,
            [randomUUID(), TENANT, MAKER]
          );
          return "projected";
        }
      );
      return delivered();
    };

    const first = await dispatchOutboxBatch(pool, options(), dispatcher, AT, 10);
    assert.equal(first.delivered, 1);
    assert.equal((await rowFor(pool, eventId)).status, "PUBLISHED");

    // The publisher died before it could record the outcome, the lease lapsed, and
    // the event was dispatched a second time. §25 says this is expected; §26 says
    // the consumer absorbs it.
    const redelivery = await withConsumerInbox(
      pool,
      { consumer: "request-projector", eventId, tenantId: TENANT },
      async () => {
        effects.push("should not happen");
        return "projected";
      }
    );

    assert.deepEqual(redelivery, { outcome: "duplicate" });
    assert.deepEqual(effects, [eventId]);
    assert.equal(await countOf(pool, "operational_request"), 1);
  });

  // ── the database must enforce what the code assumes ─────────────────────────

  it("accepts exactly the statuses the code knows, and no others", async () => {
    for (const status of OUTBOX_STATUSES) {
      await pool.query(
        `INSERT INTO outbox_event
           (id, tenant_id, aggregate_type, aggregate_id, event_type, event_version,
            payload, producer, occurred_at, correlation_id, status)
         VALUES ($1, $2, 't', $3, 'a.b.c', '1.0', '{}', 'test', now(), 'c', $4)`,
        [randomUUID(), TENANT, AGGREGATE, status]
      );
    }
    await assert.rejects(
      pool.query(
        `INSERT INTO outbox_event
           (id, tenant_id, aggregate_type, aggregate_id, event_type, event_version,
            payload, producer, occurred_at, correlation_id, status)
         VALUES ($1, $2, 't', $3, 'a.b.c', '1.0', '{}', 'test', now(), 'c', 'IN_FLIGHT')`,
        [randomUUID(), TENANT, AGGREGATE]
      ),
      /outbox_event_status_check/
    );
  });

  it("requires the §6 metadata on every new row, so no producer can skip it", async () => {
    // 0005 added these with a documented filler and then dropped the default. If
    // the default were still there, a producer could omit `occurred_at` and §8's
    // "when the business fact occurred" would silently become "whenever".
    const cases = [
      [
        "event_version",
        `INSERT INTO outbox_event (id, tenant_id, aggregate_type, aggregate_id, event_type, payload, producer, occurred_at, correlation_id)
         VALUES ($1, $2, 't', $3, 'a.b.c', '{}', 'test', now(), 'c')`
      ],
      [
        "producer",
        `INSERT INTO outbox_event (id, tenant_id, aggregate_type, aggregate_id, event_type, event_version, payload, occurred_at, correlation_id)
         VALUES ($1, $2, 't', $3, 'a.b.c', '1.0', '{}', now(), 'c')`
      ],
      [
        "occurred_at",
        `INSERT INTO outbox_event (id, tenant_id, aggregate_type, aggregate_id, event_type, event_version, payload, producer, correlation_id)
         VALUES ($1, $2, 't', $3, 'a.b.c', '1.0', '{}', 'test', 'c')`
      ]
    ];

    for (const [column, sql] of cases) {
      await assert.rejects(
        pool.query(sql, [randomUUID(), TENANT, AGGREGATE]),
        new RegExp(column),
        `${column} must be required`
      );
    }

    // The fully specified row is accepted, so the failures above are about the
    // missing column and not about the shape of the statement.
    await pool.query(
      `INSERT INTO outbox_event (id, tenant_id, aggregate_type, aggregate_id, event_type, event_version, payload, producer, occurred_at, correlation_id)
       VALUES ($1, $2, 't', $3, 'a.b.c', '1.0', '{}', 'test', now(), 'c')`,
      [randomUUID(), TENANT, AGGREGATE]
    );
  });

  it("enforces the deduplication key in the database, not only in code (§26)", async () => {
    const eventId = await enqueue(pool);
    await withConsumerInbox(pool, message(eventId), async () => null);

    await assert.rejects(
      pool.query(`INSERT INTO processed_event (consumer, event_id, tenant_id) VALUES ($1, $2, $3)`, [
        "notification-service",
        eventId,
        TENANT
      ]),
      /processed_event_pkey/
    );
  });

  it("has the partial indexes the claim and the lease-recovery queries need (§19, §20)", async () => {
    const { rows } = await pool.query(
      `SELECT indexname, indexdef FROM pg_indexes WHERE tablename = 'outbox_event' ORDER BY indexname`
    );
    const byName = Object.fromEntries(rows.map((row) => [row.indexname, row.indexdef]));

    // The dispatch index comes from 0001; 0005 adds the two subsets 0001 could not
    // have known about and deliberately does not duplicate the first.
    assert.match(byName.outbox_event_dispatch_idx, /\(available_at\)/);
    assert.match(byName.outbox_event_dispatch_idx, /WHERE \(status = 'PENDING'::text\)/);
    assert.match(byName.outbox_event_lease_idx, /\(claimed_at\)/);
    assert.match(byName.outbox_event_lease_idx, /WHERE \(status = 'CLAIMED'::text\)/);
    assert.match(byName.outbox_event_failed_idx, /WHERE \(status = 'FAILED'::text\)/);
  });
});
