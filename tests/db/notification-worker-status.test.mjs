// Notification worker status snapshot against PostgreSQL (ticket B28a).
//
// Proves the read-only query:
//   * returns zeros on an empty (migrated) database;
//   * counts only notification.request.created outbox rows;
//   * distinguishes PENDING / CLAIMED / PUBLISHED / FAILED;
//   * counts stale SENDING rows by the supplied threshold;
//   * bounds delivery/receipt/outbox failure counts to the recent window;
//   * exposes no recipient, variables, template body or error message.
//
// Requires DATABASE_URL:
//
//     DATABASE_URL=... npm run test:db

import { after, before, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";

import { requestFingerprint } from "../../apps/api/src/domain/idempotency.ts";
import { SandboxEmailProvider } from "../../apps/api/src/notifications/sandbox-email-provider.ts";
import { dispatchNotificationBatch } from "../../apps/api/src/persistence/notification-dispatcher.ts";
import { createNotificationService } from "../../apps/api/src/persistence/notification-store.ts";
import { readNotificationWorkerStatus } from "../../apps/api/src/worker/notification-worker-status.ts";
import {
  applyMigrations,
  createScratchDatabase,
  dropScratchDatabase,
  hasDatabase,
  truncateAll
} from "./harness.mjs";

const DB = "tovaryn_notification_worker_status_test";
const TENANT = "11111111-1111-1111-1111-111111111111";
const STAFF = "22222222-0000-0000-0000-000000000001";
const BASE = Date.now() + 300_000;
const CREATED_AT = new Date(BASE).toISOString();
const DISPATCH_AT = new Date(BASE + 5_000).toISOString();

function principal() {
  return {
    subject: "user:author",
    tenantId: TENANT,
    branchIds: [],
    roles: ["staff.operations_officer"],
    permissions: ["notification.send", "notification.view"],
    expiresAt: 9_999_999_999,
    kind: "staff",
    clientId: "tovaryn-web"
  };
}

function businessId(number) {
  return `33333333-3333-4333-8333-33333333330${number}`;
}

function request(id) {
  return {
    templateKey: "request.decision.approved",
    channel: "EMAIL",
    audience: "CUSTOMER",
    outcomeBasis: "KNOWN",
    locale: "en",
    recipientReference: "synthetic.customer@example.test",
    variables: { request_reference: "REQ-1001", customer_reference: "CUST-1001" },
    businessReferenceType: "OPERATIONAL_REQUEST",
    businessReferenceId: id,
    priority: "NORMAL",
    expiresAt: null,
    correlationId: "corr-status-1"
  };
}

function publisher() {
  return {
    workerId: "notification-worker-status-test",
    leaseMs: 60_000,
    maxAttempts: 3,
    retryDelayMs: () => 0
  };
}

describe("notification worker status snapshot (PostgreSQL)", { skip: !hasDatabase }, () => {
  let pool;
  let service;

  before(async () => {
    pool = await createScratchDatabase(DB);
    await applyMigrations(pool);
    service = createNotificationService(pool);
  });

  after(async () => {
    if (pool) await pool.end();
    await dropScratchDatabase(DB);
  });

  beforeEach(async () => {
    await truncateAll(pool, "notification_request, staff_user, tenant");
    await pool.query(
      `INSERT INTO tenant (id, code, display_name) VALUES ($1, 'T1', 'Test Bank')`,
      [TENANT]
    );
    await pool.query(
      `INSERT INTO staff_user (id, tenant_id, external_subject, display_name)
       VALUES ($1, $2, 'user:author', 'Author')`,
      [STAFF, TENANT]
    );
  });

  async function createNotification(label, number) {
    const body = request(businessId(number));
    const result = await service.create(principal(), TENANT, body, {
      key: `b28a-status-${label}`,
      operation: "notification.send",
      fingerprint: requestFingerprint(body),
      at: CREATED_AT
    });
    if (!result.ok) assert.fail(result.error.message);
    return result.view.notificationId;
  }

  it("returns zero counts on a migrated database with no notifications", async () => {
    const status = await readNotificationWorkerStatus(pool, {
      staleSendingSeconds: 300,
      recentWindowHours: 24
    });

    assert.equal(status.eventType, "notification.request.created");
    assert.match(status.generatedAt, /^\d{4}-\d{2}-\d{2}T/);
    assert.deepEqual(status.outbox, {
      pending: 0,
      claimed: 0,
      published: 0,
      failed: 0,
      oldestPendingAgeSeconds: 0,
      oldestClaimedAgeSeconds: 0
    });
    assert.deepEqual(status.notifications, {
      queued: 0,
      sending: 0,
      providerAccepted: 0,
      delivered: 0,
      failed: 0,
      expired: 0,
      cancelled: 0,
      retrying: 0
    });
    assert.deepEqual(status.staleSending, { thresholdSeconds: 300, count: 0 });
    assert.deepEqual(status.recent, {
      acceptedAttempts: 0,
      failedAttempts: 0,
      deliveredReceipts: 0,
      failedReceipts: 0,
      failedOutboxEvents: 0
    });
  });

  it("counts backlog, stale work and bounded recent failures", async () => {
    // B: dispatched, so PUBLISHED/PROVIDER_ACCEPTED and one ACCEPTED attempt.
    const b = await createNotification("b", 1);
    const dispatched = await dispatchNotificationBatch(
      pool,
      new SandboxEmailProvider(),
      { publisher: publisher(), limit: 10, staleSendingMs: 60_000 },
      DISPATCH_AT
    );
    assert.equal(dispatched.delivered, 1);

    // A: still QUEUED with a prior attempt (retrying).
    // C: stuck SENDING, so the stale threshold can see it.
    // D: its outbox row is failed; its notification remains QUEUED.
    const a = await createNotification("a", 2);
    const c = await createNotification("c", 3);
    const d = await createNotification("d", 4);

    await pool.query(
      `UPDATE notification_request SET attempt_count = 1 WHERE id = $1`,
      [a]
    );
    await pool.query(
      `UPDATE notification_request
          SET status = 'SENDING', updated_at = now() - interval '10 minutes'
        WHERE id = $1`,
      [c]
    );
    await pool.query(
      `UPDATE outbox_event
          SET status = 'FAILED',
              attempt_count = 3,
              first_failed_at = now(),
              last_failed_at = now(),
              last_error = 'synthetic failure'
        WHERE aggregate_id = $1
          AND event_type = 'notification.request.created'`,
      [d]
    );

    // C's recent failed attempt and failed receipt.
    await pool.query(
      `INSERT INTO notification_delivery
         (id, notification_id, attempt_number, provider, status, error_code, failed_at)
       VALUES ('40000000-0000-4000-8000-000000000001', $1, 1,
               'sandbox-email', 'FAILED', 'SYNTHETIC_FAILURE', now())`,
      [c]
    );
    await pool.query(
      `INSERT INTO notification_receipt
         (id, notification_id, provider_reference, status, received_at)
       VALUES ('40000000-0000-4000-8000-000000000002', $1,
               'sandbox-c', 'FAILED', now())`,
      [c]
    );

    // B's receipt is delivered, proving delivery is separate from acceptance.
    await pool.query(
      `INSERT INTO notification_receipt
         (id, notification_id, provider_reference, status, received_at)
       VALUES ('40000000-0000-4000-8000-000000000003', $1,
               'sandbox-b', 'DELIVERED', now())`,
      [b]
    );

    // Old failures outside the 24-hour window must not be counted as recent.
    await pool.query(
      `INSERT INTO notification_delivery
         (id, notification_id, attempt_number, provider, status, error_code,
          failed_at, created_at)
       VALUES ('40000000-0000-4000-8000-000000000004', $1, 1,
               'sandbox-email', 'FAILED', 'OLD_FAILURE',
               now() - interval '48 hours', now() - interval '48 hours')`,
      [d]
    );
    await pool.query(
      `INSERT INTO notification_receipt
         (id, notification_id, provider_reference, status, received_at, recorded_at)
       VALUES ('40000000-0000-4000-8000-000000000005', $1,
               'sandbox-d-old', 'FAILED',
               now() - interval '48 hours', now() - interval '48 hours')`,
      [d]
    );

    // An unrelated business event must not appear in the notification snapshot.
    await pool.query(
      `INSERT INTO outbox_event
         (id, tenant_id, aggregate_type, aggregate_id, event_type, payload,
          event_version, occurred_at, producer, correlation_id)
       VALUES ('55555555-0000-4000-8000-000000000001', $1,
               'OPERATIONAL_REQUEST', '55555555-0000-4000-8000-000000000002',
               'operational_request.created', '{}'::jsonb, '1.0', now(),
               'test', 'corr-other-event')`,
      [TENANT]
    );

    const status = await readNotificationWorkerStatus(pool, {
      staleSendingSeconds: 300,
      recentWindowHours: 24
    });

    assert.equal(status.outbox.pending, 2);
    assert.equal(status.outbox.claimed, 0);
    assert.equal(status.outbox.published, 1);
    assert.equal(status.outbox.failed, 1);
    assert.equal(status.outbox.oldestClaimedAgeSeconds, 0);
    assert.ok(status.outbox.oldestPendingAgeSeconds >= 0);
    assert.ok(status.outbox.oldestPendingAgeSeconds < 120);

    assert.deepEqual(status.notifications, {
      queued: 2,
      sending: 1,
      providerAccepted: 1,
      delivered: 0,
      failed: 0,
      expired: 0,
      cancelled: 0,
      retrying: 1
    });
    assert.deepEqual(status.staleSending, { thresholdSeconds: 300, count: 1 });
    assert.deepEqual(status.recent, {
      acceptedAttempts: 1,
      failedAttempts: 1,
      deliveredReceipts: 1,
      failedReceipts: 1,
      failedOutboxEvents: 1
    });

    // A larger stale threshold no longer sees C's 10-minute-old SENDING row.
    const relaxed = await readNotificationWorkerStatus(pool, {
      staleSendingSeconds: 3_600,
      recentWindowHours: 24
    });
    assert.equal(relaxed.staleSending.count, 0);

    const serialized = JSON.stringify(status);
    assert.equal(serialized.includes("synthetic.customer@example.test"), false);
    assert.equal(serialized.includes("REQ-1001"), false);
    assert.equal(serialized.includes("synthetic failure"), false);
  });
});
