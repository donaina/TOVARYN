// Transactional outbox, publisher side (ticket B14b).
//
// Grounded in docs/05-Engineering/06-Event_Engineering_Standards.md §25-§35 and
// docs/04-Architecture/07-Event_Architecture.md §10-§13, §27. Section numbers
// below are the standards'.
//
// This is a *worker*, not a broker client. It owns four decisions and nothing
// else:
//
//   claimOutboxEvents   which events this worker is now responsible for (§21)
//   markPublished       one finished attempt, delivered                    (§28)
//   markFailed          one finished attempt, failed → retry or DLQ         (§29-§32)
//   dispatchOutboxBatch the three above, in order, for one batch
//
// The hard part is not the happy path, it is the two ways a worker disappears:
//
//   1. It dies after claiming and before delivering. Nothing has been published,
//      so the event must be delivered later — that is what the lease is for. A
//      claim is not a fact; it is a temporary right to publish, and it expires.
//
//   2. It dies after delivering and before recording. The event *was* published
//      and will now be delivered a second time. That is not a bug to fix, it is
//      §25's at-least-once, and the consumer's inbox (§27) is where the duplicate
//      is absorbed. A publisher that could rule it out would need a distributed
//      transaction with the broker, which the standards deliberately do not
//      assume (§10 of the architecture: "exactly-once business effects shall be
//      achieved through application-level idempotency rather than assumed from
//      transport alone").
//
// So the ordering of side effects here is deliberate: deliver first, record
// after. Recording first would make case 2 a *lost* event rather than a
// duplicate one, and a duplicate is recoverable while a loss is not.

import type { Pool, PoolClient } from "pg";

import {
  buildEventEnvelope,
  type EventEnvelope,
  type OutboxEventRecord
} from "../domain/outbox.js";
import {
  OUTBOX_COLUMNS,
  toOutboxEventRecord,
  type OutboxEventRow
} from "./outbox-store.js";

/** How a claim is configured. All four are policy, supplied by the caller. */
export interface OutboxPublisherOptions {
  /** §31/§50: identifies the worker so a stuck claim can be traced to one caller. */
  workerId: string;
  /**
   * How long a claim is honoured before another worker may take it over. The
   * lease IS the crash recovery: a worker that dies leaves `claimed_at` behind,
   * and the next claim pass past `leaseMs` recovers the row. It must therefore be
   * comfortably longer than a normal dispatch, or healthy work is duplicated.
   */
  leaseMs: number;
  /**
   * §29 (retries shall be bounded) and §32 (messages exceeding retry limits move
   * to a DLQ). Counts *total* attempts, so `maxAttempts = 3` means one original
   * delivery plus up to two retries.
   */
  maxAttempts: number;
  /**
   * §31 backoff. `attempt` is the 1-based attempt number that just failed, so the
   * first retry asks for `retryDelayMs(1)`. Required rather than defaulted,
   * because §31 ties the shape of the backoff to "expected recovery
   * characteristics" and only the caller knows those. `exponentialBackoff()` in
   * the domain module is a starting policy, not part of this contract.
   */
  retryDelayMs: (_attempt: number) => number;
  /**
   * Optional event-type allowlist. A specialist consumer (B27's notification
   * dispatcher) must not claim events for another transport merely because it
   * runs a claim pass. Omitted means "every event", which is the existing
   * generic-publisher behaviour.
   */
  eventTypes?: readonly string[];
}

/** An event this worker has taken responsibility for. */
export interface ClaimedOutboxEvent extends OutboxEventRecord {
  /** Attempts completed so far, including this claim's outstanding one. */
  attemptCount: number;
}

export interface OutboxClaimBatch {
  events: ClaimedOutboxEvent[];
  /** Claims a dead worker left behind and this pass recovered. */
  recovered: number;
}

const RECLAIM_SQL = `
UPDATE outbox_event
   SET attempt_count   = attempt_count + 1,
       last_error      = $1,
       first_failed_at = COALESCE(first_failed_at, $2),
       last_failed_at  = $2,
       status          = CASE WHEN attempt_count + 1 < $3 THEN 'PENDING' ELSE 'FAILED' END,
       available_at    = $2,
       claimed_by      = NULL,
       claimed_at      = NULL
 WHERE status = 'CLAIMED'
   AND claimed_at < $4
   AND ($5::text[] IS NULL OR event_type = ANY($5))
RETURNING id`;

