// Read-only notification worker status snapshot (ticket B28a).
//
// This is deliberately not a metrics endpoint. It is one bounded, read-only
// query over the B27 tables so an operator or a scheduled check can answer:
//
//   * is notification work accumulating?
//   * is a claim or a SENDING row stuck?
//   * are attempts or receipts failing?
//
// It never selects a recipient, variables, template content or an error message.
// Counts and ages only. The command is documented in
// `ops/runbooks/notification-worker.md`.
//
// This is the B28 subset that is buildable now. Full B28 (unknown outcomes,
// auth-denial metrics, core-banking adapter health, dashboards and alert routing) remains
// blocked on B17/B26 and a CBA health source.

import type { Pool } from "pg";

import {
  NotificationWorkerConfigError,
  parseNotificationWorkerDatabaseUrl
} from "./notification-worker-config.js";

export const NOTIFICATION_EVENT_TYPE = "notification.request.created";

const VALUE_OPTIONS = new Set([
  "--stale-sending-seconds",
  "--recent-hours",
  "--fail-if-pending-over",
  "--fail-if-oldest-pending-seconds-over",
  "--fail-if-stale-sending-over",
  "--fail-if-recent-failures-over"
]);

export interface NotificationWorkerStatusThresholds {
  pendingOver?: number;
  oldestPendingSecondsOver?: number;
  staleSendingOver?: number;
  recentFailuresOver?: number;
}

export interface NotificationWorkerStatusOptions {
  staleSendingSeconds: number;
  recentWindowHours: number;
}

export interface NotificationWorkerStatus {
  generatedAt: string;
  eventType: typeof NOTIFICATION_EVENT_TYPE;
  staleSendingSeconds: number;
  recentWindowHours: number;
  outbox: {
    pending: number;
    claimed: number;
    published: number;
    failed: number;
    oldestPendingAgeSeconds: number;
    oldestClaimedAgeSeconds: number;
  };
  notifications: {
    queued: number;
    sending: number;
    providerAccepted: number;
    delivered: number;
    failed: number;
    expired: number;
    cancelled: number;
    retrying: number;
  };
  staleSending: {
    thresholdSeconds: number;
    count: number;
  };
  recent: {
    acceptedAttempts: number;
    failedAttempts: number;
    deliveredReceipts: number;
    failedReceipts: number;
    failedOutboxEvents: number;
  };
}

export interface NotificationWorkerStatusEvaluation {
  breached: string[];
  exitCode: 0 | 1;
}

export type NotificationWorkerStatusCommand =
  | { kind: "help" }
  | {
      kind: "run";
      options: NotificationWorkerStatusOptions & {
        databaseUrl: string;
        thresholds: NotificationWorkerStatusThresholds;
        json: boolean;
      };
    };

export class NotificationWorkerStatusUsageError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "NotificationWorkerStatusUsageError";
  }
}

function readEnvInteger(
  env: NodeJS.ProcessEnv,
  name: string,
  fallback: number,
  min: number,
  max: number
): number {
  const raw = env[name];
  if (raw === undefined || raw.trim() === "") return fallback;
  if (!/^\d+$/.test(raw.trim())) {
    throw new NotificationWorkerStatusUsageError(
      `${name} must be an integer between ${min} and ${max}.`
    );
  }
  return requireInteger(name, raw.trim(), min, max);
}

function requireInteger(name: string, raw: string, min: number, max: number): number {
  if (!/^\d+$/.test(raw)) {
    throw new NotificationWorkerStatusUsageError(
      `${name} must be an integer between ${min} and ${max}.`
    );
  }
  const value = Number(raw);
  if (!Number.isSafeInteger(value) || value < min || value > max) {
    throw new NotificationWorkerStatusUsageError(
      `${name} must be an integer between ${min} and ${max}.`
    );
  }
  return value;
}

/**
 * Parse the status command without touching a database.
 *
 * Both `--name=value` and `--name value` are accepted. `--json` is a flag. A
 * usage error is distinguishable from a query error so the CLI can exit 2
 * without printing a connection string or a driver message.
 */
