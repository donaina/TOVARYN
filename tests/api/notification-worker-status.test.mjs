// Notification worker status command (ticket B28a).
//
// Pure tests for argument parsing and threshold evaluation. The SQL snapshot is
// covered against PostgreSQL in tests/db/notification-worker-status.test.mjs.

import test from "node:test";
import assert from "node:assert/strict";

import {
  evaluateNotificationWorkerStatus,
  formatNotificationWorkerStatus,
  NotificationWorkerStatusUsageError,
  parseNotificationWorkerStatusCommand,
  recentFailureCount
} from "../../apps/api/src/worker/notification-worker-status.ts";

const DATABASE_URL = "postgres://tovaryn@127.0.0.1:5432/tovaryn_test";

function status(overrides = {}) {
  return {
    generatedAt: "2026-10-21T12:00:00.000Z",
    eventType: "notification.request.created",
    staleSendingSeconds: 300,
    recentWindowHours: 24,
    outbox: {
      pending: 2,
      claimed: 0,
      published: 4,
      failed: 1,
      oldestPendingAgeSeconds: 90,
      oldestClaimedAgeSeconds: 0
    },
    notifications: {
      queued: 2,
      sending: 1,
      providerAccepted: 4,
      delivered: 3,
      failed: 1,
      expired: 0,
      cancelled: 0,
      retrying: 1
    },
    staleSending: { thresholdSeconds: 300, count: 1 },
    recent: {
      acceptedAttempts: 4,
      failedAttempts: 1,
      deliveredReceipts: 3,
      failedReceipts: 1,
      failedOutboxEvents: 1
    },
    ...overrides
  };
}

test("status command applies documented defaults", () => {
  const command = parseNotificationWorkerStatusCommand([], { DATABASE_URL });
  assert.equal(command.kind, "run");
  assert.equal(command.options.databaseUrl, DATABASE_URL);
  assert.equal(command.options.staleSendingSeconds, 300);
  assert.equal(command.options.recentWindowHours, 24);
  assert.equal(command.options.json, false);
  assert.deepEqual(command.options.thresholds, {});
});

test("status command reads environment defaults and flags override them", () => {
  const command = parseNotificationWorkerStatusCommand(
    ["--stale-sending-seconds=120", "--recent-hours", "6", "--json"],
    {
      DATABASE_URL,
      NOTIFICATION_STATUS_STALE_SENDING_SECONDS: "600",
      NOTIFICATION_STATUS_RECENT_HOURS: "48"
    }
  );
  assert.equal(command.kind, "run");
  assert.equal(command.options.staleSendingSeconds, 120);
  assert.equal(command.options.recentWindowHours, 6);
  assert.equal(command.options.json, true);
});

test("status command parses every threshold in either form", () => {
  const command = parseNotificationWorkerStatusCommand(
    [
      "--fail-if-pending-over=10",
      "--fail-if-oldest-pending-seconds-over",
      "60",
      "--fail-if-stale-sending-over=0",
      "--fail-if-recent-failures-over",
      "2"
    ],
    { DATABASE_URL }
  );
  assert.equal(command.kind, "run");
  assert.deepEqual(command.options.thresholds, {
    pendingOver: 10,
    oldestPendingSecondsOver: 60,
    staleSendingOver: 0,
    recentFailuresOver: 2
  });
});

test("help does not require a database", () => {
  const command = parseNotificationWorkerStatusCommand(["--help"], {});
  assert.deepEqual(command, { kind: "help" });
});

test("status command refuses unsafe or ambiguous arguments", () => {
  assert.throws(
    () => parseNotificationWorkerStatusCommand([], {}),
    (error) =>
      error instanceof NotificationWorkerStatusUsageError &&
      /DATABASE_URL is required/.test(error.message)
  );
  assert.throws(
    () => parseNotificationWorkerStatusCommand(["--unknown"], { DATABASE_URL }),
    /Unknown option: --unknown/
  );
  assert.throws(
    () => parseNotificationWorkerStatusCommand(["positional"], { DATABASE_URL }),
    /Unknown argument: positional/
  );
  assert.throws(
    () => parseNotificationWorkerStatusCommand(["--recent-hours"], { DATABASE_URL }),
    /requires a value/
  );
  assert.throws(
    () =>
      parseNotificationWorkerStatusCommand(["--recent-hours=0"], { DATABASE_URL }),
    /must be an integer between 1 and 168/
  );
  assert.throws(
    () =>
      parseNotificationWorkerStatusCommand(["--recent-hours=abc"], { DATABASE_URL }),
    /must be an integer between 1 and 168/
  );
  assert.throws(
    () =>
      parseNotificationWorkerStatusCommand(["--fail-if-pending-over=-1"], {
        DATABASE_URL
      }),
    /must be an integer between 0 and 1000000000/
  );
  assert.throws(
    () =>
      parseNotificationWorkerStatusCommand([], {
        DATABASE_URL: "http://127.0.0.1/db"
      }),
    /postgres:\/\/ or postgresql:\/\//
  );
  assert.throws(
    () =>
      parseNotificationWorkerStatusCommand([], {
        DATABASE_URL,
        NOTIFICATION_STATUS_RECENT_HOURS: "many"
      }),
    /NOTIFICATION_STATUS_RECENT_HOURS/
  );
});

test("threshold evaluation uses strict greater-than and only requested checks", () => {
  assert.deepEqual(evaluateNotificationWorkerStatus(status(), {}), {
    breached: [],
    exitCode: 0
  });

  assert.deepEqual(
    evaluateNotificationWorkerStatus(status(), {
      pendingOver: 2,
      oldestPendingSecondsOver: 90,
      staleSendingOver: 1,
      recentFailuresOver: 3
    }),
    { breached: [], exitCode: 0 }
  );
});

test("threshold evaluation reports each breached name and exits 1", () => {
  const result = evaluateNotificationWorkerStatus(status(), {
    pendingOver: 1,
    oldestPendingSecondsOver: 89,
    staleSendingOver: 0,
    recentFailuresOver: 2
  });
  assert.deepEqual(result, {
    breached: ["pending", "oldest_pending_seconds", "stale_sending", "recent_failures"],
    exitCode: 1
  });
});

test("recent failures sum attempts, receipts and outbox failures", () => {
  assert.equal(recentFailureCount(status()), 3);
  assert.deepEqual(
    evaluateNotificationWorkerStatus(
      status({
        recent: {
          acceptedAttempts: 0,
          failedAttempts: 0,
          deliveredReceipts: 0,
          failedReceipts: 0,
          failedOutboxEvents: 0
        }
      }),
      { recentFailuresOver: 0 }
    ),
    { breached: [], exitCode: 0 }
  );
});

test("human output names backlog, stale work and recent failures", () => {
  const output = formatNotificationWorkerStatus(status());
  assert.match(output, /Outbox notification\.request\.created/);
  assert.match(output, /PENDING 2, CLAIMED 0, PUBLISHED 4, FAILED 1/);
  assert.match(output, /retrying 1; stale SENDING 1 \(threshold 300s\)/);
  assert.match(output, /failed receipts 1, failed outbox 1/);
});