// `FOR UPDATE SKIP LOCKED` is what makes several workers safe without a
// coordinator: each claims a disjoint set, and a row another worker is already
// holding is skipped rather than blocked on (§21's "capacity scaling").
// The `available_at <= $2` condition is where §31's backoff takes effect: a
// retried event is simply invisible until its next attempt is due.
const CLAIM_SQL = `
UPDATE outbox_event
   SET status     = 'CLAIMED',
       claimed_by = $1,
       claimed_at = $2
 WHERE id IN (
         SELECT id
           FROM outbox_event
          WHERE status = 'PENDING'
            AND available_at <= $2
            AND ($4::text[] IS NULL OR event_type = ANY($4))
          ORDER BY available_at, created_at
          LIMIT $3
            FOR UPDATE SKIP LOCKED
       )
RETURNING ${OUTBOX_COLUMNS}`;

// §28: the attempt is only finished once the outcome is durable. `claimed_by = $2
// AND status = 'CLAIMED'` refuses to record an outcome on a claim this worker no
// longer holds — a row taken over after our lease expired belongs to the next
// worker now, and writing to it under our identity would corrupt the trace of who
// published what.
const PUBLISHED_SQL = `
UPDATE outbox_event
   SET status        = 'PUBLISHED',
       published_at  = $3,
       attempt_count = attempt_count + 1,
       claimed_by    = NULL,
       claimed_at    = NULL,
       last_error    = NULL
 WHERE id = $1
   AND claimed_by = $2
   AND status = 'CLAIMED'
RETURNING id`;

// One statement, because every branch is a decision about the same row and all of
// them must be applied together: the outcome, the attempt count, the DLQ
// metadata of §33 and the next-eligible time of §31.
//
// PostgreSQL evaluates every SET expression against the pre-update row, so the
// repeated `attempt_count + 1` consistently means "the attempt that just failed".
const FAILED_SQL = `
UPDATE outbox_event
   SET attempt_count   = attempt_count + 1,
       last_error      = $4,
       first_failed_at = COALESCE(first_failed_at, $3),
       last_failed_at  = $3,
       status          = CASE WHEN $5::boolean AND (attempt_count + 1) < $6
                              THEN 'PENDING' ELSE 'FAILED' END,
       available_at    = CASE WHEN $5::boolean AND (attempt_count + 1) < $6
                              THEN $7 ELSE available_at END,
       claimed_by      = NULL,
       claimed_at      = NULL
 WHERE id = $1
   AND claimed_by = $2
   AND status = 'CLAIMED'
RETURNING status, attempt_count`;

/**
 * Take responsibility for up to `limit` due events, in one transaction with the
 * recovery of expired leases.
 *
 * Recovery happens first and in the same transaction, so a row abandoned by a
 * dead worker is eligible to be claimed by this very pass rather than waiting for
 * the next one.
 *
 * An abandoned lease counts as a failed attempt, and is subject to `maxAttempts`
 * like any other failure. That matters: without it, an event that reliably kills
 * its worker would be retried for ever, which is §28's poison event blocking
 * healthy processing. A crash is evidence about the event, and §32's bound
 * applies to it.
 */
export async function claimOutboxEvents(
  pool: Pool,
  options: OutboxPublisherOptions,
  at: string,
  limit: number
): Promise<OutboxClaimBatch> {
  const now = new Date(at);
  const cutoff = new Date(now.getTime() - options.leaseMs);

  const client = await pool.connect();
  try {
    await client.query("BEGIN");

    const eventTypes = options.eventTypes ?? null;
    const reclaimed = await client.query(RECLAIM_SQL, [
      "lease expired before the worker reported an outcome",
      now,
      options.maxAttempts,
      cutoff,
      eventTypes
    ]);

    const claimed = await client.query(CLAIM_SQL, [options.workerId, now, limit, eventTypes]);

    await client.query("COMMIT");

    return {
      recovered: reclaimed.rows.length,
      events: (claimed.rows as OutboxEventRow[]).map(toClaimedEvent)
    };
  } catch (error) {
    await rollback(client);
    throw error;
  } finally {
    client.release();
  }
}

function toClaimedEvent(row: OutboxEventRow): ClaimedOutboxEvent {
  return { ...toOutboxEventRecord(row), attemptCount: row.attempt_count };
}

/** §28: record that this attempt delivered. Returns false if the claim was lost. */
export async function markPublished(
  pool: Pool,
  claim: { id: string; workerId: string; at: string }
): Promise<boolean> {
  const { rowCount } = await pool.query(PUBLISHED_SQL, [claim.id, claim.workerId, new Date(claim.at)]);
  return (rowCount ?? 0) === 1;
}