export function parseNotificationWorkerStatusCommand(
  argv: string[],
  env: NodeJS.ProcessEnv
): NotificationWorkerStatusCommand {
  if (argv.includes("--help")) return { kind: "help" };

  let json = false;
  let staleSendingSeconds = readEnvInteger(
    env,
    "NOTIFICATION_STATUS_STALE_SENDING_SECONDS",
    300,
    1,
    86_400
  );
  let recentWindowHours = readEnvInteger(
    env,
    "NOTIFICATION_STATUS_RECENT_HOURS",
    24,
    1,
    168
  );
  const thresholds: NotificationWorkerStatusThresholds = {};

  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (argument === "--json") {
      json = true;
      continue;
    }
    if (!argument.startsWith("--")) {
      throw new NotificationWorkerStatusUsageError(`Unknown argument: ${argument}`);
    }

    const equals = argument.indexOf("=");
    const name = equals === -1 ? argument : argument.slice(0, equals);
    if (!VALUE_OPTIONS.has(name)) {
      throw new NotificationWorkerStatusUsageError(`Unknown option: ${name}`);
    }

    let value: string;
    if (equals !== -1) {
      value = argument.slice(equals + 1);
    } else {
      const next = argv[index + 1];
      if (next === undefined || next.startsWith("--")) {
        throw new NotificationWorkerStatusUsageError(`${name} requires a value.`);
      }
      value = next;
      index += 1;
    }

    switch (name) {
      case "--stale-sending-seconds":
        staleSendingSeconds = requireInteger(name, value, 1, 86_400);
        break;
      case "--recent-hours":
        recentWindowHours = requireInteger(name, value, 1, 168);
        break;
      case "--fail-if-pending-over":
        thresholds.pendingOver = requireInteger(name, value, 0, 1_000_000_000);
        break;
      case "--fail-if-oldest-pending-seconds-over":
        thresholds.oldestPendingSecondsOver = requireInteger(
          name,
          value,
          0,
          1_000_000_000
        );
        break;
      case "--fail-if-stale-sending-over":
        thresholds.staleSendingOver = requireInteger(name, value, 0, 1_000_000_000);
        break;
      case "--fail-if-recent-failures-over":
        thresholds.recentFailuresOver = requireInteger(
          name,
          value,
          0,
          1_000_000_000
        );
        break;
      default:
        throw new NotificationWorkerStatusUsageError(`Unknown option: ${name}`);
    }
  }

  let databaseUrl: string;
  try {
    databaseUrl = parseNotificationWorkerDatabaseUrl(env);
  } catch (error) {
    if (error instanceof NotificationWorkerConfigError) {
      throw new NotificationWorkerStatusUsageError(error.message);
    }
    throw error;
  }

  return {
    kind: "run",
    options: {
      databaseUrl,
      staleSendingSeconds,
      recentWindowHours,
      thresholds,
      json
    }
  };
}

