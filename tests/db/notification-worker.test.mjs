// Notification worker loop against the real dispatcher (ticket B27b.1).
//
// The pure loop tests prove scheduling. This test proves the production wiring:
// the loop calls `dispatchNotificationBatch`, which claims only
// `notification.request.created`, dispatches the rendered sandbox message and
// leaves an unrelated business event for its own consumer.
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
import { enqueueEvent } from "../../apps/api/src/persistence/outbox-store.ts";
import { startNotificationWorkerLoop } from "../../apps/api/src/worker/notification-worker-loop.ts";
import {
  applyMigrations,
  createScratchDatabase,
  dropScratchDatabase,
  hasDatabase,
  truncateAll
} from "./harness.mjs";

const DB = "tovaryn_notification_worker_test";
const TENANT = "11111111-1111-1111-1111-111111111111";
const OTHER_TENANT = "99999999-9999-9999-9999-999999999999";
const BUSINESS_ID = "33333333-3333-3333-3333-333333333333";
const STAFF = "22222222-0000-0000-0000-000000000001";
// Like the B27a database tests, use a near-future base so the outbox row is
// eligible at the supplied dispatch time without sleeping.
const BASE = Date.now() + 300_000;
const CREATED_AT = new Date(BASE).toISOString();

const silentLogger = { info: () => {}, warn: () => {}, error: () => {} };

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

function request() {
  return {
    templateKey: "request.decision.approved",
    channel: "EMAIL",
    audience: "CUSTOMER",
    outcomeBasis: "KNOWN",
    locale: "en",
    recipientReference: "synthetic.customer@example.test",
    variables: { request_reference: "REQ-1001", customer_reference: "CUST-1001" },
    businessReferenceType: "OPERATIONAL_REQUEST",
    businessReferenceId: BUSINESS_ID,
    priority: "NORMAL",
    expiresAt: null,
    correlationId: "corr-notification-worker-1"
  };
}

function publisher() {
  return {
    workerId: "notification-worker-db-test",
    leaseMs: 60_000,
    maxAttempts: 3,
    retryDelayMs: () => 0
  };
}

describe("notification worker loop wiring (PostgreSQL)", { skip: !hasDatabase }, () => {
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
      `INSERT INTO tenant (id, code, display_name) VALUES ($1, 'T1', 'Test Bank'), ($2, 'T2', 'Other Bank')`,
      [TENANT, OTHER_TENANT]
    );
    await pool.query(
      `INSERT INTO staff_user (id, tenant_id, external_subject, display_name)
       VALUES ($1, $2, 'user:author', 'Author')`,
      [STAFF, TENANT]
    );
  });

  it("dispatches a notification event and leaves another event unclaimed", async () => {
    const created = await service.create(
      principal(),
      TENANT,
      request(),
      {
        key: "worker-key-1",
        operation: "notification.send",
        fingerprint: requestFingerprint(request()),
        at: CREATED_AT
      }
    );
    assert.equal(created.ok, true, created.ok ? undefined : created.error.message);

    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      await enqueueEvent(client, {
        tenantId: TENANT,
        aggregateType: "WORKFLOW",
        aggregateId: BUSINESS_ID,
        eventType: "workflow.instance.approved",
        eventVersion: "1.0",
        producer: "test",
        occurredAt: CREATED_AT,
        correlationId: "corr-unrelated-1",
        payload: { request_id: BUSINESS_ID }
      });
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }

    const provider = new SandboxEmailProvider();
    const handle = startNotificationWorkerLoop({
      workerId: "notification-worker-db-test",
      pollIntervalMs: 60_000,
      logger: silentLogger,
      runBatch: (at) =>
        dispatchNotificationBatch(
          pool,
          provider,
          {
            publisher: publisher(),
            limit: 10,
            staleSendingMs: 60_000
          },
          at
        )
    });

    // One-shot usage: tick without start(), so the loop does not schedule.
    const result = await handle.tick();
    assert.ok(result !== null);
    assert.equal(result.claimed, 1);
    assert.equal(result.delivered, 1);
    assert.equal(result.accepted, 1);
    assert.equal(result.failed, 0);
    assert.equal(result.expired, 0);

    const { rows: notification } = await pool.query(
      `SELECT status, attempt_count, accepted_at
         FROM notification_request
        WHERE id = $1`,
      [created.view.notificationId]
    );
    assert.equal(notification[0].status, "PROVIDER_ACCEPTED");
    assert.equal(notification[0].attempt_count, 1);
    assert.ok(notification[0].accepted_at instanceof Date);

    const { rows: delivery } = await pool.query(
      `SELECT attempt_number, status, provider
         FROM notification_delivery
        WHERE notification_id = $1`,
      [created.view.notificationId]
    );
    assert.equal(delivery.length, 1);
    assert.equal(delivery[0].attempt_number, 1);
    assert.equal(delivery[0].status, "ACCEPTED");
    assert.equal(delivery[0].provider, "sandbox-email");

    const { rows: unrelated } = await pool.query(
      `SELECT status, attempt_count
         FROM outbox_event
        WHERE event_type = 'workflow.instance.approved'`
    );
    assert.equal(unrelated.length, 1);
    assert.equal(unrelated[0].status, "PENDING");
    assert.equal(unrelated[0].attempt_count, 0);

    const second = await handle.tick();
    assert.ok(second !== null);
    assert.equal(second.claimed, 0);

    await handle.stop();
  });
});