export interface MarkFailedInput {
  id: string;
  workerId: string;
  at: string;
  error: string;
  /** §30: a failure that will not improve on retry must not be retried. */
  retryable: boolean;
  maxAttempts: number;
  /** §31: when the next attempt becomes eligible. Only used when retrying. */
  nextAvailableAt: string;
}

export type MarkFailedResult =
  | { recorded: true; status: "PENDING" | "FAILED"; attemptCount: number }
  /** The claim had already been taken over, so this outcome is not ours to record. */
  | { recorded: false };

export async function markFailed(pool: Pool, input: MarkFailedInput): Promise<MarkFailedResult> {
  const { rows } = await pool.query(FAILED_SQL, [
    input.id,
    input.workerId,
    new Date(input.at),
    input.error,
    input.retryable,
    input.maxAttempts,
    new Date(input.nextAvailableAt)
  ]);

  const row = rows[0] as { status: "PENDING" | "FAILED"; attempt_count: number } | undefined;
  if (row === undefined) return { recorded: false };
  return { recorded: true, status: row.status, attemptCount: row.attempt_count };
}

/** The outcome a dispatcher reports for one event. */
export type DispatchOutcome =
  | { delivered: true }
  /** `retryable: false` is §30: the failure is permanent, so retrying is waste. */
  | { delivered: false; retryable: boolean; error: string };

export interface OutboxDelivery {
  /** The §5 envelope, exactly as it should be handed to the broker. */
  envelope: EventEnvelope;
  /** The row, for the aggregate key and metadata a transport may need (§37). */
  event: ClaimedOutboxEvent;
}

/**
 * Publish one event. Implementations talk to a broker, or to nothing at all in a
 * test. They must not touch the outbox table: recording the outcome is this
 * module's job, and a dispatcher that also wrote state could record a delivery
 * that had not happened.
 */
export type OutboxDispatch = (_delivery: OutboxDelivery) => Promise<DispatchOutcome>;

export interface OutboxDispatchSummary {
  claimed: number;
  delivered: number;
  retried: number;
  /** Moved to the failure store by this attempt, whether retryable or not (§32). */
  failed: number;
  /** Recovered abandoned leases. */
  recovered: number;
  /** Claims taken over by another worker before this one could record the outcome. */
  superseded: number;
}

/**
 * Drain one batch: claim, dispatch each, record each outcome.
 *
 * Deliberately sequential. Concurrency here would buy throughput at the cost of
 * making "which attempt recorded what" harder to read in the log and the tests,
 * and a worker scales by running more workers, which `SKIP LOCKED` already
 * supports. If a batch needs to be parallel, that is a change worth making on its
 * own evidence.
 */
export async function dispatchOutboxBatch(
  pool: Pool,
  options: OutboxPublisherOptions,
  dispatch: OutboxDispatch,
  at: string,
  limit: number
): Promise<OutboxDispatchSummary> {
  const batch = await claimOutboxEvents(pool, options, at, limit);

  const summary: OutboxDispatchSummary = {
    claimed: batch.events.length,
    delivered: 0,
    retried: 0,
    failed: 0,
    recovered: batch.recovered,
    superseded: 0
  };

  for (const event of batch.events) {
    let outcome: DispatchOutcome;
    try {
      outcome = await dispatch({ envelope: buildEventEnvelope(event), event });
    } catch (error) {
      // A dispatcher that throws has not delivered. Treating it as a retryable
      // failure keeps the attempt honest and lets §29's bound put an end to it.
      outcome = {
        delivered: false,
        retryable: true,
        error: error instanceof Error ? error.message : String(error)
      };
    }

    if (outcome.delivered) {
      const recorded = await markPublished(pool, { id: event.id, workerId: options.workerId, at });
      if (recorded) summary.delivered += 1;
      else summary.superseded += 1;
      continue;
    }

    const attempt = event.attemptCount + 1;
    const nextAvailableAt = new Date(new Date(at).getTime() + options.retryDelayMs(attempt)).toISOString();

    const recorded = await markFailed(pool, {
      id: event.id,
      workerId: options.workerId,
      at,
      error: outcome.error,
      retryable: outcome.retryable,
      maxAttempts: options.maxAttempts,
      nextAvailableAt
    });

    if (!recorded.recorded) summary.superseded += 1;
    else if (recorded.status === "PENDING") summary.retried += 1;
    else summary.failed += 1;
  }

  return summary;
}

async function rollback(client: PoolClient): Promise<void> {
  await client.query("ROLLBACK").catch(() => undefined);
}