const SNAPSHOT_SQL = `
SELECT
    now() AS generated_at,

    (SELECT count(*)::int FROM outbox_event
      WHERE event_type = $1 AND status = 'PENDING') AS outbox_pending,
    (SELECT count(*)::int FROM outbox_event
      WHERE event_type = $1 AND status = 'CLAIMED') AS outbox_claimed,
    (SELECT count(*)::int FROM outbox_event
      WHERE event_type = $1 AND status = 'PUBLISHED') AS outbox_published,
    (SELECT count(*)::int FROM outbox_event
      WHERE event_type = $1 AND status = 'FAILED') AS outbox_failed,
    (SELECT COALESCE(EXTRACT(EPOCH FROM (now() - min(created_at)))::int, 0)
       FROM outbox_event
      WHERE event_type = $1 AND status = 'PENDING') AS oldest_pending_age_seconds,
    (SELECT COALESCE(EXTRACT(EPOCH FROM (now() - min(claimed_at)))::int, 0)
       FROM outbox_event
      WHERE event_type = $1 AND status = 'CLAIMED') AS oldest_claimed_age_seconds,

    (SELECT (count(*) FILTER (WHERE status = 'QUEUED'))::int
       FROM notification_request) AS notifications_queued,
    (SELECT (count(*) FILTER (WHERE status = 'SENDING'))::int
       FROM notification_request) AS notifications_sending,
    (SELECT (count(*) FILTER (WHERE status = 'PROVIDER_ACCEPTED'))::int
       FROM notification_request) AS notifications_provider_accepted,
    (SELECT (count(*) FILTER (WHERE status = 'DELIVERED'))::int
       FROM notification_request) AS notifications_delivered,
    (SELECT (count(*) FILTER (WHERE status = 'FAILED'))::int
       FROM notification_request) AS notifications_failed,
    (SELECT (count(*) FILTER (WHERE status = 'EXPIRED'))::int
       FROM notification_request) AS notifications_expired,
    (SELECT (count(*) FILTER (WHERE status = 'CANCELLED'))::int
       FROM notification_request) AS notifications_cancelled,
    (SELECT (count(*) FILTER (WHERE status = 'QUEUED' AND attempt_count > 0))::int
       FROM notification_request) AS notifications_retrying,

    (SELECT (count(*) FILTER (
                WHERE status = 'SENDING'
                  AND updated_at < now() - ($2::int * interval '1 second')
             ))::int
       FROM notification_request) AS stale_sending_count,

    (SELECT (count(*) FILTER (
                WHERE status = 'ACCEPTED'
                  AND created_at >= now() - ($3::int * interval '1 hour')
             ))::int
       FROM notification_delivery) AS recent_accepted_attempts,
    (SELECT (count(*) FILTER (
                WHERE status = 'FAILED'
                  AND created_at >= now() - ($3::int * interval '1 hour')
             ))::int
       FROM notification_delivery) AS recent_failed_attempts,
    (SELECT (count(*) FILTER (
                WHERE status = 'DELIVERED'
                  AND recorded_at >= now() - ($3::int * interval '1 hour')
             ))::int
       FROM notification_receipt) AS recent_delivered_receipts,
    (SELECT (count(*) FILTER (
                WHERE status = 'FAILED'
                  AND recorded_at >= now() - ($3::int * interval '1 hour')
             ))::int
       FROM notification_receipt) AS recent_failed_receipts,
    (SELECT count(*)::int FROM outbox_event
      WHERE event_type = $1
        AND status = 'FAILED'
        AND last_failed_at >= now() - ($3::int * interval '1 hour')
    ) AS recent_failed_outbox_events
`;

interface SnapshotRow {
  generated_at: Date;
  outbox_pending: number;
  outbox_claimed: number;
  outbox_published: number;
  outbox_failed: number;
  oldest_pending_age_seconds: number;
  oldest_claimed_age_seconds: number;
  notifications_queued: number;
  notifications_sending: number;
  notifications_provider_accepted: number;
  notifications_delivered: number;
  notifications_failed: number;
  notifications_expired: number;
  notifications_cancelled: number;
  notifications_retrying: number;
  stale_sending_count: number;
  recent_accepted_attempts: number;
  recent_failed_attempts: number;
  recent_delivered_receipts: number;
  recent_failed_receipts: number;
  recent_failed_outbox_events: number;
}

function nonNegativeInteger(value: unknown): number {
  const number = Number(value);
  if (!Number.isFinite(number) || number < 0) return 0;
  return Math.trunc(number);
}

/**
 * Read one consistent, read-only snapshot.
 *
 * `REPEATABLE READ` is deliberate: the counts and ages must describe the same
 * moment, otherwise a busy worker makes the display internally contradictory
 * (for example, a PUBLISHED count with a missing attempt). No row is locked and
 * nothing is written.
 */
