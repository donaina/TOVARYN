// PostgreSQL-backed metrics collection (ticket B28).
//
// Read-only queries over observable state: outbox backlog, unknown operation
// outcomes, notification delivery/receipt failures. No writes, no CBA calls.
// The core-banking dependency probe is supplied separately by the route.

import type { Pool } from "pg";

import type {
  FailureMetric,
  UnknownOutcomeMetric
} from "../domain/metrics.ts";

interface OutboxBacklogRow {
  pending: string;
  claimed: string;
  failed: string;
  oldest_pending_age_seconds: string | null;
}

interface UnknownOutcomeRow {
  count: string;
  oldest_unknown_age_seconds: string | null;
}

interface FailureRow {
  failed_attempts: string;
  failed_receipts: string;
  failed_outbox_events: string;
}

function toInt(value: unknown): number {
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.trunc(n);
}

/**
 * Collect all database-backed metrics for a tenant in one read-only transaction.
 * `REPEATABLE READ` keeps the counts consistent with one another.
 */
export async function collectDatabaseMetrics(
  pool: Pool,
  tenantId: string
): Promise<{
  outboxBacklog: { pending: number; claimed: number; failed: number; oldestPendingAgeSeconds: number };
  unknownOutcomes: UnknownOutcomeMetric;
  failures: FailureMetric;
}> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY");

    // ── Outbox backlog ───────────────────────────────────────────────────────
    const outboxResult = await client.query<OutboxBacklogRow>(
      `
      SELECT
        (SELECT count(*)::int FROM outbox_event WHERE status = 'PENDING') AS pending,
        (SELECT count(*)::int FROM outbox_event WHERE status = 'CLAIMED') AS claimed,
        (SELECT count(*)::int FROM outbox_event WHERE status = 'FAILED') AS failed,
        (SELECT COALESCE(EXTRACT(EPOCH FROM (now() - min(created_at)))::int, 0)
         FROM outbox_event WHERE status = 'PENDING') AS oldest_pending_age_seconds
      `
    );
    const outbox = outboxResult.rows[0];

    // ── Unknown outcomes ────────────────────────────────────────────────────
    const unknownResult = await client.query<UnknownOutcomeRow>(
      `
      SELECT
        (SELECT count(*)::int FROM operation WHERE status = 'UNKNOWN' AND tenant_id = $1) AS count,
        (SELECT COALESCE(EXTRACT(EPOCH FROM (now() - min(created_at)))::int, 0)
         FROM operation WHERE status = 'UNKNOWN' AND tenant_id = $1) AS oldest_unknown_age_seconds
      `,
      [tenantId]
    );
    const unknown = unknownResult.rows[0];

    // ── Failures ────────────────────────────────────────────────────────────
    const failureResult = await client.query<FailureRow>(
      `
      SELECT
        (SELECT count(*)::int FROM notification_delivery WHERE status = 'FAILED') AS failed_attempts,
        (SELECT count(*)::int FROM notification_receipt WHERE status = 'FAILED') AS failed_receipts,
        (SELECT count(*)::int FROM outbox_event WHERE status = 'FAILED') AS failed_outbox_events
      `
    );
    const failures = failureResult.rows[0];

    await client.query("COMMIT");

    return {
      outboxBacklog: {
        pending: toInt(outbox.pending),
        claimed: toInt(outbox.claimed),
        failed: toInt(outbox.failed),
        oldestPendingAgeSeconds: outbox.oldest_pending_age_seconds === null ? 0 : toInt(outbox.oldest_pending_age_seconds)
      },
      unknownOutcomes: {
        count: toInt(unknown.count),
        oldestUnknownAgeSeconds: unknown.oldest_unknown_age_seconds === null ? null : toInt(unknown.oldest_unknown_age_seconds)
      },
      failures: {
        failedAttempts: toInt(failures.failed_attempts),
        failedReceipts: toInt(failures.failed_receipts),
        failedOutboxEvents: toInt(failures.failed_outbox_events)
      }
    };
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}