export async function readNotificationWorkerStatus(
  pool: Pool,
  options: NotificationWorkerStatusOptions
): Promise<NotificationWorkerStatus> {
  if (!Number.isInteger(options.staleSendingSeconds) || options.staleSendingSeconds < 1) {
    throw new RangeError("staleSendingSeconds must be a positive integer");
  }
  if (!Number.isInteger(options.recentWindowHours) || options.recentWindowHours < 1) {
    throw new RangeError("recentWindowHours must be a positive integer");
  }

  const client = await pool.connect();
  try {
    await client.query("BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY");
    const { rows } = await client.query<SnapshotRow>(SNAPSHOT_SQL, [
      NOTIFICATION_EVENT_TYPE,
      options.staleSendingSeconds,
      options.recentWindowHours
    ]);
    await client.query("COMMIT");

    const row = rows[0];
    if (row === undefined) throw new Error("status snapshot returned no row");

    return {
      generatedAt: row.generated_at.toISOString(),
      eventType: NOTIFICATION_EVENT_TYPE,
      staleSendingSeconds: options.staleSendingSeconds,
      recentWindowHours: options.recentWindowHours,
      outbox: {
        pending: nonNegativeInteger(row.outbox_pending),
        claimed: nonNegativeInteger(row.outbox_claimed),
        published: nonNegativeInteger(row.outbox_published),
        failed: nonNegativeInteger(row.outbox_failed),
        oldestPendingAgeSeconds: nonNegativeInteger(row.oldest_pending_age_seconds),
        oldestClaimedAgeSeconds: nonNegativeInteger(row.oldest_claimed_age_seconds)
      },
      notifications: {
        queued: nonNegativeInteger(row.notifications_queued),
        sending: nonNegativeInteger(row.notifications_sending),
        providerAccepted: nonNegativeInteger(row.notifications_provider_accepted),
        delivered: nonNegativeInteger(row.notifications_delivered),
        failed: nonNegativeInteger(row.notifications_failed),
        expired: nonNegativeInteger(row.notifications_expired),
        cancelled: nonNegativeInteger(row.notifications_cancelled),
        retrying: nonNegativeInteger(row.notifications_retrying)
      },
      staleSending: {
        thresholdSeconds: options.staleSendingSeconds,
        count: nonNegativeInteger(row.stale_sending_count)
      },
      recent: {
        acceptedAttempts: nonNegativeInteger(row.recent_accepted_attempts),
        failedAttempts: nonNegativeInteger(row.recent_failed_attempts),
        deliveredReceipts: nonNegativeInteger(row.recent_delivered_receipts),
        failedReceipts: nonNegativeInteger(row.recent_failed_receipts),
        failedOutboxEvents: nonNegativeInteger(row.recent_failed_outbox_events)
      }
    };
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

export function recentFailureCount(status: NotificationWorkerStatus): number {
  return (
    status.recent.failedAttempts +
    status.recent.failedReceipts +
    status.recent.failedOutboxEvents
  );
}

/**
 * Evaluate only the thresholds the caller asked for. Defaults are intentionally
 * absent: an operating default is not an institutional SLA, and a check that
 * silently invents one is worse than a check that says "no threshold set".
 */
export function evaluateNotificationWorkerStatus(
  status: NotificationWorkerStatus,
  thresholds: NotificationWorkerStatusThresholds
): NotificationWorkerStatusEvaluation {
  const breached: string[] = [];

  if (
    thresholds.pendingOver !== undefined &&
    status.outbox.pending > thresholds.pendingOver
  ) {
    breached.push("pending");
  }
  if (
    thresholds.oldestPendingSecondsOver !== undefined &&
    status.outbox.oldestPendingAgeSeconds > thresholds.oldestPendingSecondsOver
  ) {
    breached.push("oldest_pending_seconds");
  }
  if (
    thresholds.staleSendingOver !== undefined &&
    status.staleSending.count > thresholds.staleSendingOver
  ) {
    breached.push("stale_sending");
  }
  if (
    thresholds.recentFailuresOver !== undefined &&
    recentFailureCount(status) > thresholds.recentFailuresOver
  ) {
    breached.push("recent_failures");
  }

  return { breached, exitCode: breached.length > 0 ? 1 : 0 };
}

export function formatNotificationWorkerStatus(status: NotificationWorkerStatus): string {
  return [
    `Notification worker status — ${status.generatedAt}`,
    `Outbox ${status.eventType}`,
    `  PENDING ${status.outbox.pending}, CLAIMED ${status.outbox.claimed}, PUBLISHED ${status.outbox.published}, FAILED ${status.outbox.failed}`,
    `  oldest pending ${status.outbox.oldestPendingAgeSeconds}s, oldest claimed ${status.outbox.oldestClaimedAgeSeconds}s`,
    "Notifications",
    `  QUEUED ${status.notifications.queued}, SENDING ${status.notifications.sending}, PROVIDER_ACCEPTED ${status.notifications.providerAccepted}, DELIVERED ${status.notifications.delivered}, FAILED ${status.notifications.failed}, EXPIRED ${status.notifications.expired}, CANCELLED ${status.notifications.cancelled}`,
    `  retrying ${status.notifications.retrying}; stale SENDING ${status.staleSending.count} (threshold ${status.staleSending.thresholdSeconds}s)`,
    `Recent ${status.recentWindowHours}h`,
    `  accepted attempts ${status.recent.acceptedAttempts}, failed attempts ${status.recent.failedAttempts}`,
    `  delivered receipts ${status.recent.deliveredReceipts}, failed receipts ${status.recent.failedReceipts}, failed outbox ${status.recent.failedOutboxEvents}`
  ].join("\n");
}
